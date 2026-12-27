import { html, fail } from './responses.js';

/*
 * Public paste view on plul.ink: GET /p/<id> renders the paste as a plain
 * black and white page, and GET /p/<id>/raw returns the plain text. Both read
 * the paste from the API Worker's /paste routes over the API service binding.
 * The store short codes spell "p" as reserved, so /p/<id> never clashes with
 * a short link.
 */
const ID_RE = /^[a-z0-9_-]{3,6}$/;
const RESERVED = new Set(['api', 'admin', 'settings', 's', 'p', 'about', 'paste', 'report', 'mine', 'raw', 'new']);
const TIMEOUT_MS = 10000;

const LANGUAGE_LABELS = {
  text: 'Plain text',
  json: 'JSON',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  html: 'HTML',
  css: 'CSS',
  markdown: 'Markdown',
  python: 'Python',
  bash: 'Shell',
};

function esc(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function apiFetch(env, path) {
  if (!env.API || typeof env.API.fetch !== 'function') return null;
  return env.API.fetch(`https://api.internal${path}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

function shell(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; }
  html { background: #000; }
  body {
    margin: 0;
    min-height: 100vh;
    padding: 40px 20px;
    background: #000;
    color: #fff;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
    display: flex;
    justify-content: center;
  }
  main { width: 100%; max-width: 820px; text-align: center; }
  .brand {
    margin: 0 0 18px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.28em;
    text-transform: uppercase;
    color: #8a8a8a;
  }
  h1 {
    margin: 0 0 8px;
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.01em;
    word-break: break-word;
  }
  .meta {
    margin: 0 0 22px;
    font-size: 12px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #8a8a8a;
  }
  .content {
    margin: 0 0 24px;
    padding: 18px;
    border: 1px solid #fff;
    border-radius: 2px;
    background: #000;
    color: #fff;
    text-align: left;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    tab-size: 2;
  }
  p.note { margin: 0 0 18px; font-size: 15px; line-height: 1.5; color: #cfcfcf; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }
  .btn {
    display: inline-block;
    padding: 12px 24px;
    border: 1px solid #fff;
    border-radius: 2px;
    background: transparent;
    color: #fff;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    text-decoration: none;
    transition: background 0.15s ease, color 0.15s ease;
  }
  .btn:hover, .btn:focus-visible { background: #fff; color: #000; }
</style>
</head>
<body>
<main>
  <p class="brand">plul.ink · Plutonium paste</p>
  ${body}
</main>
</body>
</html>`;
}

function notFound() {
  return html(shell('Paste not found', `
    <h1>Paste not found</h1>
    <p class="note">This paste does not exist, was deleted, or is private. Private pastes open only in Plutonium.</p>
    <div class="row">
      <a class="btn" href="https://plul.ink">plul.ink</a>
      <a class="btn" href="https://plutoniumnet.work">Open Plutonium</a>
    </div>
  `), 404);
}

function expired() {
  return html(shell('Paste expired', `
    <h1>Paste expired</h1>
    <p class="note">This paste reached its expiry date and its content is gone.</p>
    <div class="row">
      <a class="btn" href="https://plul.ink">plul.ink</a>
    </div>
  `), 410);
}

function pastePage(id, data) {
  const title = data.title || `Paste ${id}`;
  const language = LANGUAGE_LABELS[data.language] || data.language || 'Plain text';
  const meta = [
    id,
    language,
    data.paste?.visibility === 'private' ? 'Private' : 'Unlisted',
    `v${data.version}`,
  ].join(' · ');
  const appUrl = `https://plutoniumnet.work/paste/${id}`;
  return html(shell(title, `
    <h1>${esc(title)}</h1>
    <p class="meta">${esc(meta)}</p>
    <pre class="content">${esc(data.content || '')}</pre>
    <div class="row">
      <a class="btn" href="/p/${id}/raw">Raw text</a>
      <a class="btn" href="${appUrl}">Open in Plutonium</a>
    </div>
  `));
}

export async function handlePaste(request, env, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);

  const parts = path.split('/').filter(Boolean);
  const id = (parts[0] || '').toLowerCase();
  const isRaw = parts[1] === 'raw';

  if (!ID_RE.test(id) || RESERVED.has(id)) return isRaw ? fail('Paste not found.', 404) : notFound();

  let res;
  try {
    res = await apiFetch(env, isRaw ? `/paste/${id}/raw` : `/paste/${id}`);
  } catch (err) {
    console.error('[surl] paste fetch failed:', err);
    return isRaw ? fail('Paste service is unavailable.', 502) : html(shell('Paste', `
      <h1>Paste unavailable</h1>
      <p class="note">The paste service did not answer. Try again in a moment.</p>
    `), 502);
  }
  if (!res) {
    return isRaw ? fail('Paste service is not configured.', 503) : html(shell('Paste', `
      <h1>Paste unavailable</h1>
      <p class="note">The paste service is not set up on this Worker yet.</p>
    `), 503);
  }

  if (isRaw) {
    if (res.status === 404) return fail('Paste not found.', 404);
    if (res.status === 410) return fail('Paste expired.', 410);
    if (!res.ok) return fail('Paste service is unavailable.', res.status);
    const body = await res.text();
    return new Response(body, {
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

  if (res.status === 404) return notFound();
  if (res.status === 410) return expired();
  if (!res.ok) return html(shell('Paste', `
    <h1>Paste unavailable</h1>
    <p class="note">The paste service did not answer. Try again in a moment.</p>
  `), 502);

  const data = await res.json().catch(() => null);
  if (!data || typeof data !== 'object') {
    return html(shell('Paste', `
      <h1>Paste unavailable</h1>
      <p class="note">The paste service sent an answer this page cannot read.</p>
    `), 502);
  }
  return pastePage(id, data);
}
