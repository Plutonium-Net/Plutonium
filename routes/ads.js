import { fail, json, unauthorized } from '../lib/responses.js';
import { verifyIdToken } from '../lib/token.js';
import { checkRateLimit } from '../lib/ratelimit.js';

const TIMEOUT_MS = 10000;

// Some hosts serve real script bytes only to browser user agents, and an empty
// body to everything else, so never fetch upstream as a plain bot.
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

// How long the client holds the play screen. The client asks for these in
// /ads/config, so the two sides cannot drift apart.
const SECONDS = { game: 5, cloud: 5, vm: 10 };

// The banner host writes into this element, so the id has to match the script.
// Keep the network's default here and let AD_BANNER_CONTAINER replace it.
const DEFAULT_BANNER_CONTAINER = 'container-86e2b98bae93129c2b364eddf8c6f63b';

// One entry per slot the client can show. Each script is mirrored from its own
// env var, so the browser never talks to the ad network directly. The popunder
// still reads REVENUE_URL so an older deployment keeps working.
const SLOTS = {
  banner:   ['AD_BANNER_URL'],
  social:   ['AD_SOCIAL_URL'],
  popunder: ['AD_POPUNDER_URL', 'REVENUE_URL'],
};

const UNLOCK_ATTEMPTS = 5;
const UNLOCK_WINDOW_SECS = 900;

export async function handle(request, env, url, path) {
  if (path === '/config') return handleConfig(env, url);
  if (path === '/unlock') return handleUnlock(request, env);
  if (path === '/checkout') return handleCheckout(request);

  const slot = String(path).replace(/^\/+/, '').replace(/\.js$/i, '');
  if (SLOTS[slot]) return proxyScript(request, env, url, slot);

  return fail('Not found', 404);
}

function handleConfig(env, url) {
  const slots = {};
  for (const [name, names] of Object.entries(SLOTS)) {
    const read = readSlotUrl(env, names);
    slots[name] = {
      configured: Boolean(read.target),
      error:       read.error || null,
      src:         `${url.origin}/ads/${name}.js`,
    };
  }
  slots.banner.container = String(env.AD_BANNER_CONTAINER || '').trim() || DEFAULT_BANNER_CONTAINER;

  return json(
    {
      enabled: true,
      seconds: SECONDS,
      slots,
      unlock: { password: Boolean(env.ADMIN_PASSWORD), stripe: false },
    },
    200,
    { 'Cache-Control': 'no-store' },
  );
}

async function proxyScript(request, env, url, slot) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fail('Method not allowed', 405);
  }

  const read = readSlotUrl(env, SLOTS[slot]);
  if (read.error) return comment(`/* ${read.error}, so there is no ad script to mirror. */`, 500);
  if (!read.target) {
    return comment(`/* ${read.name} is not configured, so there is no ad script to mirror. */`, 404);
  }

  const target = new URL(read.target.toString());
  target.search = url.search;

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method:  request.method,
      headers: {
        Accept:       request.headers.get('Accept') || '*/*',
        'User-Agent': request.headers.get('User-Agent') || BROWSER_UA,
      },
      signal:  AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (_) {
    return comment(`/* Could not reach ${read.name}. */`, 502);
  }

  if (request.method === 'HEAD') return comment('', upstream.status);

  const body = await upstream.text().catch(() => '');
  if (body.trim() === '') {
    return comment(
      `/* ${read.name} returned an empty response (HTTP ${upstream.status}), so there is no script to mirror. */`,
      upstream.status,
    );
  }

  return new Response(body, {
    status: upstream.status,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Content-Type': upstream.headers.get('Content-Type') || 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Turn ads off for the caller's account. Only the admin password grants this
 * today; a Stripe checkout will grant it later.
 */
async function handleUnlock(request, env) {
  if (request.method !== 'POST') return fail('Method not allowed', 405);

  const user = await verifyIdToken(request, env);
  if (!user) return unauthorized();

  if (!env.ADMIN_PASSWORD) return fail('ADMIN_PASSWORD not configured', 500);

  const body = await request.json().catch(() => ({}));
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) return fail('password required', 400);

  const rl = await checkRateLimit(env, {
    scope:      'ads-unlock',
    uid:        user.uid,
    max:        UNLOCK_ATTEMPTS,
    windowSecs: UNLOCK_WINDOW_SECS,
  });

  if (rl.limited) {
    const retryAfter = rl.reset ? Math.max(0, rl.reset - Math.floor(Date.now() / 1000)) : UNLOCK_WINDOW_SECS;
    return json(
      { error: `Too many attempts - try again in ${Math.ceil(retryAfter / 60)} minutes.`, retry_after: retryAfter },
      429,
      { 'Retry-After': String(retryAfter) },
    );
  }

  if (!safeEqual(password, env.ADMIN_PASSWORD)) {
    return fail('That admin password is not correct', 403);
  }

  const saved = await saveAdsDisabled(request, env, user.uid);
  return json({ unlocked: true, adsDisabled: true, saved });
}

function handleCheckout(request) {
  if (request.method !== 'POST') return fail('Method not allowed', 405);
  return fail(
    'Stripe checkout is not set up yet. Use the admin password to turn ads off.',
    501,
    { code: 'stripe_unavailable' },
  );
}

/** Write the entitlement to the caller's own preferences document. */
async function saveAdsDisabled(request, env, uid) {
  if (!env.FIREBASE_PROJECT_ID) return false;

  const auth = request.headers.get('Authorization') || '';
  const token = /^bearer /i.test(auth) ? auth.slice(7).trim() : '';
  if (!token) return false;

  const endpoint =
    `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}` +
    `/databases/(default)/documents/users/${uid}/preferences?updateMask.fieldPaths=adsDisabled`;

  try {
    const res = await fetch(endpoint, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body:    JSON.stringify({ fields: { adsDisabled: { booleanValue: true } } }),
      signal:  AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}

function readSlotUrl(env, names) {
  for (const name of names) {
    const raw = String(env[name] || '').trim();
    if (!raw) continue;
    try {
      const target = new URL(raw);
      if (target.protocol === 'https:' || target.protocol === 'http:') return { target, name, error: null };
    } catch (_) {
      return { target: null, name, error: `${name} is not a valid URL` };
    }
    return { target: null, name, error: `${name} must be an http or https URL` };
  }
  return { target: null, name: names[0], error: null };
}

/** A comment still loads as JavaScript, so a misconfigured slot fails quietly. */
function comment(text, status) {
  return new Response(`${text}\n`, {
    status,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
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
