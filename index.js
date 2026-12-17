import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyFirebaseToken } from './lib/firebase.js';

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || 'plutonium-network').trim();
const REGION = (process.env.REGION || '').trim();
const DEV_AUTH = process.env.VC_DEV_AUTH === '1';
const VERSION = '1.0.0';

const MAX_CALL_MS = 4 * 60 * 60 * 1000;
const MAX_PAYLOAD = 256 * 1024;
const MAX_SDP_LENGTH = 200 * 1024;
const AUTH_TIMEOUT_MS = 10_000;
const CLEANUP_INTERVAL_MS = 30_000;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_MESSAGES = 600;
const CALL_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const csv = (value) =>
  String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const STUN_URLS = csv(
  process.env.STUN_URLS || 'stun:stun.cloudflare.com:3478,stun:stun.l.google.com:19302',
);
const TURN_URLS = csv(process.env.TURN_URLS || '');
const TURN_SECRET = process.env.TURN_SECRET || '';
const TURN_USERNAME = process.env.TURN_USERNAME || '';
const TURN_CREDENTIAL = process.env.TURN_CREDENTIAL || '';

/** @type {Map<string, {id: string, hostUid: string, guestUid: string, expiresAt: number, hostSocket: WebSocket, guestSocket: WebSocket | null}>} */
const calls = new Map();
/** @type {WeakMap<WebSocket, {uid: string, authed: boolean, authTimer: NodeJS.Timeout | null, windowStart: number, messages: number}>} */
const socketMeta = new WeakMap();

let authenticatedSockets = 0;

function iceServersFor(uid) {
  const list = [];
  if (STUN_URLS.length) list.push({ urls: STUN_URLS });

  if (TURN_URLS.length) {
    if (TURN_SECRET) {
      const expiry = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
      const username = `${expiry}:${uid}`;
      const credential = crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64');
      list.push({ urls: TURN_URLS, username, credential });
    } else if (TURN_USERNAME && TURN_CREDENTIAL) {
      list.push({
        urls: TURN_URLS,
        username: TURN_USERNAME,
        credential: TURN_CREDENTIAL,
      });
    }
  }

  return list;
}

function wsOpen(ws) {
  return Boolean(ws && ws.readyState === WebSocket.OPEN);
}

