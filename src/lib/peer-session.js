import { createIdentity, deriveSession, fromBase64, open, seal, toBase64 } from './crypto.js';

const CHUNK = 64 * 1024;
const ACK_EVERY = 256 * 1024;
const WINDOW = { direct: 16 * 1024 * 1024, relay: 1536 * 1024 }; // unacknowledged bytes allowed
const DC_BUFFER_HIGH = 1024 * 1024;
const DC_BUFFER_LOW = 256 * 1024;
const COMPACT_AT = 16 * 1024 * 1024;
const CONNECT_TIMEOUT_MS = 12_000;
const RECOVER_TIMEOUT_MS = 4_000;
const ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

const FRAME_JSON = 0;
const FRAME_CHUNK = 1;

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * One session with one other device: connection, encryption and file transfer.
 *
 * It tries a direct WebRTC link first and falls back to relaying encrypted
 * frames through the signaling server. File protocol, per file:
 *   sender → meta, receiver → ready(offset), sender → chunks + end, receiver → ok
 * When the link is replaced mid-file the sender repeats `meta` and the receiver
 * answers with the offset it already has, so the transfer resumes.
 */
export class PeerSession {
  constructor({ send, onLink, onTransfer, useWebRTC = typeof RTCPeerConnection !== 'undefined' }) {
    this.sendSignal = send;
    this.onLink = onLink;
    this.onTransfer = onTransfer;
    this.useWebRTC = useWebRTC;
    this.identity = createIdentity();
    this.identity.catch(() => {});
    this.mode = null;  // null | 'direct' | 'relay'
    this.epoch = 0;    // increases every time a link becomes usable
    this.sid = null;   // id of the current negotiation
    this.inbound = Promise.resolve();
    this.outbound = Promise.resolve();
    this.queue = [];
    this.incoming = null;
    this.finishedIn = new Set();
    this.refusedIn = new Set();
    this.destroyed = false;
    this.resetTick();
  }

  async publicKey() { return (await this.identity).pub; }

  // ── Wake-ups: anything that may unblock the send loop calls kick() ─
  resetTick() { this.tick = new Promise((resolve) => { this.kickNow = resolve; }); }
  kick() { const wake = this.kickNow; this.resetTick(); wake(); }
  async until(predicate) { while (!this.destroyed && !predicate()) await this.tick; }

  /** Everything inbound runs in order; decryption is async and must not reorder. */
  enqueue(task) {
    this.inbound = this.inbound.then(() => (this.destroyed ? undefined : task()))
      .catch((error) => console.warn('[session]', error));
    return this.inbound;
  }

  // ── Link setup ─────────────────────────────────────────────────────
  peerPresent(pub, initiator) {
    return this.enqueue(async () => {
      this.away = false;
      const samePeer = pub === this.peerPub;
      if (samePeer && this.mode === 'direct' && this.channel?.readyState === 'open') return;
      if (!samePeer) {
        const session = await deriveSession(await this.identity, pub);
        this.key = session.key;
        this.checkCode = session.checkCode;
        this.peerPub = pub;
        this.failIncoming(); // a reloaded page no longer has the file it was sending
      }
      await this.negotiate(initiator);
    });
  }

  async negotiate(initiator) {
    this.closeLink();
    this.sid = initiator ? newId() : null;
    this.onLink?.({ status: 'connecting', checkCode: this.checkCode });
    if (!this.useWebRTC) { this.enterRelay(initiator); return; }
    this.connectTimer = setTimeout(() => this.enterRelay(true), CONNECT_TIMEOUT_MS);
    if (!initiator) return;
    const pc = this.createConnection();
    this.attachChannel(pc.createDataChannel('files', { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    this.signal({ kind: 'offer', sdp: pc.localDescription.sdp });
  }

  signal(data) { this.sendSignal({ type: 'signal', data: { ...data, sid: this.sid } }); }

  createConnection() {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && this.pc === pc) this.signal({ kind: 'ice', candidate: candidate.toJSON() });
    };
    pc.ondatachannel = ({ channel }) => { if (this.pc === pc) this.attachChannel(channel); };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      clearTimeout(this.recoverTimer);
      if (pc.connectionState === 'failed') this.enterRelay(true);
      if (pc.connectionState === 'disconnected') {
        this.recoverTimer = setTimeout(() => { if (this.pc === pc) this.enterRelay(true); }, RECOVER_TIMEOUT_MS);
      }
    };
    return pc;
  }

