import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// In-memory sessions. Nothing here is ever written down: no database, no file,
// no log line containing a verifier. A restart is an ending, not a recovery.

const scryptAsync = promisify(scrypt);

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_LENGTH = 6;

// N=2^15, r=8, p=3 is the OWASP-aligned band: ~32 MiB and a few hundred ms per
// attempt, on the libuv thread pool so a transfer is never stalled by a login.
export const KDF = { N: 1 << 15, r: 8, p: 3, maxmem: 96 * 1024 * 1024 };

export const MAX_ATTEMPTS = 5;
export const PENDING_TTL_MS = 30_000;
export const IDLE_TTL_MS = 30 * 60_000;
export const ABSOLUTE_TTL_MS = 60 * 60_000;
const MAX_NAME = 200;

export class LimitError extends Error {
  constructor(message) {
    super(message);
    this.code = 'limit';
  }
}

export class SessionStore {
  #sessions = new Map();
  #destroyHook = null;

  constructor({ now = Date.now, limits = {}, kdf = null } = {}) {
    this.now = now;
    this.kdf = kdf || KDF;
    this.limits = {
      openPerUid: 2,
      openPerIp: 4,
      maxNameLength: MAX_NAME,
      ...limits,
    };
  }

  onDestroy(fn) {
    this.#destroyHook = fn;
  }

  get size() {
    return this.#sessions.size;
  }

  get(id) {
    return this.#sessions.get(String(id || '').toUpperCase()) || null;
  }

  all() {
    return [...this.#sessions.values()];
  }

  #openFor(predicate) {
    let count = 0;
    for (const session of this.#sessions.values()) {
      if (predicate(session)) count += 1;
    }
    return count;
  }

  createId() {
    for (let attempt = 0; attempt < 12; attempt++) {
      let id = '';
      const bytes = randomBytes(ID_LENGTH);
      for (let i = 0; i < ID_LENGTH; i++) id += ALPHABET[bytes[i] % ALPHABET.length];
      if (!this.#sessions.has(id)) return id;
    }
    throw new Error('id-space-exhausted');
  }

  create({ uid, ip, meta }) {
    const openUploads = this.#openFor((session) => session.uid === uid);
    if (openUploads >= this.limits.openPerUid) {
      throw new LimitError(`You already have ${this.limits.openPerUid} open transfers.`);
    }
    const openFromIp = this.#openFor((session) => session.ip === ip);
    if (openFromIp >= this.limits.openPerIp) {
      throw new LimitError('Too many open transfers from this address.');
    }

    const id = this.createId();
    const session = {
      id,
      uid,
      ip,
      createdAt: this.now(),
      touchedAt: this.now(),
      state: 'pending',
      meta: normalizeMeta(meta, this.limits.maxNameLength),
      verifier: null,
      attempts: 0,
      uploadToken: randomToken(),
      downloadToken: null,
      sockets: { upload: null, download: null },
      acked: -1,
      received: 0,
      startedAt: 0,
      lastProgressAt: 0,
      forwarding: false,
      queuedFrame: null,
      lastBroadcastAt: 0,
    };
    this.#sessions.set(id, session);
    return session;
  }

  // Stage one runs in the browser, so `key` is the PBKDF2 digest and the
  // password itself never reaches this process.
  async setVerifier(id, key) {
    const session = this.get(id);
    if (!session || session.state !== 'pending') return false;
    session.verifier = await deriveVerifier(key, id, this.kdf);
    session.state = 'waiting';
    session.touchedAt = this.now();
    return true;
  }

  // One opaque answer: we never say whether the id existed.
  async verify(id, key) {
    const session = this.get(id);
    if (!session || !session.verifier || session.state === 'dead') return null;
    if (session.state !== 'waiting' && session.state !== 'claimed') return null;

    const candidate = await deriveVerifier(key, id, this.kdf);
    const ok = sameBytes(candidate, session.verifier);
    session.touchedAt = this.now();

    if (!ok) {
      session.attempts += 1;
      if (session.attempts >= MAX_ATTEMPTS) this.destroy(session.id, 'too-many-attempts');
      return null;
    }

    session.attempts = 0;
    session.downloadToken = randomToken();
    session.state = 'claimed';
    return session;
  }

  touch(id) {
    const session = this.get(id);
    if (session) session.touchedAt = this.now();
  }

  destroy(id, reason = 'closed') {
    const session = this.get(id);
    if (!session) return null;
    this.#sessions.delete(session.id);
    session.state = 'dead';
    session.reason = reason;
    try {
      this.#destroyHook?.(session, reason);
    } catch {
      // A hook failure must not keep a dead session in the map.
    }
    return session;
  }

  // Idle and absolute lifetimes, plus the short window a pending session gets
  // to submit its verifier.
  sweep(now = this.now()) {
    const expired = [];
    for (const session of this.#sessions.values()) {
      const age = now - session.createdAt;
      const idle = now - session.touchedAt;
      const pending = session.state === 'pending' && age > PENDING_TTL_MS;
      const gone = age > ABSOLUTE_TTL_MS || idle > IDLE_TTL_MS;
      if (pending || gone) expired.push(session.id);
    }
    for (const id of expired) this.destroy(id, 'expired');
    return expired.length;
  }
}

export function normalizeMeta(meta, maxName = MAX_NAME) {
  const size = Number(meta?.size);
  if (!Number.isFinite(size) || size <= 0 || !Number.isInteger(size)) {
    throw new Error('bad-size');
  }
  const name = String(meta?.name ?? '').slice(0, maxName).replace(/[\u0000-\u001f]/g, '');
  if (!name) throw new Error('bad-name');
  return {
    name,
    size,
    type: String(meta?.type ?? 'application/octet-stream').slice(0, 120),
    lastModified: Number(meta?.lastModified) || 0,
  };
}

async function deriveVerifier(key, id, kdf = KDF) {
  if (!(key instanceof Uint8Array) || key.byteLength < 16) throw new Error('bad-key');
  return scryptAsync(key, Buffer.from(id, 'utf8'), 32, kdf);
}

function sameBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function randomToken() {
  return randomBytes(32).toString('base64url');
}

export function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
