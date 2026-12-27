import { preflight, fail } from './lib/responses.js';
import * as links from './lib/links.js';
import * as paste from './lib/paste.js';

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return preflight();

    const url  = new URL(request.url);
    const path = normalizePath(url.pathname);

    try {
      if (path === '/healthz') return healthz(env);

      if (path === '/api/links' || path.startsWith('/api/links/')) {
        return await links.handleApi(request, env, path);
      }

      if (path === '/api/report') {
        return await links.handleReport(request, env);
      }

      if (path === '/p' || path.startsWith('/p/')) {
        return await paste.handlePaste(request, env, path.slice(2));
      }

      return await links.handleRedirect(request, env, path);
    } catch (err) {
      console.error('[surl]', err);
      return fail('Internal error', 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      links.cleanupExpired(env).then(
        (count) => console.log('[surl] expired links cleaned:', count),
        (err) => console.error('[surl] cleanup failed:', err),
      ),
    );
  },
};

function healthz(env) {
  const has = (name) => Boolean(env[name]);
  const components = [
    { name: 'Links',        ok: Boolean(env.API) && has('SURL_KEY') && has('FIREBASE_PROJECT_ID'), missing: missingOf(env, { 'API binding': env.API, SURL_KEY: env.SURL_KEY, FIREBASE_PROJECT_ID: env.FIREBASE_PROJECT_ID }) },
    { name: 'Rate limit',   ok: has('PLU_RATE_LIMIT'), missing: missingOf(env, { PLU_RATE_LIMIT: env.PLU_RATE_LIMIT }) },
    { name: 'Stelena',      ok: Boolean(env.STELENA) || has('STELENA_URL'), missing: missingOf(env, { 'STELENA binding or STELENA_URL': env.STELENA || env.STELENA_URL }) },
  ];
  const ok = components.every((c) => c.ok);
  return jsonResponse(
    { status: ok ? 'ok' : 'degraded', service: 'plutonium-surl', time: new Date().toISOString(), components },
    ok ? 200 : 503,
  );
}

function missingOf(env, entries) {
  return Object.entries(entries)
    .filter(([, value]) => !value)
    .map(([name]) => name);
}

function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

function normalizePath(pathname) {
  const collapsed = String(pathname).replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return collapsed || '/';
}
