import { randomBytes, randomInt } from 'node:crypto';

/**
 * In-memory signaling hub.
 *
 * Clients talk to it over plain HTTP: they POST outgoing messages and keep one
 * long-poll request open for incoming ones. That works on hosts that do not
 * accept inbound WebSockets. All state lives in one process.
 */

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 6;

const DEFAULTS = {
  pollHoldMs: 20_000,
  clientTimeoutMs: 15_000,   // no open poll for this long → client is gone
  goneMs: 3_000, // same, once its open request has broken off
  seatGraceMs: 30_000,       // how long a dropped member may come back
  idleRoomMs: 30 * 60_000,   // a room nobody has joined
  maxQueueBytes: 12 * 1024 * 1024,
  maxClients: 5_000,
  joinFailuresPerMinute: 20,
  connectsPerMinute: 120,
};

const secret = () => randomBytes(24).toString('base64url');

export function cleanNickname(value) {
  const name = typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 24)
    : '';
  return name || 'Unnamed device';
}

export function cleanCode(value) {
  return typeof value === 'string'
    ? value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LENGTH)
    : '';
}

/**
 * The hosting proxy overwrites X-Real-IP and appends to X-Forwarded-For, so
 * earlier entries in the latter can be made up by the caller.
 */
export function clientIp(headers) {
  return headers.get('x-real-ip')?.trim()
    || headers.get('x-forwarded-for')?.split(',').pop().trim()
    || 'local';
}

/** Devices behind the same router share a public IPv4, or an IPv6 /64. */
export function networkKey(ip) {
  let addr = String(ip || '').trim().toLowerCase();
  if (addr.startsWith('::ffff:')) addr = addr.slice(7);
  if (!addr || addr === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr)) return 'local';
  if (!addr.includes(':')) return addr;
  const [head, tail = ''] = addr.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const fill = addr.includes('::') ? Array(Math.max(0, 8 - left.length - right.length)).fill('0') : [];
  return [...left, ...fill, ...right].slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

export class Hub {
  constructor(options = {}) {
    this.opts = { ...DEFAULTS, ...options };
    this.clients = new Map(); // token -> client
    this.byId = new Map();    // public id -> client
    this.rooms = new Map();   // code -> room
    this.activity = 0;        // orders tabs by most recent use
    this.limits = new Map();  // key -> { count, resetAt }
    this.sweeper = setInterval(() => this.sweep(), options.sweepMs || 1_000);
    this.sweeper.unref?.();
  }

  close() {
    clearInterval(this.sweeper);
    for (const client of this.clients.values()) this.wake(client);
  }

