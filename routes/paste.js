import { json, fail, unauthorized } from '../lib/responses.js';
import { verifyIdToken } from '../lib/token.js';
import { checkRateLimit } from '../lib/ratelimit.js';
import { fsGet, fsCreate, fsAdd, fsPatch, fsQuery, fsDelete } from '../lib/firebase-admin.js';

/*
 * Pastebin for the Plutonium app. Signed-in users create pastes with a small
 * id (3 to 6 characters), unlisted or private visibility, optional expiry and
 * burn after read. Every save keeps a version, and the owner can view or
 * restore old versions. Bodies live in Firestore with the service account.
 */
const PASTES = 'surl_pastes';
const VERSIONS = 'versions';
const REPORTS = 'surl_reports';

const ID_RE = /^[a-z0-9_-]{3,6}$/;
const RESERVED = new Set(['api', 'admin', 'settings', 's', 'p', 'about', 'paste', 'report', 'mine', 'raw', 'new']);
const RANDOM_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const RANDOM_TRIES = 12;
const REPORT_ID_RE = /^[a-z0-9_-]{1,64}$/;

const CREATE_MAX = 60;
const CREATE_WINDOW_SECS = 3600;
const REPORT_MAX = 20;
const REPORT_WINDOW_SECS = 3600;

const MAX_BYTES = 200 * 1024;
const MAX_TITLE = 200;
const LANGUAGES = new Set(['text', 'json', 'javascript', 'typescript', 'html', 'css', 'markdown', 'python', 'bash']);
const VISIBILITIES = new Set(['unlisted', 'private']);
const EXPIRY_MS = {
  '1h':  1 * 60 * 60 * 1000,
  '1d':  1 * 24 * 60 * 60 * 1000,
  '7d':  7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

/* ---------- helpers ---------- */

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const length = 3 + (bytes[0] % 4);
  let id = '';
  for (let i = 0; i < length; i += 1) id += RANDOM_ALPHABET[bytes[i + 1] % RANDOM_ALPHABET.length];
  return id;
}

function byteLength(text) {
  return new TextEncoder().encode(text).length;
}

function expiryFrom(raw, now) {
  const key = String(raw ?? 'never').trim().toLowerCase();
  if (key === '' || key === 'never' || key === 'none') return { expiresAt: null };
  if (EXPIRY_MS[key]) return { expiresAt: now + EXPIRY_MS[key] };
  return { error: 'Expiry must be 1h, 1d, 7d, 30d or never.' };
}

function summary(id, doc) {
  return {
    id,
    title: doc.title || '',
    language: doc.language || 'text',
    visibility: doc.visibility === 'private' ? 'private' : 'unlisted',
    createdAt: doc.createdAt || 0,
    updatedAt: doc.updatedAt || doc.createdAt || 0,
    expiresAt: doc.expiresAt ?? null,
    burn: doc.burn === true,
    currentVersion: doc.currentVersion || 0,
    size: doc.size || 0,
  };
}

function notFound() {
  return fail('Paste not found.', 404, { code: 'NOT_FOUND' });
}

function versionPath(id, version) {
  return `${PASTES}/${id}/${VERSIONS}/${version}`;
}

async function deleteVersions(env, id) {
  const rows = await fsQuery(env, `${PASTES}/${id}`, { from: [{ collectionId: VERSIONS }], limit: 1000 });
  for (const row of rows) {
    await fsDelete(env, versionPath(id, row.id)).catch(() => {});
  }
}

/* Clear the content and keep the document as a marker, so the id is never reused. */
async function tombstone(env, id) {
  await deleteVersions(env, id);
  await fsPatch(
    env,
    `${PASTES}/${id}`,
    { deleted: true, deletedAt: Date.now(), title: '', currentVersion: 0, language: 'text', size: 0 },
    ['deleted', 'deletedAt', 'title', 'currentVersion', 'language', 'size'],
  );
}

async function ownerPaste(env, id, auth) {
  if (!auth) return { error: unauthorized() };
  if (!ID_RE.test(id) || RESERVED.has(id)) return { error: notFound() };
  const doc = await fsGet(env, `${PASTES}/${id}`);
  if (!doc || doc.deleted === true || doc.owner !== auth.uid) return { error: notFound() };
  if (typeof doc.expiresAt === 'number' && doc.expiresAt <= Date.now()) return { error: fail('This paste has expired.', 410, { code: 'EXPIRED' }) };
  return { doc };
}

/* Read access for view and raw. Returns the content and burns the paste when
   a non-owner reads a burn paste. */
