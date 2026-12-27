import { json, fail, html } from './responses.js';
import { verifyIdToken } from './token.js';
import { checkRateLimit } from './ratelimit.js';
import { fsGet, fsCreate, fsAdd, fsPatch, fsListByUid, fsListActive } from './api.js';
import { askStelena } from './stelena.js';

const LINKS = 'surl_links';
const REPORTS = 'surl_reports';
const SHORT_ORIGIN = 'https://plul.ink';

const CODE_RE = /^[a-z0-9_-]{3,6}$/;
const RESERVED = new Set(['api', 'admin', 'settings', 's', 'p', 'about']);
const RANDOM_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const RANDOM_TRIES = 12;

const CREATE_MAX = 60;
const CREATE_WINDOW_SECS = 3600;
const REPORT_MAX = 20;
const REPORT_WINDOW_SECS = 3600;

const EXPIRY_MS = {
  '1d':  1 * 24 * 60 * 60 * 1000,
  '7d':  7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

const MAX_URL_LEN = 2048;

/* ---------- helpers ---------- */

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const length = 3 + (bytes[0] % 4);
  let code = '';
  for (let i = 0; i < length; i += 1) code += RANDOM_ALPHABET[bytes[i + 1] % RANDOM_ALPHABET.length];
  return code;
}

