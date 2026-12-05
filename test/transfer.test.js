import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import { start } from '../src/index.js';
import { CHUNK_SIZE, decodeFrame, encodeFrame } from '../src/frames.js';

const FAST_KDF = { N: 1024, r: 8, p: 1, maxmem: 32 * 1024 * 1024 };
const ENV = { DROP_DEV_AUTH: '1' };

class Client {
  static connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const client = new Client(ws);
      ws.once('open', () => resolve(client));
      ws.once('error', reject);
    });
  }

  constructor(ws) {
    this.ws = ws;
    this.binary = [];
    this.buffered = new Map();
    this.waiters = new Map();
    this.binaryWaiters = [];

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        this.binary.push(Buffer.from(data));
        this.binaryWaiters = this.binaryWaiters.filter((waiter) => !waiter());
        return;
      }
      const message = JSON.parse(String(data));
      const queue = this.waiters.get(message.type);
      const waiter = queue?.shift();
      if (waiter) {
        waiter(message);
        return;
      }
      const list = this.buffered.get(message.type) || [];
      list.push(message);
      this.buffered.set(message.type, list);
    });
  }

  next(type, timeout = 5000) {
    const ready = this.buffered.get(type);
    if (ready?.length) return Promise.resolve(ready.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for "${type}"`)), timeout);
      const queue = this.waiters.get(type) || [];
      queue.push((message) => {
        clearTimeout(timer);
        resolve(message);
      });
      this.waiters.set(type, queue);
    });
  }

  waitBinary(count, timeout = 5000) {
    if (this.binary.length >= count) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`timed out waiting for ${count} chunks, got ${this.binary.length}`)),
        timeout,
      );
      this.binaryWaiters.push(() => {
        if (this.binary.length < count) return false;
        clearTimeout(timer);
        resolve();
        return true;
      });
    });
  }

  send(message) {
    this.ws.send(JSON.stringify(message));
  }

  sendFrame(frame) {
    this.ws.send(frame, { binary: true });
  }

  close() {
    this.ws.terminate();
  }
}

async function createTransfer(app, { uid = 'dev:alice', name = 'file.bin', size }) {
  const created = await fetch(`${app.url}/sessions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${uid}`, 'content-type': 'application/json' },
    body: JSON.stringify({ meta: { name, size, type: 'application/octet-stream' } }),
  });
  assert.equal(created.status, 201, 'session creation should succeed');
  const { id, token } = await created.json();

  const key = randomBytes(32);
  const keyB64 = key.toString('base64url');
  const put = await fetch(`${app.url}/sessions/${id}/verifier`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ key: keyB64 }),
  });
  assert.equal(put.status, 204, 'verifier should be accepted');

  return { id, token, keyB64, size };
}

function claim(app, id, key) {
  return fetch(`${app.url}/sessions/${id}/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key }),
  });
}

function wsUrl(app, id, role, token) {
  return `${app.url.replace('http://', 'ws://')}/sessions/${id}/ws?role=${role}&token=${token}`;
}

// Creates the session, claims it and connects both sides. Returns the parts a
// test needs to drive the handshake itself.
async function pair(app, options) {
  const { id, token, keyB64, size } = await createTransfer(app, options);
  const up = await Client.connect(wsUrl(app, id, 'upload', token));

  const claimed = await claim(app, id, keyB64);
  assert.equal(claimed.status, 200, 'claim with the right key should succeed');
  const claimBody = await claimed.json();
  assert.equal(claimBody.meta.size, size);

  const down = await Client.connect(wsUrl(app, id, 'download', claimBody.token));
  return { id, up, down };
}

async function confirmBoth(pairing) {
  pairing.up.send({ type: 'confirm' });
  const joined = await pairing.down.next('joined');
  pairing.down.send({ type: 'confirm' });
  return joined;
}

test('a file crosses both sockets and the bytes match', async (t) => {
  const app = await start({ port: 0, env: ENV, kdf: FAST_KDF, log: () => {} });
  t.after(() => app.close());

  const size = CHUNK_SIZE * 3 + 128;
  const source = randomBytes(size);
  const pairing = await pair(app, { size });

  await confirmBoth(pairing);
  await pairing.up.next('ready');
  await pairing.down.next('ready');

  const chunks = Math.ceil(size / CHUNK_SIZE);
  for (let seq = 0; seq < chunks; seq++) {
    const payload = source.subarray(seq * CHUNK_SIZE, Math.min(size, (seq + 1) * CHUNK_SIZE));
    pairing.up.sendFrame(encodeFrame(seq, payload, seq === chunks - 1 ? 1 : 0));
  }

  await pairing.down.waitBinary(chunks);

  // The relay forwards whole frames untouched, headers included: it never
  // re-encodes, so it cannot corrupt what it carries.
  const decoded = pairing.down.binary.map((frame) => decodeFrame(frame));
  assert.deepEqual(
    decoded.map((frame) => frame.seq),
    Array.from({ length: chunks }, (_, seq) => seq),
  );
  assert.equal(Buffer.concat(decoded.map((frame) => Buffer.from(frame.payload))).length, size);
  assert.deepEqual(Buffer.concat(decoded.map((frame) => Buffer.from(frame.payload))), source);

  pairing.down.send({ type: 'ack', seq: chunks - 1, received: size });
  pairing.up.send({ type: 'done', bytes: size });

  assert.equal((await pairing.down.next('done')).bytes, size);
  assert.equal((await pairing.up.next('done')).bytes, size);
  assert.equal(app.queue.active, null, 'the slot is released when a transfer finishes');
});

