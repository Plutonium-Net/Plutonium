import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { isArtFile } from './art.js';
import { createCatalog } from './catalog.js';
import { createLive } from './live.js';
import { PAGE } from './page.js';
import { proxyAudio } from './proxy.js';
import { json, corsHeaders, clientIp } from './util.js';

export function createApp(options = {}) {
  const config = options.config;
  if (!config) throw new Error('createApp requires a config');

  const fetchImpl = options.fetchImpl || fetch;
  const catalog = options.catalog || createCatalog({ config, fetchImpl, staticChannels: options.staticChannels });
  const live = options.live || createLive({ config, fetchImpl });

  const startedAt = Date.now();
  const buckets = new Map();
  const ssePerIp = new Map();
  let activeStreams = 0;
  let sseTotal = 0;

  function rateLimited(ip) {
    const now = Date.now();
    const bucket = buckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + 60000 });
      return false;
    }
    bucket.count += 1;
    return bucket.count > config.requestsPerMinute;
  }

  function peek(channel) {
    return new Promise((resolve) => {
      let settled = false;
      let off = () => {};

      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        off();
        resolve(value || null);
      };

      const timer = setTimeout(() => finish(live.state(channel.id)), config.nowPlayingWaitMs);
      if (typeof timer.unref === 'function') timer.unref();

      off = live.subscribe(channel, (state) => finish(state));
    });
  }

  function serveEvents(req, res, cors, ip, channel) {
    if (sseTotal >= config.maxSseTotal) {
      json(res, 503, { error: 'too_many_listeners' }, { ...cors, 'retry-after': '10' });
      return;
    }

    const forIp = ssePerIp.get(ip) || 0;
    if (forIp >= config.maxSsePerIp) {
      json(res, 429, { error: 'too_many_connections' }, cors);
      return;
    }

    ssePerIp.set(ip, forIp + 1);
    sseTotal += 1;

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      ...cors
    });
    res.write('retry: 5000\n\n');

    const send = (state) => {
      if (res.writableEnded) return;
      res.write(`event: now-playing\ndata: ${JSON.stringify(state)}\n\n`);
    };

    const unsubscribe = live.subscribe(channel, send);
    const ping = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 20000);
    if (typeof ping.unref === 'function') ping.unref();

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(ping);
      unsubscribe();
      sseTotal -= 1;
      const left = (ssePerIp.get(ip) || 1) - 1;
      if (left <= 0) ssePerIp.delete(ip);
      else ssePerIp.set(ip, left);
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  }

  async function serveArt(req, res, name, cors) {
    const body = await readFile(new URL(`../public/art/${name}`, import.meta.url));
    res.writeHead(200, {
      'content-type': 'image/jpeg',
      'content-length': body.length,
      'cache-control': 'public, max-age=604800, immutable',
      ...cors
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function servePng(req, res, name, cors) {
    const body = await readFile(new URL(`../public/${name}`, import.meta.url));
    res.writeHead(200, {
      'content-type': 'image/png',
      'content-length': body.length,
      'cache-control': 'public, max-age=604800, immutable',
      ...cors
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function handle(req, res, url, cors, ip) {
    const segments = url.pathname.split('/').filter(Boolean);

    if (segments[0] !== 'v1') {
      json(res, 404, { error: 'not_found' }, cors);
      return;
    }

    const resource = segments[1];
    const id = segments[2] ? decodeURIComponent(segments[2]) : '';
    const action = segments[3];

    if (resource === 'channels' && !id) {
      const result = catalog.list({
        genre: url.searchParams.get('genre') || undefined,
        provider: url.searchParams.get('provider') || undefined,
        q: url.searchParams.get('q') || undefined,
        limit: url.searchParams.get('limit') || undefined,
        cursor: url.searchParams.get('cursor') || undefined
      });
      json(res, 200, result, { ...cors, 'cache-control': 'public, max-age=60' });
      return;
    }

    if (resource === 'channels') {
      const channel = catalog.get(id);
      if (!channel) {
        json(res, 404, { error: 'unknown_channel', id }, cors);
        return;
      }

      if (!action) {
        json(res, 200, { channel: catalog.view(channel) }, cors);
        return;
      }

      if (action === 'stream') {
        if (activeStreams >= config.maxStreams) {
          json(res, 503, { error: 'too_many_streams' }, { ...cors, 'retry-after': '10' });
          return;
        }
        activeStreams += 1;
        let released = false;
        const release = () => {
          if (released) return;
          released = true;
          activeStreams -= 1;
        };
        res.on('close', release);
        try {
          await proxyAudio(req, res, channel, { config, fetchImpl, cors });
        } finally {
          release();
        }
        return;
      }

      if (action === 'now-playing') {
        const state = await peek(channel);
        json(res, 200, { channel: id, nowPlaying: state }, cors);
        return;
      }

      if (action === 'health') {
        const health = await catalog.checkHealth(channel, { force: url.searchParams.get('force') === '1' });
        json(res, 200, { channel: id, ...health }, cors);
        return;
      }

      json(res, 404, { error: 'not_found' }, cors);
      return;
    }

    if (resource === 'events') {
      const channel = catalog.get(url.searchParams.get('channel') || '');
      if (!channel) {
        json(res, 404, { error: 'unknown_channel' }, cors);
        return;
      }
      serveEvents(req, res, cors, ip, channel);
      return;
    }

    if (resource === 'genres') {
      json(res, 200, { genres: catalog.genres() }, { ...cors, 'cache-control': 'public, max-age=300' });
      return;
    }

    if (resource === 'providers') {
      json(res, 200, { providers: catalog.providers() }, { ...cors, 'cache-control': 'public, max-age=300' });
      return;
    }

    if (resource === 'status') {
      json(res, 200, {
        ok: true,
        version: config.version,
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        channels: catalog.stats(),
        listeners: live.count(),
        events: { active: sseTotal, max: config.maxSseTotal },
        streams: { active: activeStreams, max: config.maxStreams }
      }, cors);
      return;
    }

    json(res, 404, { error: 'not_found' }, cors);
  }

  const server = createServer((req, res) => {
    const cors = corsHeaders(req.headers.origin, config.origins);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      json(res, 405, { error: 'method_not_allowed' }, cors);
      return;
    }

    const url = new URL(req.url || '/', 'http://localhost');

    if (url.pathname === '/') {
      const body = PAGE;
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-length': Buffer.byteLength(body),
        'cache-control': 'public, max-age=300',
        ...cors
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    if (url.pathname === '/favicon.png') {
      servePng(req, res, 'favicon.png', cors).catch(() => {
        if (!res.headersSent) json(res, 500, { error: 'internal' }, cors);
        else res.destroy();
      });
      return;
    }

    if (url.pathname === '/health') {
      json(res, 200, {
        status: 'ok',
        service: 'rapi',
        version: config.version,
        time: new Date().toISOString(),
        uptime_s: Math.round((Date.now() - startedAt) / 1000)
      }, { ...cors, 'cache-control': 'no-store' });
      return;
    }

    if (url.pathname === '/healthz') {
      const stats = catalog.stats();
      json(res, 200, {
        ok: true,
        service: 'rapi',
        version: config.version,
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        channels: stats.total
      }, cors);
      return;
    }

    const artMatch = /^\/art\/([a-z0-9-]+\.jpg)$/.exec(url.pathname);
    if (artMatch && isArtFile(artMatch[1])) {
      serveArt(req, res, artMatch[1], cors).catch(() => {
        if (!res.headersSent) json(res, 500, { error: 'internal' }, cors);
        else res.destroy();
      });
      return;
    }

    const ip = clientIp(req);
    if (rateLimited(ip)) {
      json(res, 429, { error: 'rate_limited' }, { ...cors, 'retry-after': '60' });
      return;
    }

    handle(req, res, url, cors, ip).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      json(res, 500, { error: 'internal', message }, cors);
    });
  });

  server.on('close', () => live.stopAll());

  return { server, catalog, live, config };
}
