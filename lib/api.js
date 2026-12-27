/*
 * Firestore access for the short link service goes through the API Worker.
 * The API Worker holds the Firebase service account; this Worker only sends
 * the shared key from SURL_KEY over the API service binding to /surl/*.
 */
const TIMEOUT_MS = 12000;

function api(env) {
  const binding = env.API;
  if (!binding || typeof binding.fetch !== 'function') throw new Error('API service binding is missing');
  const key = String(env.SURL_KEY || '').trim();
  if (!key) throw new Error('SURL_KEY is empty');
  return { binding, key };
}

async function call(env, path, init = {}) {
  const { binding, key } = api(env);
  return binding.fetch(`https://api.internal/surl${path}`, {
    method: init.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Plu-Service': key,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** Read one document. Returns null when it does not exist. */
export async function fsGet(env, path) {
  const res = await call(env, `/doc/${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('SURL store read failed: ' + res.status);
  const body = await res.json();
  return body.exists ? (body.data || {}) : null;
}

/** Create a document only when it does not exist yet. */
export async function fsCreate(env, path, data) {
  const res = await call(env, `/doc/${path}/create`, { method: 'POST', body: { data } });
  if (res.ok) return { ok: true };
  if (res.status === 409) return { ok: false, exists: true };
  throw new Error('SURL store create failed: ' + res.status);
}

/** Create a document with a server-generated id inside a collection. */
export async function fsAdd(env, collection, data) {
  const res = await call(env, `/add/${collection}`, { method: 'POST', body: { data } });
  if (!res.ok) throw new Error('SURL store add failed: ' + res.status);
  const body = await res.json();
  return body.id;
}

/** Update only the listed fields of a document. */
export async function fsPatch(env, path, data, mask) {
  const res = await call(env, `/doc/${path}`, { method: 'PATCH', body: { data, mask } });
  if (!res.ok) throw new Error('SURL store update failed: ' + res.status);
}

/** Rows of a collection owned by one user. */
export async function fsListByUid(env, collection, uid) {
  const res = await call(env, `/list/${collection}?uid=${encodeURIComponent(uid)}`);
  if (!res.ok) throw new Error('SURL store list failed: ' + res.status);
  const body = await res.json();
  return Array.isArray(body.rows) ? body.rows : [];
}

/** Rows of a collection that are not deleted, for the daily cleanup. */
export async function fsListActive(env, collection) {
  const res = await call(env, `/active/${collection}`);
  if (!res.ok) throw new Error('SURL store list failed: ' + res.status);
  const body = await res.json();
  return Array.isArray(body.rows) ? body.rows : [];
}
