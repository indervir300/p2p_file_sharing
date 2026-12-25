import { PeerSession } from './peer-session';
import { SignalingClient } from './signaling-client';
import { deleteBlobs, loadBlob, purgeOldBlobs, saveBlob } from '@/utils/idb';
import { zipFolder } from '@/utils/folders';

const SESSION_KEY = 'vault-drop-session';
const NICKNAME_KEY = 'p2p-nickname';
const DEVICE_KEY = 'vault-drop-device';
const AUTOSAVE_KEY = 'p2p-auto-download';
const RESTORE_WINDOW_MS = 30 * 60_000;

const JOIN_ERRORS = {
  'not-found': 'That code isn’t active. Check it, or ask for a new one.',
  full: 'Two devices are already using that code.',
  'rate-limited': 'Too many attempts. Wait a minute and try again.',
};

const INVITE_ERRORS = {
  declined: 'declined the request.',
  busy: 'is busy right now.',
  unavailable: 'is no longer available.',
};

/** @type {const} phases: home → hosting | inviting | joining → session */
const INITIAL = {
  phase: 'home',
  online: null, // null while first connecting
  secure: true,
  nickname: '',
  peers: [],
  code: '',
  peerName: '',
  link: { status: 'connecting', mode: null, checkCode: '' }, // connecting | connected | away | ended
  staged: [], // picked before connecting; sent as soon as a device joins
  transfers: [],
  invite: null,
  autoSave: false,
  error: '',
  toast: null,
};

const storage = (kind) => ({
  get(key) { try { return window[kind].getItem(key); } catch { return null; } },
  set(key, value) { try { window[kind].setItem(key, value); } catch { /* storage blocked */ } },
  remove(key) { try { window[kind].removeItem(key); } catch { /* storage blocked */ } },
});
const local = storage('localStorage');
const perTab = storage('sessionStorage');

function defaultNickname() {
  const ua = navigator.userAgent;
  const kind = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
      : /Android/.test(ua) ? 'Android'
        : /Windows/.test(ua) ? 'Windows PC'
          : /Mac/.test(ua) ? 'Mac'
            : /Linux|CrOS/.test(ua) ? 'Linux PC' : 'Device';
  return `${kind} ${Math.floor(Math.random() * 900) + 100}`;
}

/** Lets the server treat all tabs of this browser as one device. */
function deviceId() {
  let id = local.get(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    local.set(DEVICE_KEY, id);
  }
  return id;
}