async function readPaste(env, url, id, auth) {
  if (!ID_RE.test(id) || RESERVED.has(id)) return { error: notFound() };
  const doc = await fsGet(env, `${PASTES}/${id}`);
  if (!doc || doc.deleted === true) return { error: notFound() };
  const isOwner = Boolean(auth && auth.uid === doc.owner);
  if (doc.visibility === 'private' && !isOwner) return { error: notFound() };
  if (typeof doc.expiresAt === 'number' && doc.expiresAt <= Date.now()) {
    return { error: fail('This paste has expired.', 410, { code: 'EXPIRED' }) };
  }

  const requested = parseInt(url.searchParams.get('v') || '', 10);
  const version = isOwner && Number.isInteger(requested) && requested > 0 ? requested : doc.currentVersion;
  const versionDoc = await fsGet(env, versionPath(id, version));
  if (!versionDoc) return { error: notFound() };

  const willBurn = doc.burn === true && !isOwner;
  if (willBurn) {
    await tombstone(env, id);
  }

  return {
    paste: summary(id, doc),
    version: Number(version),
    content: typeof versionDoc.content === 'string' ? versionDoc.content : '',
    title: typeof versionDoc.title === 'string' ? versionDoc.title : doc.title || '',
    language: LANGUAGES.has(versionDoc.language) ? versionDoc.language : doc.language || 'text',
    isOwner,
    versionCount: doc.currentVersion || 1,
    burned: willBurn,
  };
}

/* ---------- router ---------- */

export async function handle(request, env, url, path) {
  const rest = path === '' ? '/' : path;
  const method = request.method;

  if (rest === '/report' && method === 'POST') return reportPaste(request, env);
  if (rest === '/mine' && method === 'GET') return listMine(request, env);
  if (rest === '/' && method === 'POST') return createPaste(request, env);
  if (rest === '/') return fail('Not found', 404);

  const parts = rest.split('/').filter(Boolean);
  const id = (parts[0] || '').toLowerCase();

  if (parts.length === 1) {
    if (method === 'GET') return viewPaste(request, env, url, id);
    if (method === 'PUT') return updatePaste(request, env, id);
    if (method === 'DELETE') return deletePaste(request, env, id);
    return fail('Method not allowed', 405);
  }

  if (parts.length === 2 && parts[1] === 'raw' && method === 'GET') return rawPaste(request, env, url, id);
  if (parts.length === 2 && parts[1] === 'versions' && method === 'GET') return listVersions(request, env, id);
  if (parts.length === 2 && parts[1] === 'restore' && method === 'POST') return restoreVersion(request, env, id);
  if (parts.length === 3 && parts[1] === 'versions' && method === 'GET') return getVersion(request, env, id, parts[2]);

  return fail('Not found', 404);
}

/* ---------- create ---------- */

async function createPaste(request, env) {
  const auth = await verifyIdToken(request, env);
  if (!auth) return unauthorized();

  const rl = await checkRateLimit(env, {
    scope: 'paste-create',
    uid: auth.uid,
    max: CREATE_MAX,
    windowSecs: CREATE_WINDOW_SECS,
  });
  if (rl.limited) {
    const retryAfter = rl.reset ? Math.max(0, rl.reset - Math.floor(Date.now() / 1000)) : CREATE_WINDOW_SECS;
    return json(
      { error: `You can make ${CREATE_MAX} pastes per hour. Try again in ${Math.ceil(retryAfter / 60)} minutes.`, code: 'RATE_LIMITED', retry_after: retryAfter },
      429,
      { 'Retry-After': String(retryAfter) },
    );
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('Send a JSON body.', 400, { code: 'INVALID_BODY' });

  if (typeof body.content !== 'string' || body.content.length === 0) {
    return fail('Enter some text to paste.', 400, { code: 'EMPTY_CONTENT' });
  }
  const size = byteLength(body.content);
  if (size > MAX_BYTES) return fail('That paste is too large. The limit is 200 KB.', 400, { code: 'TOO_LARGE' });

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, MAX_TITLE) : '';
  const language = typeof body.language === 'string' && LANGUAGES.has(body.language) ? body.language : 'text';
  const visibility = typeof body.visibility === 'string' && VISIBILITIES.has(body.visibility) ? body.visibility : 'unlisted';
  const burn = body.burn === true;

  const now = Date.now();
  const expiry = expiryFrom(body.expiresIn, now);
  if (expiry.error) return fail(expiry.error, 400, { code: 'INVALID_EXPIRY' });

  const customRaw = typeof body.id === 'string' ? body.id.trim().toLowerCase() : '';
  let custom = '';
  if (customRaw) {
    if (!ID_RE.test(customRaw)) {
      return fail('A custom id must be 3 to 6 characters: letters, digits, dash or underscore.', 400, { code: 'INVALID_ID' });
    }
    if (RESERVED.has(customRaw)) {
      return fail('That id is reserved. Choose another one.', 400, { code: 'RESERVED_ID' });
    }
    custom = customRaw;
  }

  const doc = {
    owner: auth.uid,
    title,
    language,
    visibility,
    createdAt: now,
    updatedAt: now,
    expiresAt: expiry.expiresAt,
    burn,
    currentVersion: 1,
    size,
    deleted: false,
  };
  const versionData = { version: 1, content: body.content, title, language, size, createdAt: now };

  const tries = custom ? 1 : RANDOM_TRIES;
  for (let i = 0; i < tries; i += 1) {
    const id = custom || randomId();
    const created = await fsCreate(env, `${PASTES}/${id}`, doc);
    if (!created.ok) {
      if (custom) return fail('That id is already taken. Choose another one.', 409, { code: 'ID_TAKEN' });
      continue;
    }
    try {
      await fsCreate(env, versionPath(id, 1), versionData);
    } catch (err) {
      await fsDelete(env, `${PASTES}/${id}`).catch(() => {});
      throw err;
    }
    return json({ paste: summary(id, doc) }, 201);
  }
  return fail('Could not make a free id right now. Try again.', 503, { code: 'ID_SPACE_FULL' });
}

