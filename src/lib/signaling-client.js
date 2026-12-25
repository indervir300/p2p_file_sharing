/** Browser side of the HTTP signaling channel (see src/server/hub.js). */
const POLL_TIMEOUT_MS = 40_000;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_BATCH_CHARS = 700_000;

export class SignalingClient {
  constructor({ baseUrl = '', nickname, device, onMessage, onStatus, onReady }) {
    this.baseUrl = baseUrl;
    this.nickname = nickname;
    this.device = device;
    this.onMessage = onMessage;
    this.onStatus = onStatus; // 'online' | 'offline'
    this.onReady = onReady;   // a fresh server identity was issued
    this.token = null;
    this.id = null;
    this.outbox = [];
    this.stopped = true;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.run();
  }

  stop() {
    this.stopped = true;
    this.bye();
    this.abort?.abort();
    this.skipBackoff();
  }

  /** Tell the server we are leaving; survives page unload. */
  bye(token = this.token) {
    if (!token) return;
    if (token === this.token) this.token = null;
    const body = JSON.stringify({ token });
    const url = `${this.baseUrl}/api/signal/bye`;
    if (globalThis.navigator?.sendBeacon) navigator.sendBeacon(url, body);
    else fetch(url, { method: 'POST', body, keepalive: true }).catch(() => {});
  }

  /** Retry immediately, e.g. when the device comes back online. */
  skipBackoff() { this.endBackoff?.(); }

  backoff(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.endBackoff = () => { clearTimeout(timer); resolve(); };
    });
  }

  async post(action, body, timeout, controller) {
    const signals = [AbortSignal.timeout(timeout)];
    if (controller) signals.push(controller.signal);
    const response = await fetch(`${this.baseUrl}/api/signal/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.any ? AbortSignal.any(signals) : signals[signals.length - 1],
    });
    if (!response.ok) throw Object.assign(new Error(`Signaling ${action}: ${response.status}`), { status: response.status });
    return response.json();
  }

  setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    this.onStatus?.(status);
  }

  async run() {
    let failures = 0;
    let ack = 0;
    const abort = new AbortController();
    this.abort = abort;
    // A restarted client has a new controller; the old loop must not go on.
    while (!this.stopped && this.abort === abort) {
      try {
        if (!this.token) {
          const { id, token } = await this.post('connect', { nickname: this.nickname, device: this.device }, REQUEST_TIMEOUT_MS, abort);
          if (this.stopped || this.abort !== abort) { this.bye(token); return; }
          this.id = id;
          this.token = token;
          this.batch = 0;
          this.outbox = [];
          ack = 0;
          failures = 0;
          this.setStatus('online');
          this.onReady?.();
        }
        const { messages } = await this.post('poll', { token: this.token, ack }, POLL_TIMEOUT_MS, abort);
        failures = 0;
        this.setStatus('online');
        for (const message of messages) {
          if (message.seq <= ack) continue;
          ack = message.seq;
          this.onMessage(message);
        }
      } catch (error) {
        if (this.stopped || this.abort !== abort) return;
        if (error.status === 410) { this.token = null; continue; }
        failures += 1;
        if (failures > 1) this.setStatus('offline');
        await this.backoff(Math.min(10_000, 500 * 2 ** failures));
      }
    }
  }

  send(message) {
    if (!this.token) return false;
    this.outbox.push(message);
    this.flush();
    return true;
  }

  /** One request in flight at a time keeps messages in order. */
  async flush() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.outbox.length && this.token && !this.stopped) {
        const token = this.token;
        const messages = [];
        let size = 0;
        while (this.outbox.length && messages.length < 64) {
          const next = this.outbox[0].type === 'relay' ? this.outbox[0].data.length : 2_000;
          if (messages.length && size + next > MAX_BATCH_CHARS) break;
          size += next;
          messages.push(this.outbox.shift());
        }
        const batch = ++this.batch;
        for (let attempt = 0; token === this.token && !this.stopped; attempt++) {
          try {
            await this.post('send', { token, batch, messages }, REQUEST_TIMEOUT_MS);
            break;
          } catch (error) {
            // 410: identity is gone, the poll loop reconnects and the app rejoins.
            if (error.status === 410 || error.status === 400 || error.status === 413) break;
            await new Promise((r) => setTimeout(r, Math.min(5_000, 300 * 2 ** attempt)));
          }
        }
      }
    } finally {
      this.flushing = false;
    }
    if (this.outbox.length && this.token && !this.stopped) this.flush();
  }
}
