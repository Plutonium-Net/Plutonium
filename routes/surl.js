import { json, fail } from '../lib/responses.js';
import { fsGet, fsCreate, fsAdd, fsPatch, fsQuery } from '../lib/firebase-admin.js';

/*
 * Store route for the SURL Worker (plul.ink). The SURL Worker holds no Firebase
 * credentials of its own: it reaches this route over the Workers service
 * binding and sends the shared SURL_KEY in the X-Plu-Service header. Access is
 * limited to the two short link collections.
 */
const COLLECTIONS = new Set(['surl_links', 'surl_reports']);
const ID_RE = /^[a-z0-9_-]{1,64}$/i;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export async function handle(request, env, url, path) {
  const key = String(env.SURL_KEY || '').trim();
  if (!key) return fail('SURL_KEY is not configured on the API server', 503);
  if (!safeEqual(request.headers.get('X-Plu-Service') || '', key)) return fail('Forbidden', 403);

  const parts = path.split('/').filter(Boolean);

  try {
    if (parts[0] === 'doc' && parts[1] && parts[2]) {
      const collection = parts[1];
      const id = parts[2];
      if (!COLLECTIONS.has(collection) || !ID_RE.test(id)) return fail('Not found', 404);
      const docPath = `${collection}/${id}`;

      if (parts[3] === 'create' && request.method === 'POST') {
        const data = await readData(request);
        if (!data) return fail('data object required', 400);
        const created = await fsCreate(env, docPath, data);
        return json(created, created.ok ? 201 : 409);
      }

      if (parts.length === 3 && request.method === 'GET') {
        const doc = await fsGet(env, docPath);
        return json({ exists: doc !== null, data: doc });
      }

      if (parts.length === 3 && request.method === 'PATCH') {
        const body = await request.json().catch(() => null);
        const data = body && typeof body.data === 'object' && body.data && !Array.isArray(body.data) ? body.data : null;
        if (!data) return fail('data object required', 400);
        const mask = Array.isArray(body.mask) ? body.mask.filter((field) => typeof field === 'string') : undefined;
        await fsPatch(env, docPath, data, mask);
        return json({ ok: true });
      }

      return fail('Not found', 404);
    }

    if (parts[0] === 'list' && parts[1] && request.method === 'GET') {
      const collection = parts[1];
      if (!COLLECTIONS.has(collection)) return fail('Not found', 404);
      const uid = String(url.searchParams.get('uid') || '');
      if (!UID_RE.test(uid)) return fail('uid is required', 400);
      const rows = await fsQuery(env, '', {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'uid' },
            op: 'EQUAL',
            value: { stringValue: uid },
          },
        },
        limit: 500,
      });
      return json({ rows });
    }

    if (parts[0] === 'active' && parts[1] && request.method === 'GET') {
      const collection = parts[1];
      if (!COLLECTIONS.has(collection)) return fail('Not found', 404);
      const rows = await fsQuery(env, '', {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'deleted' },
            op: 'EQUAL',
            value: { booleanValue: false },
          },
        },
        limit: 1000,
      });
      return json({ rows });
    }

    if (parts[0] === 'add' && parts[1] && request.method === 'POST') {
      const collection = parts[1];
      if (!COLLECTIONS.has(collection)) return fail('Not found', 404);
      const data = await readData(request);
      if (!data) return fail('data object required', 400);
      const id = await fsAdd(env, collection, data);
      return json({ id }, 201);
    }

    return fail('Not found', 404);
  } catch (err) {
    console.error('[surl-store]', err);
    return fail('Store error', 500);
  }
}

async function readData(request) {
  const body = await request.json().catch(() => null);
  if (body && typeof body.data === 'object' && body.data && !Array.isArray(body.data)) return body.data;
  return null;
}

/** Constant time compare, so the key cannot be guessed by timing. */
function safeEqual(left, right) {
  const a = new TextEncoder().encode(String(left));
  const b = new TextEncoder().encode(String(right));
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}
