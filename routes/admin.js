import { fail, json, html } from '../lib/responses.js';
import { rtdbPut } from '../lib/firebase-admin.js';

/*
 * Admin reload. Visit /admin/reload?password=<ADMIN_PASSWORD>&uid=<user id>
 * to make every open client signed in with that user ID reload its page.
 *
 * The Worker writes one fresh signal under reload_signal/<uid> in RTDB. Every
 * open client of that user polls its own signal and reloads when the id
 * changes, so one visit reaches all of them.
 */

const UID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

export async function handle(request, env, url, path) {
  if (path !== '/reload') return fail('Not found', 404);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fail('Method not allowed', 405);
  }

  const password = url.searchParams.get('password') || url.searchParams.get('admin_password') || '';
  const uid = (url.searchParams.get('uid') || url.searchParams.get('user_id') || '').trim();

  if (!password && !uid) return html(formPage());

  if (!env.ADMIN_PASSWORD) return fail('ADMIN_PASSWORD not configured', 500);
  if (!password) return fail('password required', 400);
  if (!safeEqual(password, env.ADMIN_PASSWORD)) return fail('That admin password is not correct', 403);
  if (!UID_RE.test(uid)) return fail('A valid user ID is required', 400);

  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const at = Date.now();
  try {
    await rtdbPut(env, `/reload_signal/${encodeURIComponent(uid)}`, { id, at });
  } catch (err) {
    console.error('[admin] reload signal failed:', err);
    return fail('Could not send the reload signal', 502);
  }

  if (request.method === 'HEAD') return json(null, 200, { 'Cache-Control': 'no-store' });
  return json(
    { ok: true, uid, id, at, message: 'Reload signal sent to every open client signed in with that user ID.' },
    200,
    { 'Cache-Control': 'no-store' },
  );
}

/** Constant time compare, so the admin password cannot be guessed by timing. */
function safeEqual(left, right) {
  const a = new TextEncoder().encode(String(left));
  const b = new TextEncoder().encode(String(right));
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}

function formPage() {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Admin reload</title>
<style>
body{font-family:system-ui,sans-serif;background:#111;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#1c1c1c;padding:24px;border-radius:12px;display:grid;gap:12px;width:min(360px,90vw)}
h1{font-size:18px;margin:0}
label{font-size:13px;display:grid;gap:6px}
input{background:#2a2a2a;color:#eee;border:1px solid #444;border-radius:8px;padding:10px;font-size:14px}
button{background:#4f7cff;color:#fff;border:0;border-radius:8px;padding:10px;font-size:14px;cursor:pointer}
p{font-size:12px;color:#aaa;margin:0}
</style></head><body>
<form method="GET" action="/admin/reload">
<h1>Reload a user's clients</h1>
<label>User ID<input name="uid" required autocomplete="off"></label>
<label>Admin password<input name="password" type="password" required autocomplete="off"></label>
<button type="submit">Send reload</button>
<p>Every open client signed in with that user ID reloads its page.</p>
</form>
</body></html>`;
}