  attachChannel(channel) {
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = DC_BUFFER_LOW;
    this.channel = channel;
    const live = () => this.channel === channel;
    const opened = () => { if (live() && this.mode === null) this.linkReady('direct'); };
    channel.onopen = opened;
    channel.onbufferedamountlow = () => this.kick();
    channel.onclose = () => { if (live() && this.mode === 'direct') this.enterRelay(true); };
    channel.onmessage = ({ data }) => {
      const bytes = new Uint8Array(data);
      this.enqueue(() => (live() ? this.receiveFrame(bytes) : undefined));
    };
    if (channel.readyState === 'open') opened();
  }

  handleSignal(data) {
    return this.enqueue(async () => {
      if (!data || !this.key) return;
      if (data.kind === 'offer') {
        if (!this.useWebRTC) return;
        this.dropConnection();
        this.mode = null;
        this.sid = data.sid;
        this.connectTimer = setTimeout(() => this.enterRelay(true), CONNECT_TIMEOUT_MS);
        const pc = this.createConnection();
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        this.signal({ kind: 'answer', sdp: pc.localDescription.sdp });
        return;
      }
      if (data.sid && this.sid && data.sid !== this.sid) return; // from an older attempt
      if (data.kind === 'use-relay') { this.enterRelay(false); return; }
      if (!this.pc) return;
      if (data.kind === 'answer') await this.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
      if (data.kind === 'ice') await this.pc.addIceCandidate(data.candidate).catch(() => {});
    });
  }

  handleRelay(text) {
    return this.enqueue(() => {
      if (!this.key) return undefined;
      return this.receiveFrame(fromBase64(text));
    });
  }

  enterRelay(announce) {
    if (this.destroyed || this.mode === 'relay' || !this.key) return;
    this.dropConnection();
    if (this.away) { // nobody is there to relay to; wait for them to come back
      this.mode = null;
      this.kick();
      this.onLink?.({ status: 'away' });
      return;
    }
    if (announce) this.signal({ kind: 'use-relay' });
    this.linkReady('relay');
  }

  linkReady(mode) {
    clearTimeout(this.connectTimer);
    this.mode = mode;
    this.epoch += 1;
    this.onLink?.({ status: 'connected', mode, checkCode: this.checkCode });
    // Lets the other side drop a file we stopped sending while disconnected.
    this.sendJson({ t: 'sync', active: this.queue.find((q) => !q.canceled)?.id ?? null });
    this.kick();
  }

  dropConnection() {
    clearTimeout(this.connectTimer);
    clearTimeout(this.recoverTimer);
    const { pc, channel } = this;
    this.pc = null;
    this.channel = null;
    channel?.close();
    pc?.close();
  }

  closeLink() {
    this.dropConnection();
    this.mode = null;
    this.kick();
  }

  /** The other device dropped off the server; a direct link may still be fine. */
  peerAway() {
    this.away = true;
    if (this.mode === 'direct') return;
    this.closeLink();
    this.onLink?.({ status: 'away' });
  }

  // ── Frames ─────────────────────────────────────────────────────────
  sendFrame(type, payload) {
    const { epoch, mode, key } = this;
    if (!mode) return Promise.resolve();
    this.outbound = this.outbound.then(async () => {
      const plain = new Uint8Array(payload.length + 1);
      plain[0] = type;
      plain.set(payload, 1);
      const frame = await seal(key, plain);
      if (this.epoch !== epoch || this.mode !== mode || this.destroyed) return;
      if (mode === 'relay') this.sendSignal({ type: 'relay', data: toBase64(frame) });
      else if (this.channel?.readyState === 'open') this.channel.send(frame);
    }).catch((error) => console.warn('[session] send failed', error));
    return this.outbound;
  }

  sendJson(message) { return this.sendFrame(FRAME_JSON, new TextEncoder().encode(JSON.stringify(message))); }

