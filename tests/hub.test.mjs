import test from 'node:test';
import assert from 'node:assert/strict';
import { Hub, clientIp, networkKey, cleanNickname } from '../src/server/hub.js';

const make = (t, options) => { const hub = new Hub({ pollHoldMs: 20, ...options }); t.after(() => hub.close()); return hub; };
const device = (hub, nickname, ip = '203.0.113.5', browser) => {
  const { token, id } = hub.connect({ nickname, ip, device: browser });
  let batch = 0; let ack = 0;
  return {
    id, token,
    say: (...messages) => hub.receive(token, ++batch, messages),
    async read() {
      const messages = await hub.poll(token, ack);
      if (messages?.length) ack = messages.at(-1).seq;
      return messages;
    },
    async next(type) {
      for (let i = 0; i < 10; i++) {
        const found = (await this.read())?.filter((m) => m.type === type).at(-1);
        if (found) return found;
      }
      throw new Error(`no ${type}`);
    },
  };
};

test('devices only see others on the same network', async (t) => {
  const hub = make(t);
  const a = device(hub, 'A'); const b = device(hub, 'B'); device(hub, 'C', '198.51.100.9');
  assert.deepEqual((await a.next('lobby')).peers, [{ id: b.id, nickname: 'B' }]);
});

test('tabs of one browser are listed once, never to themselves', async (t) => {
  const hub = make(t);
  const pc = 'browser-aaaaaaaaaaaa';
  const tab1 = device(hub, 'PC', undefined, pc); const tab2 = device(hub, 'PC', undefined, pc);
  const phone = device(hub, 'Phone', undefined, 'browser-bbbbbbbbbbbb');
  assert.deepEqual((await phone.next('lobby')).peers.map((p) => p.id), [tab2.id]);
  assert.deepEqual((await tab1.next('lobby')).peers.map((p) => p.id), [phone.id]);
  tab1.say({ type: 'active' });
  assert.deepEqual((await phone.next('lobby')).peers.map((p) => p.id), [tab1.id]);
  hub.disconnect(tab1.token);
  assert.deepEqual((await phone.next('lobby')).peers.map((p) => p.id), [tab2.id]);
});

test('an idle device goes soon after its request breaks off, one in a room stays', async (t) => {
  const hub = make(t, { pollHoldMs: 5_000, goneMs: 40, sweepMs: 10 });
  const idle = device(hub, 'Idle'); const back = device(hub, 'Back'); const busy = device(hub, 'Busy');
  busy.say({ type: 'create' });
  for (const { token } of [idle, back, busy]) {
    await hub.poll(token, 0);
    const request = new AbortController();
    const poll = hub.poll(token, 1_000, request.signal);
    request.abort();
    await poll;
  }
  const again = new AbortController();
  const poll = hub.poll(back.token, 1_000, again.signal);
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual([idle, back, busy].map(({ token }) => hub.clients.has(token)), [false, true, true]);
  again.abort();
  await poll;
});

test('network key groups IPv6 /64 and mapped IPv4', () => {
  assert.equal(networkKey('2001:db8:1:2::1'), networkKey('2001:db8:1:2:ffff::9'));
  assert.notEqual(networkKey('2001:db8:1:2::1'), networkKey('2001:db8:1:3::1'));
  assert.equal(networkKey('::ffff:203.0.113.5'), '203.0.113.5');
  assert.equal(networkKey('192.168.1.4'), networkKey('::1'));
});

test('a caller cannot choose its own address', () => {
  assert.equal(clientIp(new Headers({ 'x-forwarded-for': '9.9.9.9, 1.2.3.4', 'x-real-ip': '1.2.3.4' })), '1.2.3.4');
  assert.equal(clientIp(new Headers({ 'x-forwarded-for': '9.9.9.9, 1.2.3.4' })), '1.2.3.4');
  assert.equal(clientIp(new Headers()), 'local');
});

test('nicknames are sanitised', () => {
  assert.equal(cleanNickname('  '), 'Unnamed device');
  assert.equal(cleanNickname({}), 'Unnamed device');
  assert.equal(cleanNickname('x'.repeat(99)).length, 24);
});