function send(ws, payload) {
  if (!wsOpen(ws)) return false;
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function sendError(ws, code, message, callId) {
  send(ws, { type: 'error', code, message, ...(callId ? { callId } : {}) });
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/status')) {
    json(res, 200, {
      ok: true,
      service: 'plutonium-vcapi',
      version: VERSION,
      region: REGION,
      activeCalls: calls.size,
      sockets: authenticatedSockets,
      uptime: Math.floor(process.uptime()),
      time: Date.now(),
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/') {
    json(res, 200, {
      name: 'Plutonium voice call signaling server',
      version: VERSION,
      websocket: '/ws',
      health: '/health',
    });
    return;
  }

  json(res, 404, { ok: false, error: 'Not found' });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });

server.on('upgrade', (req, socket, head) => {
  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    socket.destroy();
    return;
  }
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

function rateAllowed(meta) {
  const now = Date.now();
  if (now - meta.windowStart > RATE_WINDOW_MS) {
    meta.windowStart = now;
    meta.messages = 0;
  }
  meta.messages += 1;
  return meta.messages <= RATE_MAX_MESSAGES;
}

function participantOther(call, uid, ws) {
  if (uid === call.hostUid && call.hostSocket === ws) return call.guestSocket;
  if (uid === call.guestUid && call.guestSocket === ws) return call.hostSocket;
  return null;
}

function deleteCall(callId) {
  calls.delete(callId);
}

function notifyPeerLeft(call, exceptSocket, reason) {
  for (const socket of [call.hostSocket, call.guestSocket]) {
    if (socket && socket !== exceptSocket) {
      send(socket, { type: 'peer-left', callId: call.id, reason });
    }
  }
}

function handleOpen(ws, meta, msg) {
  const callId = typeof msg.callId === 'string' ? msg.callId : '';
  const peerUid = typeof msg.peerUid === 'string' ? msg.peerUid : '';
  const expiresAt = Number(msg.expiresAt);

  if (!CALL_ID_RE.test(callId)) {
    sendError(ws, 'bad_call_id', 'That call id is not valid.');
    return;
  }
  if (!UID_RE.test(peerUid) || peerUid === meta.uid) {
    sendError(ws, 'bad_peer', 'Choose a friend to call.', callId);
    return;
  }
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    sendError(ws, 'bad_expiry', 'That call expiry is not valid.', callId);
    return;
  }
  if (calls.has(callId)) {
    sendError(ws, 'call_exists', 'That call id is already in use.', callId);
    return;
  }

  let hostedByUid = 0;
  for (const call of calls.values()) {
    if (call.hostUid === meta.uid && call.hostSocket === ws) hostedByUid += 1;
  }
  if (hostedByUid >= 2) {
    sendError(ws, 'busy', 'You already have calls open. End one first.', callId);
    return;
  }

  const now = Date.now();
  calls.set(callId, {
    id: callId,
    hostUid: meta.uid,
    guestUid: peerUid,
    expiresAt: Math.min(expiresAt, now + MAX_CALL_MS),
    hostSocket: ws,
    guestSocket: null,
  });
  send(ws, { type: 'call-opened', callId });
}

function handleJoin(ws, meta, msg) {
  const callId = typeof msg.callId === 'string' ? msg.callId : '';
  const call = calls.get(callId);
  if (!call) {
    sendError(ws, 'call_not_found', 'This call is no longer available.', callId);
    return;
  }
  if (call.expiresAt <= Date.now()) {
    deleteCall(callId);
    sendError(ws, 'call_expired', 'This call has expired.', callId);
    return;
  }
  if (meta.uid !== call.guestUid) {
    sendError(ws, 'not_invited', 'You were not invited to this call.', callId);
    return;
  }
  if (!wsOpen(call.hostSocket)) {
    sendError(ws, 'host_offline', 'The caller is offline.', callId);
    return;
  }

  const previous = call.guestSocket;
  call.guestSocket = ws;
  if (previous && previous !== ws && wsOpen(previous)) {
    send(previous, { type: 'peer-left', callId, reason: 'replaced' });
  }

  send(ws, { type: 'call-joined', callId, hostUid: call.hostUid });
  send(call.hostSocket, { type: 'peer-joined', callId });
  send(ws, { type: 'peer-joined', callId });
}

function handleRelay(ws, meta, msg, type) {
  const callId = typeof msg.callId === 'string' ? msg.callId : '';
  const call = calls.get(callId);
  if (!call) {
    sendError(ws, 'call_not_found', 'This call is no longer available.', callId);
    return;
  }
  if (call.expiresAt <= Date.now()) {
    notifyPeerLeft(call, null, 'expired');
    deleteCall(callId);
    sendError(ws, 'call_expired', 'This call has expired.', callId);
    return;
  }

  const other = participantOther(call, meta.uid, ws);
  if (!other) {
    sendError(ws, 'not_in_call', 'You are not in this call.', callId);
    return;
  }
  if (!wsOpen(other)) {
    sendError(ws, 'peer_offline', 'The other person is offline.', callId);
    return;
  }

  if (type === 'offer' || type === 'answer') {
    if (typeof msg.sdp !== 'string' || !msg.sdp || msg.sdp.length > MAX_SDP_LENGTH) {
      sendError(ws, 'bad_sdp', 'Could not relay that call description.', callId);
      return;
    }
    send(other, { type, callId, sdp: msg.sdp });
    return;
  }

  if (type === 'ice') {
    const candidate = msg.candidate;
    if (!candidate || typeof candidate !== 'object' || typeof candidate.candidate !== 'string') {
      return;
    }
    const clean = { candidate: candidate.candidate.slice(0, 2048) };
    if (typeof candidate.sdpMid === 'string') clean.sdpMid = candidate.sdpMid;
    if (typeof candidate.sdpMLineIndex === 'number' && Number.isFinite(candidate.sdpMLineIndex)) {
      clean.sdpMLineIndex = candidate.sdpMLineIndex;
    }
    if (typeof candidate.usernameFragment === 'string') {
      clean.usernameFragment = candidate.usernameFragment;
    }
    send(other, { type: 'ice', callId, candidate: clean });
  }
}

function handleDecline(ws, meta, msg) {
  const callId = typeof msg.callId === 'string' ? msg.callId : '';
  const call = calls.get(callId);
  if (!call) {
    sendError(ws, 'call_not_found', 'This call is no longer available.', callId);
    return;
  }
  if (meta.uid !== call.guestUid || call.guestSocket !== ws) {
    sendError(ws, 'not_in_call', 'You cannot decline this call.', callId);
    return;
  }
  if (wsOpen(call.hostSocket)) {
    send(call.hostSocket, { type: 'peer-left', callId, reason: 'declined' });
  }
  deleteCall(callId);
  send(ws, { type: 'call-ended', callId });
}

function handleHangup(ws, meta, msg) {
  const callId = typeof msg.callId === 'string' ? msg.callId : '';
  const call = calls.get(callId);
  if (!call) {
    send(ws, { type: 'call-ended', callId });
    return;
  }
  if (meta.uid !== call.hostUid && meta.uid !== call.guestUid) {
    sendError(ws, 'not_in_call', 'You are not in this call.', callId);
    return;
  }
  notifyPeerLeft(call, ws, 'ended');
  deleteCall(callId);
  send(ws, { type: 'call-ended', callId });
}

function handleMessage(ws, meta, msg) {
  switch (msg.type) {
    case 'open':
      handleOpen(ws, meta, msg);
      break;
    case 'join':
      handleJoin(ws, meta, msg);
      break;
    case 'offer':
    case 'answer':
    case 'ice':
      handleRelay(ws, meta, msg, msg.type);
      break;
    case 'decline':
      handleDecline(ws, meta, msg);
      break;
    case 'hangup':
      handleHangup(ws, meta, msg);
      break;
    case 'ping':
      send(ws, { type: 'pong', time: Date.now() });
      break;
    default:
      sendError(ws, 'unknown_type', 'Unknown signaling message.');
  }
}

wss.on('connection', (ws) => {
  const meta = {
    uid: '',
    authed: false,
    authTimer: null,
    windowStart: Date.now(),
    messages: 0,
  };
  socketMeta.set(ws, meta);
  ws.isAlive = true;

  meta.authTimer = setTimeout(() => {
    if (!meta.authed) {
      sendError(ws, 'auth_timeout', 'Sign in first.');
      ws.close(4001, 'auth timeout');
    }
  }, AUTH_TIMEOUT_MS);
  meta.authTimer.unref?.();

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', async (raw, isBinary) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (isBinary) {
      sendError(ws, 'bad_message', 'Signaling messages must be JSON.');
      return;
    }
    if (!rateAllowed(meta)) {
      sendError(ws, 'rate_limited', 'Too many signaling messages.');
      ws.close(1008, 'rate limited');
      return;
    }

    let msg;
    try {
      msg = JSON.parse(raw.toString('utf8'));
    } catch {
      sendError(ws, 'bad_json', 'Could not read that signaling message.');
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') {
      sendError(ws, 'bad_message', 'That signaling message is not valid.');
      return;
    }

    if (!meta.authed) {
      if (msg.type !== 'auth' || typeof msg.token !== 'string') {
        sendError(ws, 'auth_required', 'Sign in first.');
        ws.close(1008, 'auth required');
        return;
      }
      let verified = null;
      try {
        verified = await verifyFirebaseToken(msg.token, FIREBASE_PROJECT_ID, DEV_AUTH);
      } catch (error) {
        console.warn('[vcapi] token check failed:', error?.message || error);
      }
      if (ws.readyState !== WebSocket.OPEN) return;
      if (!verified?.uid) {
        sendError(ws, 'auth_failed', 'Sign in again to use calls.');
        ws.close(1008, 'auth failed');
        return;
      }
      meta.uid = verified.uid;
      meta.authed = true;
      authenticatedSockets += 1;
      if (meta.authTimer) clearTimeout(meta.authTimer);
      meta.authTimer = null;
      send(ws, {
        type: 'ready',
        uid: meta.uid,
        serverTime: Date.now(),
        region: REGION,
        iceServers: iceServersFor(meta.uid),
      });
      return;
    }

    handleMessage(ws, meta, msg);
  });

  ws.on('close', () => {
    if (meta.authTimer) clearTimeout(meta.authTimer);
    meta.authTimer = null;
    if (meta.authed) {
      meta.authed = false;
      authenticatedSockets = Math.max(0, authenticatedSockets - 1);
      for (const [callId, call] of calls) {
        if (call.hostSocket === ws || call.guestSocket === ws) {
          notifyPeerLeft(call, ws, 'disconnected');
          calls.delete(callId);
        }
      }
    }
  });

  ws.on('error', (error) => {
    console.warn('[vcapi] socket error:', error?.message || error);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }
}, 30_000);
heartbeat.unref?.();

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [callId, call] of calls) {
    if (call.expiresAt <= now) {
      notifyPeerLeft(call, null, 'expired');
      calls.delete(callId);
    }
  }
}, CLEANUP_INTERVAL_MS);
cleanup.unref?.();

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(cleanup);
  for (const call of calls.values()) {
    notifyPeerLeft(call, null, 'shutdown');
  }
  calls.clear();
  for (const ws of wss.clients) {
    try {
      ws.close(1001, 'server shutting down');
    } catch {
      ws.terminate();
    }
  }
  wss.close(() => {
    server.close(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(
    `[vcapi] listening on ${HOST}:${PORT} | region=${REGION || 'auto'} | project=${FIREBASE_PROJECT_ID}${
      DEV_AUTH ? ' | DEV AUTH ENABLED' : ''
    }`,
  );
});