/* ---------- list mine ---------- */

async function listMine(request, env) {
  const auth = await verifyIdToken(request, env);
  if (!auth) return unauthorized();

  const rows = await fsQuery(env, '', {
    from: [{ collectionId: PASTES }],
    where: {
      fieldFilter: { field: { fieldPath: 'owner' }, op: 'EQUAL', value: { stringValue: auth.uid } },
    },
    limit: 500,
  });
  const now = Date.now();
  const pastes = rows
    .filter((row) => row.deleted !== true)
    .filter((row) => typeof row.expiresAt !== 'number' || row.expiresAt > now)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map((row) => summary(row.id, row));
  return json({ pastes });
}

/* ---------- view, raw ---------- */

async function viewPaste(request, env, url, id) {
  const auth = await verifyIdToken(request, env);
  const result = await readPaste(env, url, id, auth);
  if (result.error) return result.error;
  return json({
    paste: result.paste,
    version: result.version,
    versionCount: result.versionCount,
    title: result.title,
    language: result.language,
    content: result.content,
    isOwner: result.isOwner,
    burned: result.burned,
  });
}

async function rawPaste(request, env, url, id) {
  const auth = await verifyIdToken(request, env);
  const result = await readPaste(env, url, id, auth);
  if (result.error) return result.error;
  return new Response(result.content, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain;charset=UTF-8',
      'Content-Disposition': `inline; filename="${id}.txt"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

/* ---------- update (new version) ---------- */

async function updatePaste(request, env, id) {
  const auth = await verifyIdToken(request, env);
  const owned = await ownerPaste(env, id, auth);
  if (owned.error) return owned.error;
  const doc = owned.doc;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('Send a JSON body.', 400, { code: 'INVALID_BODY' });

  const currentVersion = doc.currentVersion || 0;
  const current = await fsGet(env, versionPath(id, currentVersion));
  if (!current) return notFound();

  const content = typeof body.content === 'string' ? body.content : current.content || '';
  if (!content) return fail('Enter some text to paste.', 400, { code: 'EMPTY_CONTENT' });
  const size = byteLength(content);
  if (size > MAX_BYTES) return fail('That paste is too large. The limit is 200 KB.', 400, { code: 'TOO_LARGE' });

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, MAX_TITLE) : (doc.title || '');
  const language = typeof body.language === 'string' && LANGUAGES.has(body.language) ? body.language : (doc.language || 'text');
  const visibility = typeof body.visibility === 'string' && VISIBILITIES.has(body.visibility) ? body.visibility : (doc.visibility || 'unlisted');

  const now = Date.now();
  const nextVersion = currentVersion + 1;
  const created = await fsCreate(env, versionPath(id, nextVersion), {
    version: nextVersion,
    content,
    title,
    language,
    size,
    createdAt: now,
  });
  if (!created.ok) return fail('Could not save the new version. Try again.', 503, { code: 'VERSION_CONFLICT' });

  await fsPatch(
    env,
    `${PASTES}/${id}`,
    { title, language, visibility, updatedAt: now, currentVersion: nextVersion, size },
    ['title', 'language', 'visibility', 'updatedAt', 'currentVersion', 'size'],
  );
  return json({ paste: summary(id, { ...doc, title, language, visibility, updatedAt: now, currentVersion: nextVersion, size }) });
}

/* ---------- delete ---------- */

async function deletePaste(request, env, id) {
  const auth = await verifyIdToken(request, env);
  const owned = await ownerPaste(env, id, auth);
  if (owned.error) return owned.error;
  await tombstone(env, id);
  return json({ ok: true });
}

/* ---------- versions ---------- */

async function listVersions(request, env, id) {
  const auth = await verifyIdToken(request, env);
  const owned = await ownerPaste(env, id, auth);
  if (owned.error) return owned.error;

  const rows = await fsQuery(env, `${PASTES}/${id}`, { from: [{ collectionId: VERSIONS }], limit: 200 });
  const versions = rows
    .map((row) => ({
      version: Number(row.id),
      title: row.title || '',
      language: row.language || 'text',
      size: row.size || 0,
      createdAt: row.createdAt || 0,
    }))
    .filter((row) => Number.isFinite(row.version))
    .sort((a, b) => b.version - a.version);
  return json({ currentVersion: owned.doc.currentVersion || 1, versions });
}

async function getVersion(request, env, id, rawVersion) {
  const auth = await verifyIdToken(request, env);
  const owned = await ownerPaste(env, id, auth);
  if (owned.error) return owned.error;

  const version = parseInt(rawVersion, 10);
  if (!Number.isInteger(version) || version < 1) return notFound();
  const doc = await fsGet(env, versionPath(id, version));
  if (!doc) return notFound();
  return json({
    version,
    title: doc.title || '',
    language: doc.language || 'text',
    content: doc.content || '',
    size: doc.size || 0,
    createdAt: doc.createdAt || 0,
  });
}

async function restoreVersion(request, env, id) {
  const auth = await verifyIdToken(request, env);
  const owned = await ownerPaste(env, id, auth);
  if (owned.error) return owned.error;
  const doc = owned.doc;

  const body = await request.json().catch(() => null);
  const wanted = body && Number.isInteger(body.version) ? body.version : parseInt(body?.version, 10);
  if (!Number.isInteger(wanted) || wanted < 1) return fail('version is required.', 400, { code: 'INVALID_VERSION' });

  const old = await fsGet(env, versionPath(id, wanted));
  if (!old) return notFound();

  const now = Date.now();
  const nextVersion = (doc.currentVersion || 0) + 1;
  const content = old.content || '';
  const title = old.title || '';
  const language = LANGUAGES.has(old.language) ? old.language : 'text';
  const size = byteLength(content);

  const created = await fsCreate(env, versionPath(id, nextVersion), {
    version: nextVersion,
    content,
    title,
    language,
    size,
    createdAt: now,
    restoredFrom: wanted,
  });
  if (!created.ok) return fail('Could not restore that version. Try again.', 503, { code: 'VERSION_CONFLICT' });

  await fsPatch(
    env,
    `${PASTES}/${id}`,
    { title, language, updatedAt: now, currentVersion: nextVersion, size },
    ['title', 'language', 'updatedAt', 'currentVersion', 'size'],
  );
  return json({
    paste: summary(id, { ...doc, title, language, updatedAt: now, currentVersion: nextVersion, size }),
    restoredFrom: wanted,
  });
}

/* ---------- report ---------- */

async function reportPaste(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rl = await checkRateLimit(env, {
    scope: 'paste-report',
    uid: ip,
    max: REPORT_MAX,
    windowSecs: REPORT_WINDOW_SECS,
  });
  if (rl.limited) return fail('Too many reports. Try again later.', 429, { code: 'RATE_LIMITED' });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('Invalid JSON', 400);

  const id = String(body.id || '').trim().toLowerCase();
  if (!REPORT_ID_RE.test(id)) return fail('id is required.', 400, { code: 'INVALID_ID' });
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';

  await fsAdd(env, REPORTS, { kind: 'paste', id, reason, createdAt: Date.now(), resolved: false });
  return json({ ok: true }, 201);
}

/* ---------- daily cleanup (cron trigger on the API Worker) ---------- */

export async function cleanupExpiredPastes(env) {
  const now = Date.now();
  const rows = await fsQuery(env, '', {
    from: [{ collectionId: PASTES }],
    where: {
      fieldFilter: { field: { fieldPath: 'deleted' }, op: 'EQUAL', value: { booleanValue: false } },
    },
    limit: 1000,
  });
  let count = 0;
  for (const row of rows) {
    if (typeof row.expiresAt !== 'number' || row.expiresAt > now) continue;
    await tombstone(env, row.id);
    count += 1;
  }
  return count;
}