  async receiveFrame(bytes) {
    let plain;
    try { plain = await open(this.key, bytes); } catch { return; } // stale key or corrupted
    if (plain[0] === FRAME_CHUNK) {
      const offset = new DataView(plain.buffer, plain.byteOffset + 1, 8).getFloat64(0);
      this.receiveChunk(offset, plain.subarray(9));
    } else if (plain[0] === FRAME_JSON) {
      this.receiveJson(JSON.parse(new TextDecoder().decode(plain.subarray(1))));
    }
  }

  receiveJson(message) {
    const { t, id } = message;
    const item = this.queue.find((q) => q.id === id);
    switch (t) {
      case 'meta': this.receiveMeta(message); break;
      case 'end': this.receiveEnd(id); break;
      case 'sync':
        if (this.incoming && this.incoming.remoteId !== message.active) this.failIncoming('canceled');
        break;
      case 'ready': if (item) { item.ready = message.offset; this.kick(); } break;
      case 'ack': if (item) { item.acked = Math.max(item.acked, message.offset); this.kick(); } break;
      case 'ok': if (item) { item.confirmed = true; this.kick(); } break;
      case 'refuse': if (item) { item.canceled = true; this.kick(); } break;
      case 'cancel': if (this.incoming?.remoteId === id) this.failIncoming('canceled'); break;
      default: break;
    }
  }

  // ── Receiving ──────────────────────────────────────────────────────
  receiveMeta({ id, name, size, mime }) {
    if (!/^\d{13}-[a-z0-9]{1,16}$/.test(id) || !Number.isSafeInteger(size) || size < 0) return;
    if (this.finishedIn.has(id)) { this.sendJson({ t: 'ok', id }); return; }
    if (this.refusedIn.has(id)) { this.sendJson({ t: 'refuse', id }); return; }
    if (this.incoming?.remoteId !== id) {
      this.failIncoming();
      this.incoming = {
        id: `${id}-in`, // stable, so a file re-sent after a reload reuses its row
        remoteId: id, size, received: 0, acked: 0,
        name: String(name || 'file').split(/[\\/]/).pop().slice(0, 255) || 'file',
        mime: typeof mime === 'string' ? mime.slice(0, 127) : '',
        parts: [], loose: [], looseBytes: 0, meter: new Meter(),
      };
      const { id: localId, name: safeName, mime: safeMime } = this.incoming;
      this.onTransfer?.({
        id: localId, direction: 'in', name: safeName, mime: safeMime, size,
        status: 'active', transferred: 0, speed: 0, at: Date.now(),
      });
    }
    this.sendJson({ t: 'ready', id, offset: this.incoming.received });
  }

  receiveChunk(offset, bytes) {
    const file = this.incoming;
    if (!file || offset !== file.received || file.received + bytes.length > file.size) return;
    file.loose.push(bytes);
    file.looseBytes += bytes.length;
    file.received += bytes.length;
    // Blobs can be moved to disk by the browser; loose buffers stay in memory.
    if (file.looseBytes >= COMPACT_AT) {
      file.parts.push(new Blob(file.loose));
      file.loose = [];
      file.looseBytes = 0;
    }
    if (file.received - file.acked >= ACK_EVERY) {
      file.acked = file.received;
      this.sendJson({ t: 'ack', id: file.remoteId, offset: file.received });
    }
    this.progress(file, file.received);
  }

  receiveEnd(remoteId) {
    const file = this.incoming;
    if (!file || file.remoteId !== remoteId) return;
    if (file.received !== file.size) {
      this.refusedIn.add(remoteId);
      this.sendJson({ t: 'refuse', id: remoteId });
      this.failIncoming();
      return;
    }
    this.incoming = null;
    this.finishedIn.add(remoteId);
    const blob = new Blob([...file.parts, ...file.loose], { type: file.mime || 'application/octet-stream' });
    this.onTransfer?.({ id: file.id, status: 'done', transferred: file.size, speed: 0, blob, at: Date.now() });
    this.sendJson({ t: 'ok', id: remoteId });
  }

  failIncoming(status = 'failed') {
    if (!this.incoming) return;
    const { id } = this.incoming;
    this.incoming = null;
    this.onTransfer?.({ id, status, speed: 0 });
  }

  // ── Sending ────────────────────────────────────────────────────────
  addFile(file, id = newId()) {
    this.queue.push({ id, file, acked: 0, ready: null, confirmed: false, canceled: false, meter: new Meter() });
    this.onTransfer?.({
      id, direction: 'out', name: file.name, mime: file.type, size: file.size,
      status: 'queued', transferred: 0, speed: 0, at: Date.now(),
    });
    this.pump();
    return id;
  }