function saveToDisk({ blob, name }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** All app state and actions, independent of React. */
export class AppStore {
  constructor() {
    this.state = INITIAL;
    this.listeners = new Set();
  }

  subscribe = (listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = () => this.state;
  getServerState = () => INITIAL;

  set(patch) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  // ── Lifecycle ──────────────────────────────────────────────────────
  start() {
    const nickname = local.get(NICKNAME_KEY)?.trim() || defaultNickname();
    local.set(NICKNAME_KEY, nickname);
    this.set({ nickname, autoSave: local.get(AUTOSAVE_KEY) === 'on', secure: Boolean(window.crypto?.subtle) });
    if (!this.state.secure) return undefined;

    purgeOldBlobs();
    this.restore();
    const linked = this.readLink();
    if (linked) { this.pendingCode = linked; this.set({ phase: 'joining', code: linked }); }

    this.signaling = new SignalingClient({
      nickname,
      device: deviceId(),
      onMessage: (message) => this.handle(message),
      onStatus: (status) => this.set({ online: status === 'online' }),
      onReady: () => this.onReady(),
    });
    this.signaling.start();

    const wake = () => { if (!document.hidden) { this.signaling.skipBackoff(); this.signaling.send({ type: 'active' }); this.updateWakeLock(); } };
    const hide = () => { this.persist(); this.signaling.stop(); };
    // Back/forward can bring the page back without loading it again.
    const show = (event) => { if (event.persisted) this.signaling.start(); };
    const unload = (event) => {
      if (this.isBusy() || this.hasUnsaved() || this.state.staged.length) event.preventDefault();
    };
    const hash = () => { const code = this.readLink(); if (code && this.state.phase === 'home') this.join(code); };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    window.addEventListener('beforeunload', unload);
    window.addEventListener('hashchange', hash);
    return () => {
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('hashchange', hash);
      this.signaling.stop();
      this.session?.destroy();
    };
  }

  /** Links look like /#join=ABC234; the hash is never sent to the server. */
  readLink() {
    const code = /^#join=([0-9A-Za-z]{6})$/.exec(window.location.hash)?.[1]?.toUpperCase();
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    return code || '';
  }

  async onReady() {
    if (this.signaling.nickname !== this.state.nickname) {
      this.signaling.send({ type: 'rename', nickname: this.state.nickname });
    }
    this.set({ invite: null });
    if (this.pendingCode) {
      const code = this.pendingCode;
      this.pendingCode = '';
      this.join(code);
    } else if (this.seat) {
      const { code, seat } = this;
      const pub = await this.ensureSession().publicKey();
      this.signaling.send({ type: 'join', code, seat, pub });
    } else if (['inviting', 'hosting', 'joining'].includes(this.state.phase)) {
      this.toHome('The connection was interrupted. Please try again.');
    }
  }

  // ── Signaling messages ─────────────────────────────────────────────
  handle(message) {
    switch (message.type) {
      case 'lobby': this.set({ peers: message.peers }); break;
      case 'created':
        this.takeSeat(message);
        this.set({ code: message.code });
        break;
      case 'joined':
        this.takeSeat(message);
        this.set({ code: message.code, error: '' });
        if (message.peer) this.peerArrived(message.peer, false);
        else if (message.peerAway) this.set({ phase: 'session', link: { ...this.state.link, status: 'away' } });
        else if (this.state.phase !== 'session') this.set({ phase: 'hosting' });
        else this.set({ link: { ...this.state.link, status: this.session.mode === 'direct' ? 'connected' : 'away' } });
        break;
      case 'join-failed':
        if (this.state.phase === 'session') this.endSession();
        else this.toHome(JOIN_ERRORS[message.reason] || 'Could not connect.');
        break;
      case 'peer-joined': this.peerArrived(message, true); break;
      case 'peer-away': this.session?.peerAway(); break;
      case 'peer-left':
        if (this.state.phase === 'session') this.endSession();
        else this.toHome('The other device left.');
        break;
      case 'signal': this.session?.handleSignal(message.data); break;
      case 'relay': this.session?.handleRelay(message.data); break;
      case 'invited': this.set({ invite: { code: message.code, nickname: message.nickname } }); break;
      case 'invite-cancelled': this.set({ invite: null }); break;
      case 'invite-closed':
        this.toHome(`${this.state.peerName || 'The other device'} ${INVITE_ERRORS[message.reason] || INVITE_ERRORS.unavailable}`);
        break;
      case 'room-expired': this.toHome('That code expired. Create a new one when you’re ready.'); break;
      case 'replaced':
        if (this.state.phase === 'session') this.endSession();
        else this.toHome('This session was opened in another tab.');
        break;
      default: break;
    }
  }

  takeSeat({ code, seat }) {
    this.code = code;
    this.seat = seat;
    this.persist();
  }

  peerArrived({ nickname, pub }, initiator) {
    this.ensureSession().peerPresent(pub, initiator);
    this.set({ phase: 'session', peerName: nickname, error: '', invite: null });
    this.persist();
    const { staged } = this.state;
    if (staged.length) {
      this.set({ staged: [] });
      this.sendFiles(staged.filter((s) => s.file).map((s) => s.file));
      this.sendFolders(staged.filter((s) => s.folder).map((s) => s.folder));
    }
  }

  ensureSession() {
    this.session ??= new PeerSession({
      send: (message) => this.signaling.send(message),
      onLink: (link) => {
        this.set({ link: { ...this.state.link, mode: null, ...link } });
        this.updateWakeLock();
      },
      onTransfer: (update) => this.updateTransfer(update),
    });
    return this.session;
  }

  // ── Connecting ─────────────────────────────────────────────────────
  async open(phase, message, patch = {}) {
    if (!this.state.online) return;
    this.discardSession();
    this.set({ phase, error: '', code: '', transfers: [], ...patch });
    const session = this.ensureSession();
    const pub = await session.publicKey();
    if (this.session === session) this.signaling.send({ ...message, pub });
  }

  host = () => this.open('hosting', { type: 'create' });
  join = (code) => this.open('joining', { type: 'join', code }, { code });
  invitePeer = (peer) => this.open('inviting', { type: 'invite', targetId: peer.id }, { peerName: peer.nickname });

  acceptInvite = () => {
    const { invite } = this.state;
    if (!invite) return;
    this.set({ invite: null });
    this.open('joining', { type: 'join', code: invite.code }, { peerName: invite.nickname });
  };

  declineInvite = () => {
    this.set({ invite: null });
    this.signaling.send({ type: 'invite-decline' });
  };

  leave = () => {
    this.signaling.send({ type: 'leave' });
    this.toHome();
  };

  discardSession() {
    this.session?.destroy();
    this.session = null;
    this.seat = null;
    this.code = '';
    perTab.remove(SESSION_KEY);
    deleteBlobs(this.state.transfers.filter((t) => t.blob).map((t) => t.id));
  }

  toHome(error = '') {
    this.discardSession();
    this.set({ phase: 'home', code: '', peerName: '', transfers: [], error, link: INITIAL.link });
    this.updateWakeLock();
  }

  /** The other side is gone, but received files stay on screen to be saved. */
  endSession() {
    this.session?.destroy();
    this.session = null;
    this.seat = null;
    perTab.remove(SESSION_KEY);
    this.set({ link: { ...this.state.link, status: 'ended', mode: null } });
    this.updateWakeLock();
  }

  setNickname = (value) => {
    const nickname = value.trim().slice(0, 24);
    if (!nickname || nickname === this.state.nickname) return;
    local.set(NICKNAME_KEY, nickname);
    this.set({ nickname });
    this.signaling.nickname = nickname;
    this.signaling.send({ type: 'rename', nickname });
  };

  // ── Files ──────────────────────────────────────────────────────────
  canSend() { return Boolean(this.session) && this.state.phase === 'session' && this.state.link.status !== 'ended'; }

  /** Files go out right away in a session, otherwise they wait for one. */
  addItems = ({ files = [], folders = [] }) => {
    if (this.state.phase === 'session') {
      this.sendFiles(files);
      this.sendFolders(folders);
      return;
    }
    const id = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    this.set({
      staged: [
        ...this.state.staged,
        ...files.map((file) => ({ id: id(), name: file.name, size: file.size, mime: file.type, file })),
        ...folders.map((folder) => ({ id: id(), name: folder.name, folder })),
      ],
    });
  };

  unstage = (id) => this.set({ staged: this.state.staged.filter((s) => s.id !== id) });

  sendFiles = (files) => {
    if (!this.canSend()) return;
    for (const file of files) this.session.addFile(file);
  };

  sendFolders = (folders) => {
    if (!this.canSend()) return;
    const { session } = this;
    folders.forEach(async (folder) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      this.updateTransfer({
        id, direction: 'out', name: `${folder.name}.zip`, mime: 'application/zip',
        status: 'zipping', size: 0, transferred: 0, speed: 0, at: Date.now(),
      });
      const current = () => this.session === session
        && this.state.transfers.find((t) => t.id === id)?.status === 'zipping';
      try {
        const file = await zipFolder(folder);
        if (current()) session.addFile(file, id);
      } catch (error) {
        console.warn('[zip]', error);
        if (current()) this.updateTransfer({ id, status: 'failed' });
      }
    });
  };

  cancelTransfer = (id) => {
    if (this.state.transfers.find((t) => t.id === id)?.status === 'zipping') {
      this.updateTransfer({ id, status: 'canceled' });
    } else this.session?.cancel(id);
  };

  updateTransfer(update) {
    const { transfers } = this.state;
    const index = transfers.findIndex((t) => t.id === update.id);
    const item = index < 0 ? update : { ...transfers[index], ...update };
    this.set({ transfers: index < 0 ? [...transfers, item] : transfers.with
      ? transfers.with(index, item) : transfers.map((t, i) => (i === index ? item : t)) });

    if (update.status === 'done' && item.direction === 'in') {
      saveBlob(item.id, item.blob).then(() => this.persist());
      if (this.state.autoSave) this.save(item.id);
      else this.notify(`Received ${item.name}`);
    }
    if (update.status === 'done' && item.direction === 'out' && !this.isBusy()) this.notify('Everything was delivered');
    if (update.status) { this.persist(); this.updateWakeLock(); }
  }

  save = (id) => {
    const item = this.state.transfers.find((t) => t.id === id);
    if (!item?.blob) return;
    saveToDisk(item);
    this.updateTransfer({ id, saved: true });
    this.persist();
  };

  saveAll = () => {
    // Browsers drop downloads that start in the same instant.
    this.unsaved().forEach((item, index) => setTimeout(() => this.save(item.id), index * 250));
  };

  unsaved() { return this.state.transfers.filter((t) => t.direction === 'in' && t.blob && !t.saved); }
  hasUnsaved() { return this.unsaved().length > 0; }
  isBusy() { return this.state.transfers.some((t) => ['active', 'queued', 'zipping'].includes(t.status)); }

  setAutoSave = (autoSave) => {
    local.set(AUTOSAVE_KEY, autoSave ? 'on' : 'off');
    this.set({ autoSave });
    if (autoSave) this.saveAll();
  };

  dismissError = () => this.set({ error: '' });

  notify(text) {
    clearTimeout(this.toastTimer);
    this.set({ toast: { id: Date.now(), text } });
    this.toastTimer = setTimeout(() => this.set({ toast: null }), 3500);
  }

  /** Phones suspend the page when the screen locks, which stops transfers. */
  async updateWakeLock() {
    const needed = this.isBusy() && this.state.link.status === 'connected';
    if (needed && !this.wakeLock && !document.hidden) {
      this.wakeLock = 'pending';
      const lock = await navigator.wakeLock?.request('screen').catch(() => null);
      this.wakeLock = lock || null;
      lock?.addEventListener('release', () => { if (this.wakeLock === lock) this.wakeLock = null; });
      if (lock && !this.isBusy()) lock.release();
    } else if (!needed && this.wakeLock && this.wakeLock !== 'pending') {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }

  // ── Reload support ─────────────────────────────────────────────────
  persist() {
    if (!this.seat) return;
    perTab.set(SESSION_KEY, JSON.stringify({
      code: this.code, seat: this.seat, at: Date.now(),
      peerName: this.state.peerName, phase: this.state.phase,
      transfers: this.state.transfers.map(({ blob, ...rest }) => rest),
    }));
  }

  restore() {
    let saved;
    try { saved = JSON.parse(perTab.get(SESSION_KEY)); } catch { /* corrupt entry */ }
    if (!saved?.seat || Date.now() - saved.at > RESTORE_WINDOW_MS) return;
    this.code = saved.code;
    this.seat = saved.seat;
    const transfers = (saved.transfers || []).map((t) => (
      ['active', 'queued', 'zipping'].includes(t.status) ? { ...t, status: 'failed', speed: 0 } : t
    ));
    this.set({ phase: saved.phase, code: saved.code, peerName: saved.peerName, transfers });
    transfers.filter((t) => t.direction === 'in' && t.status === 'done').forEach(async (t) => {
      const blob = await loadBlob(t.id);
      if (blob) this.set({ transfers: this.state.transfers.map((x) => (x.id === t.id ? { ...x, blob } : x)) });
    });
  }
}
