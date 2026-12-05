import { userFromRequest } from './auth.js';
import { LimitError, sameToken } from './sessions.js';

// HTTP surface: create a session, hand in the verifier, claim with the
// password-derived key. Everything after that happens on the socket.

const MAX_BODY_BYTES = 8 * 1024;
const ID_RE = /^\/(?<base>sessions)\/(?<id>[A-HJ-NP-Z2-9]{6})(?<rest>\/verifier|\/claim)?$/;

export function createHandler({ store, room, config }) {
  return async function handler(req, res) {
    const started = Date.now();
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    const origin = req.headers.origin;
    const allowed = originAllowed(origin, config.origins);

    const send = (status, body, extra = {}) => {
      const headers = { 'Cache-Control': 'no-store', ...corsHeaders(origin, allowed), ...extra };
      const payload = body === null ? '' : JSON.stringify(body);
      if (body !== null) headers['Content-Type'] = 'application/json';
      res.writeHead(status, headers);
      res.end(payload);
      config.log?.('http', { method: req.method, path, status, ms: Date.now() - started });
    };

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(origin, allowed));
      res.end();
      return;
    }

    if (origin && !allowed) {
      send(403, { error: 'Origin not allowed' });
      return;
    }

    try {
      if (path === '/healthz' && req.method === 'GET') {
        send(200, { status: 'ok', service: 'plutonium-drop', uptime: Math.round(process.uptime()) });
        return;
      }

      if (path === '/' && req.method === 'GET') {
        res.writeHead(200, {
          'Cache-Control': 'no-store',
          'Content-Type': 'text/html; charset=utf-8',
          ...corsHeaders(origin, allowed),
        });
        res.end(healthPage(room.status(), config.version));
        config.log?.('http', { method: 'GET', path, status: 200, ms: Date.now() - started });
        return;
      }

      if (path === '/status' && req.method === 'GET') {
        send(200, { ...room.status(), version: config.version });
        return;
      }

      if (path === '/sessions' && req.method === 'POST') {
        await createSession(req, res, send, { store, config });
        return;
      }

      const match = ID_RE.exec(path);
      if (match) {
        const id = match.groups.id;
        if (match.groups.rest === '/verifier' && req.method === 'PUT') {
          await setVerifier(req, res, send, { store, id });
          return;
        }
        if (match.groups.rest === '/claim' && req.method === 'POST') {
          await claim(req, res, send, { store, room, id, config });
          return;
        }
      }

      send(404, { error: 'Not found' });
    } catch (error) {
      if (error?.code === 'limit') {
        send(429, { error: error.message, retry_after: 60 }, { 'Retry-After': '60' });
        return;
      }
      if (error?.message === 'bad-json' || error?.message === 'too-large') {
        send(400, { error: 'Bad request' });
        return;
      }
      config.log?.('error', { path, message: error?.message });
      send(500, { error: 'Internal error' });
    }
  };
}

async function createSession(req, res, send, { store, config }) {
  if (config.draining) {
    send(503, { error: 'This server is restarting. Try another one.' }, { 'Retry-After': '30' });
    return;
  }

  const user = await userFromRequest(req, config.env);
  if (!user) {
    send(401, { error: 'Sign in to upload' });
    return;
  }

  const body = await readJson(req);
  let session;
  try {
    session = store.create({ uid: user.uid, ip: clientIp(req, config), meta: body?.meta });
  } catch (error) {
    if (error?.code === 'limit') throw error;
    send(400, { error: 'Bad file metadata' });
    return;
  }

  send(201, { id: session.id, token: session.uploadToken, expiresIn: 3600 });
}

async function setVerifier(req, res, send, { store, id }) {
  const session = store.get(id);
  const token = bearer(req);
  if (!session || !sameToken(token, session.uploadToken)) {
    send(404, { error: 'Not found' });
    return;
  }

  const body = await readJson(req);
  const key = decodeKey(body?.key);
  if (!key) {
    send(400, { error: 'Bad key' });
    return;
  }

  const ok = await store.setVerifier(id, key);
  if (!ok) {
    send(409, { error: 'This transfer is already live' });
    return;
  }
  send(204, null);
}

async function claim(req, res, send, { store, room, id, config }) {
  if (config.draining) {
    send(503, { error: 'This server is restarting. Try another one.' }, { 'Retry-After': '30' });
    return;
  }

  const body = await readJson(req);
  const key = decodeKey(body?.key);
  if (!key) {
    send(400, { error: 'Bad key' });
    return;
  }

  const session = await store.verify(id, key);
  if (!session) {
    // Unknown id, wrong password, dead session: one answer, one status.
    send(404, { error: "No such transfer, or the password didn't work." });
    return;
  }

  // The uploader is told somebody is at the door; the downloader gets a socket
  // token and the metadata, which is only revealed after a valid password.
  room.notifyClaim(session);
  send(200, { token: session.downloadToken, meta: session.meta });
}

// ---- helpers ----------------------------------------------------------

export function originAllowed(origin, origins) {
  if (!origin) return true; // non-browser clients (tests, curl) send no Origin
  // A single "*" entry allows any origin; the reply echoes the caller's
  // origin, because "*" and credentials cannot be combined.
  if (origins.includes('*')) return true;
  return origins.includes(origin);
}

export function clientIp(req, config) {
  if (config.trustProxy) {
    const header = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (header) return header;
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function bearer(req) {
  const header = String(req.headers.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

export function decodeKey(value) {
  if (typeof value !== 'string' || value.length < 16 || value.length > 128) return null;
  try {
    const bytes = Buffer.from(value, 'base64url');
    return bytes.length >= 16 ? new Uint8Array(bytes) : null;
  } catch {
    return null;
  }
}

// A person at the root of the server gets the same numbers /healthz returns,
// readable. Render's probe should keep using /healthz.
function healthPage(status, version) {
  const rows = [
    ['version', version || 'unknown'],
    ['uptime', formatUptime(process.uptime())],
    ['active', String(status.active ?? 0)],
    ['queue', String(status.queueDepth ?? 0)],
    ['sessions', String(status.sessions ?? 0)],
    ['rate', `${Math.round((status.bytesPerSec ?? 0) / 1024)} KB/s`],
  ];

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>pttransfer · ok</title>
<style>
  :root { color-scheme: dark }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    background: #06060a; color: rgba(255, 255, 255, 0.86);
    font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif;
  }
  main {
    width: min(420px, 90vw); padding: 22px;
    border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 16px;
    background: rgba(255, 255, 255, 0.04);
  }
  h1 {
    margin: 0 0 16px; font-size: 11px; font-weight: 500;
    letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255, 255, 255, 0.34);
  }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 16px; margin: 0 }
  dt {
    font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase;
    color: rgba(255, 255, 255, 0.3); align-self: center;
  }
  dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums }
  .ok { color: #9ef0b4 }
</style>
</head>
<body>
<main>
  <h1>pttransfer · health</h1>
  <dl>
    <dt>status</dt><dd class="ok">ok</dd>
${rows.map(([key, value]) => `    <dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`).join('\n')}
  </dl>
</main>
</body>
</html>`;
}

function formatUptime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${total % 60}s`;
  return `${total}s`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function corsHeaders(origin, allowed) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (origin && allowed) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('too-large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('bad-json'));
      }
    });
    req.on('error', () => reject(new Error('bad-json')));
  });
}

export { LimitError };