  // ── Rate limiting ────────────────────────────────────────────────
  overLimit(key, max, count = true) {
    const now = Date.now();
    let entry = this.limits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + 60_000 };
      this.limits.set(key, entry);
    }
    if (count) entry.count += 1;
    return entry.count > max;
  }

  // ── Client lifecycle ─────────────────────────────────────────────
  connect({ nickname, ip, device }) {
    if (this.clients.size >= this.opts.maxClients) return { error: 'busy', status: 503 };
    const network = networkKey(ip);
    if (this.overLimit(`connect:${network}`, this.opts.connectsPerMinute)) return { error: 'rate-limited', status: 429 };
    const id = randomBytes(8).toString('hex');
    const client = {
      id,
      // Shared by all tabs of one browser. Never sent to other clients.
      device: typeof device === 'string' && device.length >= 16 ? device.slice(0, 64) : id,
      activeAt: ++this.activity,
      token: secret(),
      nickname: cleanNickname(nickname),
      network,
      room: null,
      seat: null,
      inviteFrom: null, // room code of the invite currently on this client's screen
      lastSeen: Date.now(),
      lastBatch: 0,
      seq: 0,
      queue: [],
      queueBytes: 0,
      waiter: null,
    };
    this.clients.set(client.token, client);
    this.byId.set(client.id, client);
    this.broadcastLobby(client.network);
    return { id: client.id, token: client.token };
  }

  disconnect(token) {
    const client = this.clients.get(token);
    if (!client) return;
    this.clients.delete(token);
    this.byId.delete(client.id);
    this.wake(client);
    if (client.inviteFrom) this.declineInvite(client, 'unavailable');
    if (client.room) this.vacateSeat(client);
    this.broadcastLobby(client.network);
  }

  sweep() {
    const now = Date.now();
    for (const client of [...this.clients.values()]) {
      if (!client.waiter && now - client.lastSeen > this.opts.clientTimeoutMs) this.disconnect(client.token);
    }
    for (const room of [...this.rooms.values()]) {
      for (const [seat, member] of [...room.seats]) {
        if (!member.client && now - member.awaySince > this.opts.seatGraceMs) this.removeSeat(room, seat);
      }
      if (this.rooms.has(room.code) && room.seats.size < 2 && now - room.touched > this.opts.idleRoomMs) {
        for (const { client } of room.seats.values()) {
          if (client) { client.room = null; client.seat = null; this.push(client, { type: 'room-expired' }); }
        }
        this.rooms.delete(room.code);
      }
    }
    for (const [key, entry] of this.limits) if (entry.resetAt <= now) this.limits.delete(key);
  }

  // ── Delivery ─────────────────────────────────────────────────────
  push(client, message) {
    const size = message.type === 'relay' ? message.data.length : 256;
    client.seq += 1;
    client.queue.push({ seq: client.seq, size, message });
    client.queueBytes += size;
    this.wake(client);
  }

  wake(client) {
    const waiter = client.waiter;
    client.waiter = null;
    waiter?.();
  }

  /** Resolves with queued messages, holding the request open until there are some. */
  async poll(token, ack = 0, signal) {
    const client = this.clients.get(token);
    if (!client) return null;
    client.lastSeen = Date.now();
    // Only drop messages the client confirmed, so a lost response is re-sent.
    while (client.queue.length && client.queue[0].seq <= ack) client.queueBytes -= client.queue.shift().size;

    if (!client.queue.length) {
      this.wake(client); // a newer poll replaces an older one
      await new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', finish);
          if (client.waiter === finish) client.waiter = null;
          resolve();
        };
        const timer = setTimeout(finish, this.opts.pollHoldMs);
        signal?.addEventListener('abort', finish);
        client.waiter = finish;
        if (signal?.aborted) finish();
      });
      if (!this.clients.has(token)) return null;
      client.lastSeen = Date.now();
      // Browsers may drop the goodbye when a page closes, but the open request
      // always breaks off. Give the client a moment to return, then drop it.
      // Clients in a room keep the full timeout, so a blip can't stop a transfer.
      if (signal?.aborted && !client.waiter && !client.room) {
        client.lastSeen -= Math.max(0, this.opts.clientTimeoutMs - this.opts.goneMs);
      }
    }

    const messages = [];
    let bytes = 0;
    for (const entry of client.queue) {
      if (messages.length && bytes + entry.size > 1024 * 1024) break;
      bytes += entry.size;
      messages.push({ seq: entry.seq, ...entry.message });
    }
    return messages;
  }

  /** Handles a numbered batch. A retried batch is acknowledged but not re-applied. */
  receive(token, batch, messages) {
    const client = this.clients.get(token);
    if (!client) return false;
    client.lastSeen = Date.now();
    if (batch <= client.lastBatch) return true;
    client.lastBatch = batch;
    for (const message of messages) {
      if (message && typeof message === 'object') this.handle(client, message);
    }
    return true;
  }

  handle(client, message) {
    switch (message.type) {
      case 'rename':
        client.nickname = cleanNickname(message.nickname);
        this.broadcastLobby(client.network);
        break;
      case 'active':
        client.activeAt = ++this.activity;
        this.broadcastLobby(client.network);
        break;
      case 'create': this.createRoom(client, message); break;
      case 'invite': this.invite(client, message); break;
      case 'invite-decline': this.declineInvite(client, 'declined'); break;
      case 'join': this.join(client, message); break;
      case 'leave': this.leave(client); break;
      case 'signal':
      case 'relay': this.forward(client, message); break;
      default: break;
    }
  }

  forward(client, { type, data }) {
    if (type === 'relay' && typeof data !== 'string') return;
    const room = this.rooms.get(client.room);
    if (!room) return;
    room.touched = Date.now();
    for (const { client: other } of room.seats.values()) {
      if (!other || other === client) continue;
      if (other.queueBytes > this.opts.maxQueueBytes) continue;
      this.push(other, { type, data });
    }
  }

  // ── Lobby ────────────────────────────────────────────────────────
  broadcastLobby(network) {
    const members = [...this.clients.values()].filter((c) => c.network === network && !c.room);
    // One entry per device: the tab that was used last.
    const devices = new Map();
    for (const client of members) {
      const known = devices.get(client.device);
      if (!known || client.activeAt > known.activeAt) devices.set(client.device, client);
    }
    for (const client of members) {
      const peers = [...devices.values()].filter((c) => c.device !== client.device).slice(0, 50).map(({ id, nickname }) => ({ id, nickname }));
      this.push(client, { type: 'lobby', peers });
    }
  }

  // ── Rooms ────────────────────────────────────────────────────────
  newRoom(code) {
    const room = { code, seats: new Map(), touched: Date.now(), invitee: null, restored: false };
    this.rooms.set(code, room);
    return room;
  }

  sit(room, client, pub, seat = secret()) {
    room.seats.set(seat, { client, pub, nickname: client.nickname, awaySince: 0 });
    room.touched = Date.now();
    client.room = room.code;
    client.seat = seat;
    return seat;
  }

  createRoom(client, { pub }) {
    this.leave(client);
    let code;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (this.rooms.has(code));
    const room = this.newRoom(code);
    const seat = this.sit(room, client, pub);
    this.push(client, { type: 'created', code, seat });
    this.broadcastLobby(client.network);
    return room;
  }

  invite(client, { targetId, pub }) {
    const target = this.byId.get(targetId);
    if (!target || target.device === client.device || target.room || target.network !== client.network) {
      this.push(client, { type: 'invite-closed', reason: 'unavailable' });
      return;
    }
    if (target.inviteFrom) {
      this.push(client, { type: 'invite-closed', reason: 'busy' });
      return;
    }
    const room = this.createRoom(client, { pub });
    room.invitee = target;
    target.inviteFrom = room.code;
    this.push(target, { type: 'invited', code: room.code, nickname: client.nickname });
  }

  declineInvite(client, reason) {
    const room = this.rooms.get(client.inviteFrom);
    client.inviteFrom = null;
    if (!room || room.invitee !== client) return;
    room.invitee = null;
    for (const { client: host } of room.seats.values()) {
      if (!host) continue;
      host.room = null;
      host.seat = null;
      this.push(host, { type: 'invite-closed', reason });
      this.broadcastLobby(host.network);
    }
    this.rooms.delete(room.code);
  }

  join(client, { code: rawCode, pub, seat }) {
    const code = cleanCode(rawCode);
    const limitKey = `join:${client.network}`;
    if (this.overLimit(limitKey, this.opts.joinFailuresPerMinute, false)) {
      this.push(client, { type: 'join-failed', reason: 'rate-limited' });
      return;
    }
    let room = this.rooms.get(code);
    const returning = typeof seat === 'string' && seat.length >= 32;

    // The server restarted under a live session: let both members re-form it.
    if (!room && returning && code.length === CODE_LENGTH) {
      room = this.newRoom(code);
      room.restored = true;
    }
    if (!room) {
      this.overLimit(limitKey, this.opts.joinFailuresPerMinute);
      this.push(client, { type: 'join-failed', reason: 'not-found' });
      return;
    }

    const held = returning ? room.seats.get(seat) : null;
    const allowed = held || (room.seats.size < 2 && (!returning || room.restored));
    if (!allowed) {
      this.push(client, { type: 'join-failed', reason: returning ? 'not-found' : 'full' });
      return;
    }
    if (client.room && client.room !== code) this.leave(client);
    if (held?.client && held.client !== client) {
      held.client.room = null;
      held.client.seat = null;
      this.push(held.client, { type: 'replaced' });
    }

    if (room.invitee) { room.invitee.inviteFrom = null; room.invitee = null; }
    if (client.inviteFrom) this.declineInvite(client, 'busy');
    const mySeat = this.sit(room, client, pub, returning ? seat : undefined);
    const other = [...room.seats].find(([s]) => s !== mySeat)?.[1];
    this.push(client, {
      type: 'joined', code, seat: mySeat,
      peer: other?.client ? { nickname: other.nickname, pub: other.pub } : null,
      peerAway: Boolean(other && !other.client),
    });
    if (other?.client) this.push(other.client, { type: 'peer-joined', nickname: client.nickname, pub });
    this.broadcastLobby(client.network);
  }

  leave(client) {
    const room = this.rooms.get(client.room);
    const seat = client.seat;
    client.room = null;
    client.seat = null;
    if (room) this.removeSeat(room, seat);
    this.broadcastLobby(client.network);
  }

  vacateSeat(client) {
    const room = this.rooms.get(client.room);
    const member = room?.seats.get(client.seat);
    if (!member || member.client !== client) return;
    if (room.invitee) { this.removeSeat(room, client.seat); return; }
    member.client = null;
    member.awaySince = Date.now();
    for (const { client: other } of room.seats.values()) {
      if (other) this.push(other, { type: 'peer-away' });
    }
  }

  removeSeat(room, seat) {
    room.seats.delete(seat);
    if (room.invitee) {
      room.invitee.inviteFrom = null;
      this.push(room.invitee, { type: 'invite-cancelled' });
      room.invitee = null;
    }
    // A session is over once one side leaves for good.
    for (const { client } of room.seats.values()) {
      if (!client) continue;
      client.room = null;
      client.seat = null;
      this.push(client, { type: 'peer-left' });
      this.broadcastLobby(client.network);
    }
    this.rooms.delete(room.code);
  }

  stats() {
    return { clients: this.clients.size, rooms: this.rooms.size };
  }
}

/** One hub per process, shared by every route bundle and across dev reloads. */
export function getHub() {
  globalThis.__vaultDropHub ??= new Hub();
  return globalThis.__vaultDropHub;
}
