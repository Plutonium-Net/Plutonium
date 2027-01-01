import { preflight, fail, html, json } from './lib/responses.js';
import { landingPage } from './lib/landing.js';
import * as gateway from './routes/gateway.js';
import * as ai from './routes/ai.js';
import * as vm from './routes/vm.js';
import * as net from './routes/net.js';
import * as rooms from './routes/rooms.js';
import * as weather from './routes/weather.js';
import * as revenue from './routes/revenue.js';
import * as ads from './routes/ads.js';
import * as music from './routes/music.js';
import * as soundboard from './routes/soundboard.js';
import * as lyrics from './routes/lyrics.js';
import * as wallpaper from './routes/wallpaper.js';
import * as checkurl from './routes/checkurl.js';
import * as surl from './routes/surl.js';
import * as paste from './routes/paste.js';
import * as favicon from './routes/favicon.js';
import * as title from './routes/title.js';
import * as search from './routes/search.js';
import * as admin from './routes/admin.js';
import * as party from './routes/party.js';

export default {
  async fetch(request, env) {
    const url  = new URL(request.url);
    const path = normalizePath(url.pathname);

    if (request.method === 'OPTIONS') {
      return party.handles(path) ? party.preflight(request, env) : preflight();
    }

    try {
      if (path === '/') return html(landingPage());

      if (path === '/healthz') return healthz(env);

      if (party.handles(path)) {
        return await party.handle(request, env, url, path);
      }

      if (
        path === '/config' ||
        path.startsWith('/auth/') ||
        path.startsWith('/firestore/') ||
        path.startsWith('/rtdb/')
      ) {
        return await gateway.handle(request, env, url, path);
      }

      if (path === '/ai' || path.startsWith('/ai/')) {
        return await ai.handle(request, env, url, path.slice(3) || '/');
      }

      if (path === '/vm' || path.startsWith('/vm/')) {
        return await vm.handle(request, env, url, path.slice(3) || '/');
      }

      if (path === '/net' || path.startsWith('/net/')) {
        return await net.handle(request, env, url, path.slice(4) || '/');
      }

      if (path === '/rooms' || path.startsWith('/rooms/')) {
        return await rooms.handle(request, env, url, path.slice(6) || '/');
      }

      if (path === '/weather' || path.startsWith('/weather/')) {
        return await weather.handle(request, env, url, path.slice(8));
      }

      if (path === '/revenue' || path.startsWith('/revenue/')) {
        return await revenue.handle(request, env, url, path.slice(8));
      }

      if (path === '/ads' || path.startsWith('/ads/')) {
        return await ads.handle(request, env, url, path.slice(4) || '/');
      }

      if (path === '/music' || path.startsWith('/music/')) {
        return await music.handle(request, env, url, path.slice(6) || '/');
      }

      if (path === '/soundboard' || path.startsWith('/soundboard/')) {
        return await soundboard.handle(request, env, url, path.slice(11) || '/');
      }

      if (path === '/lyrics' || path.startsWith('/lyrics/')) {
        return await lyrics.handle(request, env, url);
      }

      if (path === '/wallpaper' || path.startsWith('/wallpaper/')) {
        return await wallpaper.handle(request, env, url, path.slice(10));
      }

      if (path === '/checkurl' || path.startsWith('/checkurl/')) {
        return await checkurl.handle(request, env, url, path.slice(9) || '/');
      }

      if (path === '/surl' || path.startsWith('/surl/')) {
        return await surl.handle(request, env, url, path.slice(5) || '/');
      }

      if (path === '/paste' || path.startsWith('/paste/')) {
        return await paste.handle(request, env, url, path.slice(6) || '/');
      }

      if (path === '/favicon' || path.startsWith('/favicon/')) {
        return await favicon.handle(request, env, url, path.slice(8) || '/');
      }

      if (path === '/title' || path.startsWith('/title/')) {
        return await title.handle(request, env, url, path.slice(6) || '/');
      }

      if (path === '/search' || path.startsWith('/search/')) {
        return await search.handle(request, env, url, path.slice(7) || '/');
      }

      if (path === '/admin' || path.startsWith('/admin/')) {
        return await admin.handle(request, env, url, path.slice(6) || '/');
      }

      return fail('Not found', 404);
    } catch (err) {
      console.error('[api]', err);
      return fail('Internal error', 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      paste.cleanupExpiredPastes(env).then(
        (count) => console.log('[paste] expired pastes cleaned:', count),
        (err) => console.error('[paste] cleanup failed:', err),
      ),
    );
  },
};

// Durable Object class, exported from the entrypoint as wrangler requires.
export { GameRoom } from './game-room.js';

function healthz(env) {
  const has = name => Boolean(env[name]);
  const components = [
    { name: 'API',        ok: true },
    { name: 'Rate limit', ok: has('PLU_RATE_LIMIT') },
    { name: 'Firebase',   ok: has('FIREBASE_API_KEY') && has('FIREBASE_PROJECT_ID') && has('FIREBASE_DATABASE_URL') },
    { name: 'OAuth',      ok: has('GITHUB_CLIENT_ID') && has('GITHUB_CLIENT_SECRET') && has('GOOGLE_CLIENT_ID') && has('GOOGLE_CLIENT_SECRET') && has('SITE_URL') },
    { name: 'Chirp',      ok: has('CHIRP_CLIENT_ID') && has('CHIRP_CLIENT_SECRET') && has('FIREBASE_CLIENT_EMAIL') && has('FIREBASE_PRIVATE_KEY') && has('PLU_AUTH') },
    { name: 'AI',         ok: has('GROQ_API_KEY') },
    { name: 'AI images',  ok: has('AI') },
    { name: 'Sessions',   ok: has('HYPERBEAM_API_KEY') },
    { name: 'Rooms',      ok: has('GAME_ROOM') },
        { name: 'Music',       ok: has('MUSIC_ORIGIN') },
    { name: 'Ads',         ok: has('ADMIN_PASSWORD') && (has('AD_BANNER_URL') || has('AD_SOCIAL_URL') || has('AD_POPUNDER_URL') || has('REVENUE_URL')) },
    { name: 'Check URL',   ok: has('TGLSC_TOKEN') },
    { name: 'SURL store',  ok: has('SURL_KEY') && has('FIREBASE_PROJECT_ID') && has('FIREBASE_CLIENT_EMAIL') && has('FIREBASE_PRIVATE_KEY') },
    { name: 'Paste',       ok: has('FIREBASE_PROJECT_ID') && has('FIREBASE_CLIENT_EMAIL') && has('FIREBASE_PRIVATE_KEY') },
  ];
  const ok = components.every(c => c.ok);

  return json(
    { status: ok ? 'ok' : 'degraded', service: 'plutonium-api', time: new Date().toISOString(), components },
    ok ? 200 : 503,
    { 'Cache-Control': 'no-store' },
  );
}

function normalizePath(pathname) {
  const collapsed = String(pathname).replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return collapsed || '/';
}