function normalizeTarget(raw) {
  let text = String(raw || '').trim();
  if (!text) return { error: 'Enter a link to shorten.' };
  if (text.length > MAX_URL_LEN) return { error: 'That link is too long (2048 characters max).' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let parsed;
  try {
    parsed = new URL(text);
  } catch (_) {
    return { error: 'That link is not a valid address.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: 'Only http and https links can be shortened.' };
  }
  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return { error: 'That link needs a full domain name.' };
  }
  return { url: parsed.toString() };
}

function expiryFrom(raw, now) {
  const key = String(raw ?? 'never').trim().toLowerCase();
  if (key === '' || key === 'never' || key === 'none') return { expiresAt: null };
  if (EXPIRY_MS[key]) return { expiresAt: now + EXPIRY_MS[key] };
  return { error: 'Expiry must be 1d, 7d, 30d or never.' };
}

function publicLink(code, doc) {
  return {
    code,
    shortUrl: `${SHORT_ORIGIN}/${code}`,
    target: doc.target,
    createdAt: doc.createdAt,
    expiresAt: doc.expiresAt ?? null,
    warning: doc.warning === true,
  };
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function page(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${esc(title)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    background: #080f14; color: #e6edf3; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  .card { width: 100%; max-width: 560px; padding: 26px; border-radius: 22px;
    background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12); }
  .brand { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; font-size: 12.5px;
    letter-spacing: .08em; text-transform: uppercase; color: #9fb3c8; }
  h1 { margin: 0 0 8px; font-size: 21px; letter-spacing: -.02em; }
  p { margin: 0 0 14px; color: #b9c7d4; }
  .target { display: block; padding: 12px 14px; margin-bottom: 18px; border-radius: 12px;
    background: rgba(0,0,0,.35); border: 1px solid rgba(255,255,255,.1); color: #e6edf3;
    font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; word-break: break-all; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .btn { display: inline-flex; align-items: center; justify-content: center; height: 42px; padding: 0 18px;
    border-radius: 999px; border: 0; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
  .btn--go { background: #cfe3f5; color: #08131c; }
  .btn--go:hover { background: #e6f1fb; }
  .btn--ghost { background: transparent; color: #b9c7d4; border: 1px solid rgba(255,255,255,.2); }
  .btn--ghost:hover { color: #fff; }
  .btn:disabled { opacity: .55; cursor: default; }
</style>
</head>
<body><main class="card">
<div class="brand">plul.ink · Plutonium short links</div>
${body}
</main></body>
</html>`;
}

/* ---------- API: /api/links ---------- */

export async function handleApi(request, env, path) {
  const user = await verifyIdToken(request, env);
  if (!user) return fail('Sign in to make and manage short links.', 401, { code: 'UNAUTHORIZED' });

  if (path === '/api/links' && request.method === 'GET') return listLinks(env, user);
  if (path === '/api/links' && request.method === 'POST') return createLink(request, env, user);

  const match = /^\/api\/links\/([^/]+)$/.exec(path);
  if (match && request.method === 'DELETE') {
    return deleteLink(env, user, decodeURIComponent(match[1]).toLowerCase());
  }
  return fail('Not found', 404);
}

async function createLink(request, env, user) {
  const rl = await checkRateLimit(env, {
    scope: 'surl-create',
    uid: user.uid,
    max: CREATE_MAX,
    windowSecs: CREATE_WINDOW_SECS,
  });
  if (rl.limited) {
    const retryAfter = rl.reset ? Math.max(0, rl.reset - Math.floor(Date.now() / 1000)) : CREATE_WINDOW_SECS;
    return json(
      { error: `You can make ${CREATE_MAX} short links per hour. Try again in ${Math.ceil(retryAfter / 60)} minutes.`, code: 'RATE_LIMITED', retry_after: retryAfter },
      429,
      { 'Retry-After': String(retryAfter) },
    );
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('Send a JSON body with a url.', 400, { code: 'INVALID_BODY' });

  const target = normalizeTarget(body.url);
  if (target.error) return fail(target.error, 400, { code: 'INVALID_URL' });

  const now = Date.now();
  const expiry = expiryFrom(body.expiresIn, now);
  if (expiry.error) return fail(expiry.error, 400, { code: 'INVALID_EXPIRY' });

  const customRaw = typeof body.code === 'string' ? body.code.trim().toLowerCase() : '';
  let custom = '';
  if (customRaw) {
    if (!CODE_RE.test(customRaw)) {
      return fail('A custom code must be 3 to 6 characters: letters, digits, dash or underscore.', 400, { code: 'INVALID_CODE' });
    }
    if (RESERVED.has(customRaw)) {
      return fail('That code is reserved. Choose another one.', 400, { code: 'RESERVED_CODE' });
    }
    custom = customRaw;
  }

  /* Ask Stelena about the warning page on every new link. A null answer
     (no binding, upstream error, no clear word) leaves the user's choice in
     charge. The user's YES always keeps a warning page; Stelena's YES adds
     one even when the user said NO. */
  const userWantsWarning = body.warning === true;
  const stelenaAnswer = await askStelena(env, request, target.url);
  const warning = userWantsWarning || stelenaAnswer === true;

  const data = {
    target: target.url,
    uid: user.uid,
    createdAt: now,
    expiresAt: expiry.expiresAt,
    warning,
    warningByUser: userWantsWarning,
    warningByStelena: stelenaAnswer === true,
    deleted: false,
  };

  /* The code document stays after delete or expiry, so a code is never reused. */
  const tries = custom ? 1 : RANDOM_TRIES;
  for (let i = 0; i < tries; i += 1) {
    const code = custom || randomCode();
    const created = await fsCreate(env, `${LINKS}/${code}`, data);
    if (created.ok) {
      return json({ link: publicLink(code, data) }, 201);
    }
    if (custom) {
      return fail('That code is already taken. Choose another one.', 409, { code: 'CODE_TAKEN' });
    }
  }
  return fail('Could not make a free code right now. Try again.', 503, { code: 'CODE_SPACE_FULL' });
}

async function listLinks(env, user) {
  const rows = await fsListByUid(env, LINKS, user.uid);
  const now = Date.now();
  const links = rows
    .filter((row) => row.deleted !== true && typeof row.target === 'string')
    .filter((row) => typeof row.expiresAt !== 'number' || row.expiresAt > now)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map((row) => publicLink(row.id, row));
  return json({ links });
}

async function deleteLink(env, user, code) {
  if (!CODE_RE.test(code)) return fail('Link not found.', 404, { code: 'NOT_FOUND' });
  const doc = await fsGet(env, `${LINKS}/${code}`);
  if (!doc || doc.deleted === true || doc.uid !== user.uid) {
    return fail('Link not found.', 404, { code: 'NOT_FOUND' });
  }
  const now = Date.now();
  await fsPatch(env, `${LINKS}/${code}`, { deleted: true, target: null, deletedAt: now }, ['deleted', 'target', 'deletedAt']);
  return json({ ok: true });
}

/* ---------- API: /api/report ---------- */

export async function handleReport(request, env) {
  if (request.method !== 'POST') return fail('Method not allowed', 405);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rl = await checkRateLimit(env, {
    scope: 'surl-report',
    uid: ip,
    max: REPORT_MAX,
    windowSecs: REPORT_WINDOW_SECS,
  });
  if (rl.limited) return fail('Too many reports. Try again later.', 429, { code: 'RATE_LIMITED' });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('Invalid JSON', 400);

  const kind = body.kind === 'link' || body.kind === 'paste' ? body.kind : '';
  if (!kind) return fail('kind must be link or paste.', 400, { code: 'INVALID_KIND' });

  const id = String(body.id || '').trim().toLowerCase();
  if (!id || id.length > 64 || !/^[a-z0-9_-]+$/.test(id)) {
    return fail('id is required.', 400, { code: 'INVALID_ID' });
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
  await fsAdd(env, REPORTS, {
    kind,
    id,
    reason,
    createdAt: Date.now(),
    resolved: false,
  });
  return json({ ok: true }, 201);
}

/* ---------- Public pages: plul.ink/<code> ---------- */

export async function handleRedirect(request, env, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);

  const raw = decodeURIComponent(path.replace(/^\/+/, '')).toLowerCase();
  if (!raw) return homePage();
  if (!CODE_RE.test(raw) || RESERVED.has(raw)) return notFoundPage();

  const doc = await fsGet(env, `${LINKS}/${raw}`);
  if (!doc || doc.deleted === true || typeof doc.target !== 'string') return notFoundPage();

  const now = Date.now();
  if (typeof doc.expiresAt === 'number' && doc.expiresAt <= now) return expiredPage();

  if (doc.warning === true) return warningPage(env, raw, doc.target);

  return new Response(null, {
    status: 302,
    headers: { Location: doc.target, 'Cache-Control': 'no-store' },
  });
}

function homePage() {
  return html(page('plul.ink', `
    <h1>plul.ink</h1>
    <p>Short links made in Plutonium. Make and manage your own links on the <strong>Links</strong> page in the app.</p>
    <div class="row">
      <a class="btn btn--go" href="https://plutoniumnet.work">Open Plutonium</a>
    </div>
  `));
}

function notFoundPage() {
  return html(page('Link not found', `
    <h1>Link not found</h1>
    <p>This short link does not exist, or the owner deleted it.</p>
    <div class="row">
      <a class="btn btn--go" href="${SHORT_ORIGIN}">plul.ink home</a>
    </div>
  `), 404);
}

function expiredPage() {
  return html(page('Link expired', `
    <h1>Link expired</h1>
    <p>This short link has reached its expiry date and no longer redirects.</p>
    <div class="row">
      <a class="btn btn--go" href="${SHORT_ORIGIN}">plul.ink home</a>
    </div>
  `), 410);
}

function warningPage(env, code, target) {
  const reportApi = `${SHORT_ORIGIN}/api/report`;
  return html(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Link warning</title>
<style>
  * { box-sizing: border-box; }
  html { background: #000; }
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 32px 20px;
    background: #000;
    color: #fff;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
    text-align: center;
  }
  main { width: 100%; max-width: 560px; }
  h1 {
    margin: 0 0 14px;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.28em;
    text-transform: uppercase;
  }
  p { margin: 0 0 16px; font-size: 15px; line-height: 1.5; color: #cfcfcf; }
  code {
    display: block;
    margin: 0 0 24px;
    padding: 14px 16px;
    border: 1px solid #fff;
    border-radius: 2px;
    background: #000;
    color: #fff;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    line-height: 1.5;
    word-break: break-all;
  }
  .continue {
    display: inline-block;
    padding: 13px 28px;
    margin-bottom: 18px;
    border: 1px solid #fff;
    border-radius: 2px;
    background: transparent;
    color: #fff;
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    text-decoration: none;
    transition: background 0.15s ease, color 0.15s ease;
  }
  .continue:hover,
  .continue:focus-visible { background: #fff; color: #000; }
  .report {
    display: block;
    margin: 0 auto;
    padding: 0;
    border: 0;
    background: none;
    color: #8a8a8a;
    font: inherit;
    font-size: 12px;
    letter-spacing: 0.08em;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .report:hover,
  .report:focus-visible { color: #fff; }
  .report:disabled { cursor: default; text-decoration: none; }
</style>
</head>
<body>
<main>
  <h1>Link warning</h1>
  <p>This plul.ink link goes to:</p>
  <code>${esc(target)}</code>
  <a class="continue" href="${esc(target)}" rel="noopener noreferrer nofollow">Continue</a>
  <button class="report" type="button" id="report">Report this link</button>
</main>
<script>
  (function () {
    var btn = document.getElementById('report');
    if (!btn) return;
    btn.addEventListener('click', function () {
      btn.disabled = true;
      fetch(${JSON.stringify(reportApi)}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'link', id: ${JSON.stringify(code)}, reason: 'Reported from the warning page' })
      }).then(function (res) {
        btn.textContent = res.ok ? 'Reported. Thank you.' : 'Could not send the report.';
      }).catch(function () {
        btn.textContent = 'Could not send the report.';
      });
    });
  })();
</script>
</body>
</html>`);
}

/* ---------- Daily cleanup (cron trigger) ---------- */

export async function cleanupExpired(env) {
  const now = Date.now();
  const rows = await fsListActive(env, LINKS);
  let count = 0;
  for (const row of rows) {
    if (typeof row.expiresAt !== 'number' || row.expiresAt > now) continue;
    await fsPatch(env, `${LINKS}/${row.id}`, { deleted: true, target: null, deletedAt: now }, ['deleted', 'target', 'deletedAt']);
    count += 1;
  }
  return count;
}