test('join by code, reject a third device and unknown codes', async (t) => {
  const hub = make(t);
  const a = device(hub, 'A'); const b = device(hub, 'B', '198.51.100.9'); const c = device(hub, 'C');
  a.say({ type: 'create', pub: 'pa' });
  const { code } = await a.next('created');
  b.say({ type: 'join', code: code.toLowerCase(), pub: 'pb' });
  assert.equal((await b.next('joined')).peer.pub, 'pa');
  assert.equal((await a.next('peer-joined')).pub, 'pb');
  c.say({ type: 'join', code, pub: 'pc' });
  assert.equal((await c.next('join-failed')).reason, 'full');
  c.say({ type: 'join', code: 'ZZZZZZ', pub: 'pc' });
  assert.equal((await c.next('join-failed')).reason, 'not-found');
});

test('guessing codes is rate limited', async (t) => {
  const hub = make(t, { joinFailuresPerMinute: 3 });
  const a = device(hub, 'A');
  for (let i = 0; i < 5; i++) a.say({ type: 'join', code: 'ZZZZZZ' });
  assert.equal((await a.next('join-failed')).reason, 'rate-limited');
});

test('a reload keeps the seat; strangers cannot take it', async (t) => {
  const hub = make(t);
  const a = device(hub, 'A'); const b = device(hub, 'B');
  a.say({ type: 'create', pub: 'pa' });
  const { code } = await a.next('created');
  b.say({ type: 'join', code, pub: 'pb' });
  const { seat } = await b.next('joined');
  hub.disconnect(b.token);
  await a.next('peer-away');
  const c = device(hub, 'C'); c.say({ type: 'join', code, pub: 'pc' });
  assert.equal((await c.next('join-failed')).reason, 'full');
  const b2 = device(hub, 'B'); b2.say({ type: 'join', code, seat, pub: 'pb2' });
  assert.equal((await b2.next('joined')).peer.pub, 'pa');
  assert.equal((await a.next('peer-joined')).pub, 'pb2');
});

test('session survives a server restart', async (t) => {
  const first = make(t);
  const a = device(first, 'A'); const b = device(first, 'B');
  a.say({ type: 'create', pub: 'pa' }); const { code, seat } = await a.next('created');
  b.say({ type: 'join', code, pub: 'pb' }); const other = await b.next('joined');
  const second = make(t);
  const a2 = device(second, 'A'); const b2 = device(second, 'B');
  a2.say({ type: 'join', code, seat, pub: 'pa' }); await a2.next('joined');
  b2.say({ type: 'join', code, seat: other.seat, pub: 'pb' });
  assert.equal((await a2.next('peer-joined')).pub, 'pb');
});

test('invite: decline, cancel and busy', async (t) => {
  const hub = make(t);
  const a = device(hub, 'A'); const b = device(hub, 'B'); const c = device(hub, 'C');
  a.say({ type: 'invite', targetId: b.id, pub: 'pa' });
  await b.next('invited');
  c.say({ type: 'invite', targetId: b.id, pub: 'pc' });
  assert.equal((await c.next('invite-closed')).reason, 'busy');
  b.say({ type: 'invite-decline' });
  assert.equal((await a.next('invite-closed')).reason, 'declined');
  a.say({ type: 'invite', targetId: b.id, pub: 'pa' });
  await b.next('invited');
  a.say({ type: 'leave' });
  await b.next('invite-cancelled');
  assert.equal(hub.rooms.size, 0);
});

test('unconfirmed messages are sent again and retried batches are ignored', async (t) => {
  const hub = make(t);
  const { token } = hub.connect({ nickname: 'A', ip: '1.1.1.1' });
  const [first] = await hub.poll(token, 0);
  assert.equal((await hub.poll(token, 0))[0].seq, first.seq);
  hub.receive(token, 1, [{ type: 'create' }]);
  const { code } = [...hub.rooms.values()][0];
  hub.receive(token, 1, [{ type: 'create' }]);
  assert.ok(hub.rooms.has(code));
});

test('silent clients and abandoned seats are swept', async (t) => {
  const hub = make(t, { clientTimeoutMs: 10, seatGraceMs: 10, sweepMs: 10 });
  const a = device(hub, 'A');
  a.say({ type: 'create' });
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(hub.stats(), { clients: 0, rooms: 0 });
});