test('a second transfer waits for the slot and then runs', async (t) => {
  const app = await start({ port: 0, env: ENV, kdf: FAST_KDF, log: () => {} });
  t.after(() => app.close());

  const size = CHUNK_SIZE * 2;
  const first = await pair(app, { uid: 'dev:alice', size });
  const second = await pair(app, { uid: 'dev:bob', size });

  await confirmBoth(first);
  await first.up.next('ready');
  await first.down.next('ready');

  await confirmBoth(second);
  const queued = await second.up.next('queued');
  assert.equal(queued.position, 1, 'the second transfer is next in line, not running');
  assert.ok(queued.etaHigh >= queued.etaLow);

  // Nothing about the second may start while the first is live.
  assert.equal(app.queue.active.id, first.id);
  assert.equal(app.queue.depth, 1);

  const source = randomBytes(size);
  const chunks = Math.ceil(size / CHUNK_SIZE);
  for (let seq = 0; seq < chunks; seq++) {
    const payload = source.subarray(seq * CHUNK_SIZE, Math.min(size, (seq + 1) * CHUNK_SIZE));
    first.up.sendFrame(encodeFrame(seq, payload, seq === chunks - 1 ? 1 : 0));
  }
  await first.down.waitBinary(chunks);
  first.up.send({ type: 'done', bytes: size });
  await first.up.next('done');

  const started = await second.up.next('ready');
  assert.ok(started);
  assert.equal(app.queue.active.id, second.id);

  for (let seq = 0; seq < chunks; seq++) {
    const payload = source.subarray(seq * CHUNK_SIZE, Math.min(size, (seq + 1) * CHUNK_SIZE));
    second.up.sendFrame(encodeFrame(seq, payload, seq === chunks - 1 ? 1 : 0));
  }
  await second.down.waitBinary(chunks);
  second.up.send({ type: 'done', bytes: size });
  await second.up.next('done');
});

test('a wrong password and an unknown id are indistinguishable', async (t) => {
  const app = await start({ port: 0, env: ENV, kdf: FAST_KDF, log: () => {} });
  t.after(() => app.close());

  const { id } = await createTransfer(app, { size: 64 });

  const unknown = await claim(app, 'ZZZZZZ', randomBytes(32).toString('base64url'));
  const wrong = await claim(app, id, randomBytes(32).toString('base64url'));

  assert.equal(unknown.status, wrong.status);
  assert.deepEqual(await unknown.json(), await wrong.json());
});

test('an uploader can decline a claim and stay open', async (t) => {
  const app = await start({ port: 0, env: ENV, kdf: FAST_KDF, log: () => {} });
  t.after(() => app.close());

  const { id, token, keyB64 } = await createTransfer(app, { size: 64 });
  const up = await Client.connect(wsUrl(app, id, 'upload', token));

  const claimed = await claim(app, id, keyB64);
  const claimBody = await claimed.json();
  assert.equal((await up.next('claim')).type, 'claim');

  const down = await Client.connect(wsUrl(app, id, 'download', claimBody.token));
  await down.next('meta');

  up.send({ type: 'deny' });
  assert.equal((await down.next('declined')).type, 'declined');
  assert.equal((await up.next('waiting')).type, 'waiting');

  // Still claimable: a decline is not a destruction.
  assert.equal((await claim(app, id, keyB64)).status, 200);
});

test('the status endpoint reports the slot and the line', async (t) => {
  const app = await start({ port: 0, env: ENV, kdf: FAST_KDF, log: () => {} });
  t.after(() => app.close());

  const status = await (await fetch(`${app.url}/status`)).json();
  assert.equal(status.active, 0);
  assert.equal(status.queueDepth, 0);
  assert.equal(status.version, '0.1.0');
});

test('cross-origin uploads are refused when the origin is not allowed', async (t) => {
  const app = await start({ port: 0, env: ENV, kdf: FAST_KDF, log: () => {} });
  t.after(() => app.close());

  const res = await fetch(`${app.url}/sessions`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer dev:alice',
      'content-type': 'application/json',
      origin: 'https://evil.example',
    },
    body: JSON.stringify({ meta: { name: 'x', size: 1 } }),
  });
  assert.equal(res.status, 403);

  const allowed = await fetch(`${app.url}/sessions`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer dev:alice',
      'content-type': 'application/json',
      origin: 'http://localhost:5173',
    },
    body: JSON.stringify({ meta: { name: 'x', size: 1 } }),
  });
  assert.equal(allowed.status, 201);
});
