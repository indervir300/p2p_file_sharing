import test from 'node:test';
import assert from 'node:assert/strict';
import { PeerSession } from '../src/lib/peer-session.js';

/** Two sessions joined by an in-memory relay that can be cut. */
async function pair() {
  const ends = [{}, {}];
  const wire = { up: true };
  ends.forEach((end, i) => {
    end.items = new Map();
    end.session = new PeerSession({
      useWebRTC: false,
      onLink: (link) => { end.link = { ...end.link, ...link }; },
      onTransfer: (u) => end.items.set(u.id, { ...end.items.get(u.id), ...u }),
      send: ({ type, data }) => {
        if (!wire.up) return;
        const other = ends[1 - i].session;
        end.sentRaw = (end.sentRaw || '') + (type === 'relay' ? data.slice(0, 200) : '');
        setTimeout(() => (type === 'relay' ? other.handleRelay(data) : other.handleSignal(data)), 0);
      },
    });
  });
  const [a, b] = ends;
  const link = async () => {
    const pubs = [await a.session.publicKey(), await b.session.publicKey()];
    await Promise.all([a.session.peerPresent(pubs[1], true), b.session.peerPresent(pubs[0], false)]);
  };
  await link();
  return { a, b, wire, link };
}
const waitFor = async (check, ms = 15000) => {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); }
};
const bytes = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i += 1) b[i] = (i * 31 + (i >> 8)) & 255; return b; };
const file = (n, name = 'data.bin') => new File([bytes(n)], name, { type: 'application/x-test' });
const list = (end) => [...end.items.values()];
const same = async (blob, n) => assert.ok(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(bytes(n))));

test('both sides derive the same check code', async () => {
  const { a, b } = await pair();
  assert.match(a.link.checkCode, /^\d{3} \d{3}$/);
  assert.equal(a.link.checkCode, b.link.checkCode);
});

test('files travel both ways at once, including empty ones', async () => {
  const { a, b } = await pair();
  a.session.addFile(file(5_000_000)); a.session.addFile(file(0, 'empty.txt'));
  b.session.addFile(file(3_000_001, '../../evil.txt'));
  await waitFor(() => [...list(a), ...list(b)].length === 6 && [...list(a), ...list(b)].every((t) => t.status === 'done'));
  const [big, empty] = list(b).filter((t) => t.direction === 'in');
  await same(big.blob, 5_000_000);
  assert.equal(empty.blob.size, 0);
  const back = list(a).find((t) => t.direction === 'in');
  assert.equal(back.name, 'evil.txt');
  await same(back.blob, 3_000_001);
});

test('resumes where it stopped after the link drops', async () => {
  const { a, b, wire, link } = await pair();
  const size = 12_000_000;
  a.session.addFile(file(size));
  await waitFor(() => (b.session.incoming?.received || 0) > 2_000_000);
  wire.up = false;
  await new Promise((r) => setTimeout(r, 50));
  a.session.closeLink(); b.session.closeLink();
  const before = b.session.incoming.received;
  assert.ok(before < size);
  wire.up = true;
  await link();
  await waitFor(() => list(a)[0].status === 'done');
  assert.equal(list(b).length, 1);
  await same(list(b)[0].blob, size);
});

test('cancel from either side moves on to the next file', async () => {
  const { a, b } = await pair();
  const first = a.session.addFile(file(20_000_000)); a.session.addFile(file(1000));
  await waitFor(() => (b.session.incoming?.received || 0) > 500_000);
  a.session.cancel(first);
  await waitFor(() => list(a)[1].status === 'done');
  assert.deepEqual(list(b).map((t) => t.status), ['canceled', 'done']);
  a.session.addFile(file(20_000_000));
  await waitFor(() => (b.session.incoming?.received || 0) > 500_000);
  b.session.cancel(b.session.incoming.id);
  await waitFor(() => list(a)[2].status === 'canceled');
});

test('the relay never carries readable names', async () => {
  const { a } = await pair();
  a.session.addFile(file(10, 'salary-secret.pdf'));
  await waitFor(() => list(a)[0].status === 'done');
  assert.ok(!Buffer.from(a.sentRaw, 'base64').toString('latin1').includes('salary'));
});
