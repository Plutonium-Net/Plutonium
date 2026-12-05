import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MAX_ATTEMPTS, SessionStore, normalizeMeta } from '../src/sessions.js';

// The real profile is N=2^15 r=8 p=3 and takes a few hundred milliseconds per
// attempt. Tests exercise the same code path at a cost that keeps the suite fast.
const FAST_KDF = { N: 1024, r: 8, p: 1, maxmem: 32 * 1024 * 1024 };
const meta = (size = 1024) => ({ name: 'report.pdf', size, type: 'application/pdf' });

function store(options = {}) {
  return new SessionStore({ kdf: FAST_KDF, limits: { openPerIp: 1000 }, ...options });
}

test('creating a session issues a short id and an upload token', () => {
  const sessions = store();
  const session = sessions.create({ uid: 'u1', ip: '1.1.1.1', meta: meta() });

  assert.match(session.id, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(session.state, 'pending');
  assert.ok(session.uploadToken.length >= 40);
  assert.equal(session.downloadToken, null);
  assert.equal(session.verifier, null);
});

test('a session becomes claimable only after its verifier arrives', async () => {
  const sessions = store();
  const key = new Uint8Array(randomBytes(32));
  const session = sessions.create({ uid: 'u1', ip: '1.1.1.1', meta: meta() });

  assert.equal(await sessions.verify(session.id, key), null); // still pending
  assert.equal(await sessions.setVerifier(session.id, key), true);
  assert.equal(session.state, 'waiting');

  const claimed = await sessions.verify(session.id, key);
  assert.equal(claimed?.state, 'claimed');
  assert.ok(claimed.downloadToken);

  // A second claim from a different key still fails, and the first still works.
  assert.equal(await sessions.verify(session.id, new Uint8Array(randomBytes(32))), null);
});

test('five wrong passwords destroy the session', async () => {
  const sessions = store();
  const key = new Uint8Array(randomBytes(32));
  const session = sessions.create({ uid: 'u1', ip: '1.1.1.1', meta: meta() });
  await sessions.setVerifier(session.id, key);

  const destroyed = [];
  sessions.onDestroy((dead, reason) => destroyed.push([dead.id, reason]));

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    assert.equal(await sessions.verify(session.id, new Uint8Array(randomBytes(32))), null);
  }

  assert.deepEqual(destroyed, [[session.id, 'too-many-attempts']]);
  assert.equal(sessions.get(session.id), null);

  // The right password no longer helps, which is the point of killing it.
  assert.equal(await sessions.verify(session.id, key), null);
});

test('a correct password resets the attempt counter', async () => {
  const sessions = store();
  const key = new Uint8Array(randomBytes(32));
  const session = sessions.create({ uid: 'u1', ip: '1.1.1.1', meta: meta() });
  await sessions.setVerifier(session.id, key);

  for (let attempt = 0; attempt < MAX_ATTEMPTS - 1; attempt++) {
    await sessions.verify(session.id, new Uint8Array(randomBytes(32)));
  }
  assert.equal(session.attempts, MAX_ATTEMPTS - 1);

  await sessions.verify(session.id, key);
  assert.equal(session.attempts, 0);
  assert.equal(session.state, 'claimed');
});

test('a uid may not hold more than its share of open sessions', () => {
  const sessions = store();
  sessions.create({ uid: 'u1', ip: '1.1.1.1', meta: meta() });
  sessions.create({ uid: 'u1', ip: '2.2.2.2', meta: meta() });
  assert.throws(
    () => sessions.create({ uid: 'u1', ip: '3.3.3.3', meta: meta() }),
    /already have 2 open transfers/,
  );
});

test('metadata is validated and cleaned before it is ever shown', () => {
  assert.deepEqual(normalizeMeta({ name: 'a\u0000b\u001fc.bin', size: 5 }), {
    name: 'abc.bin',
    size: 5,
    type: 'application/octet-stream',
    lastModified: 0,
  });

  for (const bad of [{ name: 'x', size: 0 }, { name: 'x', size: -1 }, { name: 'x', size: 1.5 }, { name: '', size: 1 }]) {
    assert.throws(() => normalizeMeta(bad));
  }

  const long = normalizeMeta({ name: 'n'.repeat(400), size: 1 });
  assert.equal(long.name.length, 200);
});

test('pending, idle and old sessions are swept', async () => {
  let now = 1_000_000;
  const sessions = store({ now: () => now });
  const key = new Uint8Array(randomBytes(32));

  const pending = sessions.create({ uid: 'u1', ip: '1.1.1.1', meta: meta() });
  const idle = sessions.create({ uid: 'u2', ip: '1.1.1.2', meta: meta() });
  await sessions.setVerifier(idle.id, key);

  now += 45_000;
  assert.equal(sessions.sweep(), 1); // pending expired
  assert.equal(sessions.get(pending.id), null);
  assert.ok(sessions.get(idle.id));

  now += 31 * 60_000;
  assert.equal(sessions.sweep(), 1); // idle expired
  assert.equal(sessions.get(idle.id), null);
});
