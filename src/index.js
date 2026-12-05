import { createServer as createHttpServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { pathToFileURL } from 'node:url';
import { SessionStore, sameToken } from './sessions.js';
import { TransferQueue } from './queue.js';
import { Room } from './room.js';
import { createHandler, originAllowed } from './http.js';
import { MAX_FRAME_BYTES } from './frames.js';

const DEFAULT_PORT = 8790;
const HEARTBEAT_MS = 30_000;
const SWEEP_MS = 15_000;

export function readConfig(env = process.env) {
  return {
    port: Number(env.PORT) || DEFAULT_PORT,
    env,
    version: env.DROP_VERSION || '0.1.0',
    origins: String(env.DROP_ORIGINS || 'http://localhost:5173,http://localhost:4173,https://plutoniumnet.work')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    trustProxy: env.DROP_TRUST_PROXY === '1',
    drainMs: Number(env.DROP_DRAIN_MS) || 25_000,
  };
}

export function start(overrides = {}) {
  const config = { ...readConfig(overrides.env || process.env), ...overrides, draining: false };
  config.log = overrides.log || ((...args) => console.log('[drop]', ...args));

  const store = new SessionStore({ limits: overrides.limits, kdf: overrides.kdf });
  const queue = new TransferQueue();
  const room = new Room({ store, queue, log: config.log });

  const handler = createHandler({ store, room, config });
  const server = createHttpServer((req, res) => {
    void handler(req, res);
  });

  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_FRAME_BYTES,
  });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const match = /^\/sessions\/([A-HJ-NP-Z2-9]{6})\/ws$/.exec(url.pathname.replace(/\/$/, ''));

    const reject = (status, reason) => {
      socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };

    if (!match) return reject(404, 'Not Found');
    if (!originAllowed(req.headers.origin, config.origins)) return reject(403, 'Forbidden');

    const role = url.searchParams.get('role');
    if (role !== 'upload' && role !== 'download') return reject(400, 'Bad Request');

    const session = store.get(match[1]);
    if (!session) return reject(404, 'Not Found');

    const expected = role === 'upload' ? session.uploadToken : session.downloadToken;
    if (!expected || !sameToken(url.searchParams.get('token') || '', expected)) {
      return reject(401, 'Unauthorized');
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.isAlive = true;
      ws.on('pong', () => {
        ws.isAlive = true;
      });
      ws.on('message', (data, isBinary) => {
        room.receive(session, role, ws, data, isBinary);
      });
      ws.on('close', () => room.detach(session, role, ws));
      ws.on('error', () => {});
      room.attach(session, role, ws);
    });
    return undefined;
  });

  // Presence without hibernation needs a reaper: a closed lid never sends a
  // close frame.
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
        // socket already gone
      }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  const sweeper = setInterval(() => store.sweep(), SWEEP_MS);
  sweeper.unref?.();

  const close = async () => {
    clearInterval(heartbeat);
    clearInterval(sweeper);
    for (const ws of wss.clients) {
      try {
        ws.close(1001, 'shutdown');
      } catch {
        // ignore
      }
    }
    await new Promise((resolve) => server.close(resolve));
  };

  return new Promise((resolve) => {
    server.listen(config.port, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : config.port;
      resolve({
        server,
        port,
        url: `http://127.0.0.1:${port}`,
        store,
        queue,
        room,
        config,
        close,
        drain() {
          config.draining = true;
        },
      });
    });
  });
}

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const app = await start();
  console.log(`[drop] listening on ${app.url}`);
  console.log(`[drop] origins: ${app.config.origins.join(', ')}`);
  if (!process.env.FIREBASE_PROJECT_ID && process.env.DROP_DEV_AUTH !== '1') {
    console.warn('[drop] FIREBASE_PROJECT_ID is unset and DROP_DEV_AUTH is off: uploads will be rejected.');
  }

  let closing = false;
  const shutdown = (signal) => {
    if (closing) return;
    closing = true;
    console.log(`[drop] ${signal}: draining, refusing new sessions`);
    app.drain();
    const timer = setTimeout(() => {
      console.log('[drop] grace window elapsed, closing');
      void app.close().finally(() => process.exit(0));
    }, app.config.drainMs);
    timer.unref?.();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