  cancel(id) {
    const item = this.queue.find((q) => q.id === id);
    if (item) {
      item.canceled = true;
      if (item !== this.queue[0]) {
        this.queue = this.queue.filter((q) => q !== item);
        this.onTransfer?.({ id, status: 'canceled', speed: 0 });
      }
      this.kick();
    } else if (this.incoming?.id === id) {
      this.refusedIn.add(this.incoming.remoteId);
      this.sendJson({ t: 'refuse', id: this.incoming.remoteId });
      this.failIncoming('canceled');
    }
  }

  async pump() {
    if (this.pumping) return;
    this.pumping = true;
    while (this.queue.length && !this.destroyed) {
      const item = this.queue[0];
      let status;
      try {
        status = await this.sendItem(item);
      } catch (error) {
        console.warn('[session] could not read file', error);
        status = 'failed'; // the file was moved, changed or is unreadable
      }
      this.queue.shift();
      if (this.destroyed) break;
      if (status !== 'done') this.sendJson({ t: 'cancel', id: item.id });
      this.onTransfer?.({
        id: item.id, status, speed: 0, at: Date.now(),
        ...(status === 'done' ? { transferred: item.file.size } : {}),
      });
    }
    this.pumping = false;
  }

  async sendItem(item) {
    const { file, id } = item;
    while (true) {
      await this.until(() => this.mode || item.canceled);
      if (this.destroyed) return 'failed';
      if (item.canceled) return 'canceled';

      const { epoch, mode } = this;
      const interrupted = () => this.destroyed || item.canceled || this.epoch !== epoch || !this.mode;
      item.ready = null;
      this.onTransfer?.({ id, status: 'active' });
      this.sendJson({ t: 'meta', id, name: file.name, size: file.size, mime: file.type });
      await this.until(() => item.ready !== null || item.confirmed || interrupted());
      if (item.confirmed) return 'done';
      if (interrupted()) continue;

      let offset = item.ready;
      item.acked = offset;
      while (offset < file.size && !interrupted()) {
        const full = () => offset - item.acked >= WINDOW[mode]
          || (this.channel?.bufferedAmount ?? 0) > DC_BUFFER_HIGH;
        if (full()) { await this.until(() => !full() || interrupted()); continue; }
        const bytes = new Uint8Array(await file.slice(offset, offset + CHUNK).arrayBuffer());
        if (!bytes.length) throw new Error('File ended early');
        const payload = new Uint8Array(bytes.length + 8);
        new DataView(payload.buffer).setFloat64(0, offset);
        payload.set(bytes, 8);
        await this.sendFrame(FRAME_CHUNK, payload);
        offset += bytes.length;
        this.progress(item, item.acked);
      }
      if (interrupted()) continue;

      this.sendJson({ t: 'end', id });
      while (!item.confirmed && !interrupted()) {
        await this.until(() => item.confirmed || interrupted() || item.acked > (item.shown || 0));
        item.shown = item.acked;
        this.progress(item, item.acked);
      }
      if (item.confirmed) return 'done';
    }
  }

  progress(item, bytes) {
    const speed = item.meter.update(bytes);
    if (speed !== null) this.onTransfer?.({ id: item.id, transferred: bytes, speed });
  }

  destroy() {
    this.destroyed = true;
    this.dropConnection();
    this.mode = null;
    this.failIncoming();
    for (const { id } of this.queue) this.onTransfer?.({ id, status: 'failed', speed: 0 });
    this.queue = [];
    this.kick();
  }
}

/** Smoothed throughput, reported at most ten times a second. */
class Meter {
  update(bytes) {
    const now = Date.now();
    if (this.last === undefined || bytes < this.bytes) {
      this.last = now; this.bytes = bytes; this.speed = 0;
      return 0;
    }
    const elapsed = now - this.last;
    if (elapsed < 100) return null;
    const rate = ((bytes - this.bytes) / elapsed) * 1000;
    this.speed = this.speed ? this.speed * 0.8 + rate * 0.2 : rate;
    this.last = now;
    this.bytes = bytes;
    return this.speed;
  }
}
