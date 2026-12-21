import { json, fail } from '../lib/responses.js';
import { verifyToken } from '../lib/token.js';

const CHIRP_ORIGIN = 'https://chirp0.com/partner-connect';
const CHIRP_COOKIE = '__Host-chirp-return';
const TOKEN_RE = /^[a-zA-Z0-9_-]{43}$/;

export async function handle(request, env, url, path) {
  if (path === '/config' && request.method === 'GET') {
    return handleConfig(env);
  }

  if (path === '/auth/email' && request.method === 'POST') {
    return handleEmailSignIn(request, env);
  }

  if (path === '/auth/signup' && request.method === 'POST') {
    return handleEmailSignUp(request, env);
  }

  if (path === '/auth/reset' && request.method === 'POST') {
    return handlePasswordReset(request, env);
  }

  if (path === '/auth/update' && request.method === 'POST') {
    return handleProfileUpdate(request, env);
  }

  if (path === '/auth/delete' && request.method === 'POST') {
    return handleAccountDelete(request, env);
  }

  if (path === '/auth/password' && request.method === 'POST') {
    return handlePasswordChange(request, env);
  }

  if (path === '/auth/providers' && request.method === 'POST') {
    return handleListProviders(request, env);
  }

  if (path === '/auth/unlink' && request.method === 'POST') {
    return handleUnlinkProvider(request, env);
  }

  if (path === '/auth/link' && request.method === 'POST') {
    return handleLinkProvider(request, env);
  }

  if (path === '/auth/oauth/start' && request.method === 'GET') {
    return handleOAuthStart(request, env, url);
  }

  if (path === '/auth/oauth/callback' && request.method === 'GET') {
    return handleOAuthCallback(request, env, url);
  }

  if (path === '/auth/chirp/callback' && request.method === 'GET') {
    return handleChirpCallback(request, env, url);
  }

  if (path === '/auth/chirp/link' && request.method === 'POST') {
    return handleChirpLinkStart(request, env);
  }

  if (path.startsWith('/firestore/')) {
    return handleFirestore(request, env, path, url);
  }

  if (path.startsWith('/rtdb/')) {
    return handleRTDB(request, env, path, url);
  }

  return fail('Not found', 404);
}

function handleConfig(env) {
  return json({
    apiKey:            env.FIREBASE_API_KEY,
    projectId:         env.FIREBASE_PROJECT_ID,
    databaseURL:       env.FIREBASE_DATABASE_URL,
    authDomain:        `${env.FIREBASE_PROJECT_ID}.firebaseapp.com`,
    storageBucket:     `${env.FIREBASE_PROJECT_ID}.appspot.com`,
    messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID || '',
    appId:             env.FIREBASE_APP_ID || '',
  });
}

async function handleEmailSignIn(request, env) {
  const { email, password } = await request.json().catch(() => ({}));
  if (!email || !password) return fail('email and password required', 400);

  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);

  return json({
    idToken:      data.idToken,
    refreshToken: data.refreshToken,
    expiresIn:    data.expiresIn,
    localId:      data.localId,
    displayName:  data.displayName || '',
    email:        data.email,
    photoUrl:     data.photoUrl || '',
  });
}

async function handleEmailSignUp(request, env) {
  const { email, password, displayName } = await request.json().catch(() => ({}));
  if (!email || !password) return fail('email and password required', 400);

  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);

  if (displayName) {
    await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${env.FIREBASE_API_KEY}`,
      {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ idToken: data.idToken, displayName, returnSecureToken: false }),
      }
    );
  }

  return json({
    idToken:      data.idToken,
    refreshToken: data.refreshToken,
    expiresIn:    data.expiresIn,
    localId:      data.localId,
    displayName:  displayName || '',
    email:        data.email,
    photoUrl:     '',
  });
}

async function handlePasswordReset(request, env) {
  const { email } = await request.json().catch(() => ({}));
  if (!email) return fail('email required', 400);

  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);
  return json({ email: data.email });
}

async function handleProfileUpdate(request, env) {
  const { idToken, displayName } = await request.json().catch(() => ({}));
  if (!idToken) return fail('idToken required', 400);

  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ idToken, displayName: displayName || '', returnSecureToken: false }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);
  return json({ displayName: data.displayName || '' });
}

async function handleAccountDelete(request, env) {
  const { idToken } = await request.json().catch(() => ({}));
  if (!idToken) return fail('idToken required', 400);

  let uid = null;
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_API_KEY}`,
      {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ idToken }),
      }
    );
    const lookup = await lookupRes.json();
    uid = (lookup.users && lookup.users[0] && lookup.users[0].localId) || null;
  } catch (_) {}

  if (!uid) return fail('Could not verify account', 401);

  let purge;
  try {
    purge = await deleteUserFirestoreData(env, uid, idToken);
  } catch (err) {
    console.error('[api] purge failed for', uid, err);
    return fail(
      'Account not deleted: your cloud data could not be removed, so nothing was deleted. Please try again.',
      502,
      { detail: String((err && err.message) || err) }
    );
  }

  if (purge.errors.length) {
    console.error('[api] incomplete purge for', uid, purge.errors);
    return fail(
      'Account not deleted: some cloud data could not be removed, so nothing was deleted. Please try again.',
      502,
      { removed: purge.removed, errors: purge.errors }
    );
  }

  const delRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ idToken }),
    }
  );

  const data = await delRes.json();
  if (!delRes.ok) return json(data, delRes.status);

  return json({ deleted: true, removed: purge.removed });
}

async function handlePasswordChange(request, env) {
  const { idToken, newPassword } = await request.json().catch(() => ({}));
  if (!idToken) return fail('idToken required', 400);
  if (!newPassword || String(newPassword).length < 6) {
    return fail('Password must be at least 6 characters', 400);
  }

  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ idToken, password: String(newPassword) }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);
  return json({ ok: true });
}

async function handleListProviders(request, env) {
  const { idToken } = await request.json().catch(() => ({}));
  if (!idToken) return fail('idToken required', 400);

  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ idToken }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);

  const user = (data.users && data.users[0]) || {};
  const providers = (user.providerUserInfo || []).map(p => ({
    providerId: p.providerId || '',
    email:      p.email || '',
    photoUrl:   p.photoUrl || '',
  }));

  if (env.PLU_AUTH && user.localId) {
    const chirpSub = await env.PLU_AUTH.get(`auth:chirp-owner:${user.localId}`);
    if (chirpSub) providers.push({ providerId: 'chirp', email: '', photoUrl: '' });
  }

  return json({
    providers,
    displayName: user.displayName || '',
    email:       user.email || '',
  });
}

async function handleUnlinkProvider(request, env) {
  const { idToken, providerId } = await request.json().catch(() => ({}));
  if (!idToken) return fail('idToken required', 400);
  if (!providerId) return fail('providerId required', 400);

  if (providerId === 'chirp') {
    const verified = await verifyToken(idToken, env);
    if (!verified) return fail('Unauthorized', 401);
    if (!env.PLU_AUTH) return fail('Chirp linking is not configured', 500);
    const sub = await env.PLU_AUTH.get(`auth:chirp-owner:${verified.uid}`);
    if (sub) {
      const mapped = await env.PLU_AUTH.get(`auth:chirp-user:${sub}`);
      if (mapped === verified.uid) await env.PLU_AUTH.delete(`auth:chirp-user:${sub}`);
      await env.PLU_AUTH.delete(`auth:chirp-owner:${verified.uid}`);
    }
    return json({ ok: true });
  }

  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ idToken, deleteProvider: [providerId] }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);
  return json({ ok: true });
}

async function handleLinkProvider(request, env) {
  const { idToken, providerId, oauthAccessToken, oauthIdToken } = await request.json().catch(() => ({}));
  if (!idToken) return fail('idToken required', 400);
  if (!providerId || (!oauthAccessToken && !oauthIdToken)) {
    return fail('providerId and oauthAccessToken or oauthIdToken required', 400);
  }

  const credential = oauthIdToken ? { oauthIdToken } : { oauthAccessToken };
  const upstream = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ idToken, provider: [providerId], ...credential }),
    }
  );

  const data = await upstream.json();
  if (!upstream.ok) return json(data, upstream.status);
  return json({ ok: true });
}

const FIRESTORE_BASE = env => `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;

export const USER_FIRESTORE_DOCS = [
  '/users/{uid}',
  '/users/{uid}/bookmarks/_default',
  '/users/{uid}/history/_default',
  '/users/{uid}/pins/_default',
  '/users/{uid}/settings/_default',
  '/users/{uid}/tabs/_default',
  '/users/{uid}/recent/_default',
  '/users/{uid}/notices/_default',
  '/users/{uid}/ai_chats/_default',
  '/users/{uid}/ai_memory/_default',
  '/users/{uid}/ai_personas/_default',
  '/users/{uid}/nav_prefs/_default',
  '/users/{uid}/stream_favorites/_default',
  '/users/{uid}/stream_continue/_default',
  '/users/{uid}/stream_prefs/_default',
  '/users/{uid}/games_data/saved',
  '/users/{uid}/personal_games/meta',
  '/users/{uid}/profile_photo/_default',
];

export const USER_FIRESTORE_COLLECTIONS = [
  'game_saves',
  'personal_games',
  'games_data',
  'pg_files',
];

const FIRESTORE_DOCS_API = 'https://firestore.googleapis.com/v1/';

function purgeHeaders(idToken) {
  const headers = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  return headers;
}

async function deleteFirestoreResource(resourceName, idToken) {
  const res = await fetch(`${FIRESTORE_DOCS_API}${resourceName}`, {
    method:  'DELETE',
    headers: purgeHeaders(idToken),
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`DELETE ${resourceName} -> HTTP ${res.status}`);
  }
}

async function deleteFirestoreDoc(env, docPath, idToken) {
  await deleteFirestoreResource(
    docPath.replace(/^\//, `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/`),
    idToken
  );
}

async function deleteFirestoreCollection(env, collectionPath, idToken, errors) {
  const base = `${FIRESTORE_BASE(env)}/${collectionPath.replace(/^\//, '')}`;
  let pageToken = '';
  let removed   = 0;

  for (let page = 0; page < 500; page++) {
    const url = new URL(base);
    url.searchParams.set('pageSize', '300');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetch(url.toString(), { headers: purgeHeaders(idToken) });
    if (res.status === 404) return removed;
    if (!res.ok) throw new Error(`LIST ${collectionPath} -> HTTP ${res.status}`);

    const data = await res.json();
    for (const doc of (data.documents || [])) {
      try {
        await deleteFirestoreResource(doc.name, idToken);
        removed++;
      } catch (err) {
        errors.push(String((err && err.message) || err));
      }
    }

    pageToken = data.nextPageToken || '';
    if (!pageToken) break;
  }

  return removed;
}

async function deleteUserFirestoreData(env, uid, idToken) {
  const errors  = [];
  let   removed = 0;

  for (const template of USER_FIRESTORE_DOCS) {
    try {
      await deleteFirestoreDoc(env, template.replace('{uid}', uid), idToken);
      removed++;
    } catch (err) {
      errors.push(String((err && err.message) || err));
    }
  }

  for (const collection of USER_FIRESTORE_COLLECTIONS) {
    removed += await deleteFirestoreCollection(env, `users/${uid}/${collection}`, idToken, errors);
  }

  return { removed, errors };
}

async function handleOAuthStart(request, env, url) {
  const provider    = url.searchParams.get('provider');
  const mode        = url.searchParams.get('mode') || 'signin';
  const workerUrl   = new URL(request.url).origin;
  const callbackUri = `${workerUrl}/auth/oauth/callback`;

  const encodedState = `${provider}:${crypto.randomUUID()}:${mode}`;

  if (provider === 'github') {
    if (!env.GITHUB_CLIENT_ID) return fail('GITHUB_CLIENT_ID not configured', 500);
    const authUrl = new URL('https://github.com/login/oauth/authorize');
    authUrl.searchParams.set('client_id',    env.GITHUB_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri', callbackUri);
    authUrl.searchParams.set('scope',        'read:user user:email');
    authUrl.searchParams.set('state',        encodedState);
    return Response.redirect(authUrl.toString(), 302);
  }

  if (provider === 'google') {
    if (!env.GOOGLE_CLIENT_ID) return fail('GOOGLE_CLIENT_ID not configured', 500);
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id',     env.GOOGLE_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri',  callbackUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope',         'openid email profile');
    authUrl.searchParams.set('state',         encodedState);
    return Response.redirect(authUrl.toString(), 302);
  }

  if (provider === 'chirp') {
    return startChirp(request, env, url, mode);
  }

  return fail('Unknown provider', 400);
}

async function handleOAuthCallback(request, env, url) {
  const siteUrl     = (env.SITE_URL || '').replace(/\/$/, '');
  const workerUrl   = new URL(request.url).origin;
  const callbackUri = `${workerUrl}/auth/oauth/callback`;

  const code  = url.searchParams.get('code') || '';
  const error = url.searchParams.get('error_description') || url.searchParams.get('error') || '';

  const stateParts = (url.searchParams.get('state') || '').split(':');
  const provider   = stateParts[0];
  const mode       = stateParts[2] || 'signin';

  if (error || !code) {
    return oauthPopupPage(siteUrl, null, error || 'No code returned from provider');
  }

  let accessToken = null;
  let idToken     = null;
  let postBody    = null;

  if (provider === 'github') {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body:    JSON.stringify({
        client_id:     env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri:  callbackUri,
      }),
    });
    const tokenData = await tokenRes.json();
    if (tokenData.access_token) {
      accessToken = tokenData.access_token;
      postBody = `access_token=${encodeURIComponent(accessToken)}&providerId=github.com`;
    }
  }

  if (provider === 'google') {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method:  'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:    new URLSearchParams({
        code,
        client_id:     env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri:  callbackUri,
        grant_type:    'authorization_code',
      }),
    });
    const tokenData = await tokenRes.json();
    if (tokenData.id_token) {
      idToken = tokenData.id_token;
      postBody = `id_token=${encodeURIComponent(idToken)}&providerId=google.com`;
    }
    accessToken = tokenData.access_token || null;
  }

  if (!postBody) {
    return oauthPopupPage(siteUrl, null, 'Could not exchange code for token');
  }

  if (mode === 'link') {
    const providerId = provider === 'github' ? 'github.com' : 'google.com';
    if (!accessToken) {
      return oauthPopupPage(siteUrl, null, 'Could not obtain access token', 'plu_oauth_link');
    }
    return oauthPopupPage(siteUrl, { link: { providerId, accessToken } }, null, 'plu_oauth_link');
  }

  const idpRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${env.FIREBASE_API_KEY}`,
    {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        postBody,
        requestUri:          siteUrl || 'http://localhost',
        returnSecureToken:   true,
        returnIdpCredential: true,
      }),
    }
  );

  const idpData = await idpRes.json();

  if (!idpRes.ok || !idpData.idToken) {
    return oauthPopupPage(siteUrl, null, idpData.error?.message || 'Firebase sign-in failed');
  }

  return oauthPopupPage(siteUrl, {
    uid:          idpData.localId,
    idToken:      idpData.idToken,
    refreshToken: idpData.refreshToken,
    expiresIn:    idpData.expiresIn,
    displayName:  idpData.displayName || '',
    email:        idpData.email       || '',
    photoUrl:     idpData.photoUrl    || '',
  }, null);
}

function oauthPopupPage(siteUrl, user, error, messageType = 'plu_oauth', extraHeaders = {}) {
  const isLink = messageType === 'plu_oauth_link';
  let payload;
  if (error) payload = JSON.stringify({ error });
  else if (isLink) payload = JSON.stringify({ link: user && user.link ? user.link : null });
  else payload = JSON.stringify({ user });

  const body = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body><script>
    try {
      window.opener.postMessage({ type: '${messageType}', payload: ${JSON.stringify(payload)} }, '*');
    } catch(e) {}
    setTimeout(() => window.close(), 200);
  <\/script></body></html>`;

  return new Response(body, {
    headers: { 'Content-Type': 'text/html;charset=UTF-8', 'Cache-Control': 'no-store', ...extraHeaders },
  });
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return b64urlBytes(bytes);
}

function b64urlBytes(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlText(text) {
  return b64urlBytes(new TextEncoder().encode(text));
}

function chirpCallbackUri(env, request) {
  return env.CHIRP_CALLBACK || `${new URL(request.url).origin}/auth/chirp/callback`;
}

async function startChirp(request, env, url, mode) {
  if (!env.CHIRP_CLIENT_ID || !env.CHIRP_CLIENT_SECRET) {
    return fail('CHIRP_CLIENT_ID or CHIRP_CLIENT_SECRET not configured', 500);
  }
  const state = randomToken();
  const verifier = randomToken();
  let nonce = '';
  if (mode === 'link') {
    nonce = url.searchParams.get('nonce') || '';
    if (!TOKEN_RE.test(nonce)) return fail('Invalid link request', 400);
  }
  const challenge = b64urlBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const cookieValue = `${state}.${verifier}.${mode}.${nonce}`;

  const authUrl = new URL(`${CHIRP_ORIGIN}/authorize`);
  authUrl.searchParams.set('client_id', env.CHIRP_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', chirpCallbackUri(env, request));
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('code_challenge', challenge);

  return new Response(null, {
    status: 303,
    headers: {
      Location: authUrl.toString(),
      'Set-Cookie': `${CHIRP_COOKIE}=${cookieValue}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

async function handleChirpLinkStart(request, env) {
  const { idToken } = await request.json().catch(() => ({}));
  if (!idToken) return fail('idToken required', 400);
  const verified = await verifyToken(idToken, env);
  if (!verified) return fail('Unauthorized', 401);
  if (!env.PLU_AUTH) return fail('Chirp linking is not configured', 500);

  const nonce = randomToken();
  await env.PLU_AUTH.put(`auth:chirp-link:${nonce}`, verified.uid, { expirationTtl: 600 });
  return json({ nonce });
}

async function handleChirpCallback(request, env, url) {
  const clearCookie = `${CHIRP_COOKIE}=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
  const raw = (request.headers.get('Cookie') || '')
    .split(/;\s*/)
    .find(part => part.startsWith(`${CHIRP_COOKIE}=`));
  const [state, verifier, mode, nonce] = decodeURIComponent((raw || '').slice(CHIRP_COOKIE.length + 1)).split('.');
  const messageType = mode === 'link' ? 'plu_oauth_link' : 'plu_oauth';
  const failPage = (message, extra) => oauthPopupPage('', null, message, messageType, { 'Set-Cookie': clearCookie, ...extra });

  if (!TOKEN_RE.test(state || '') || state !== url.searchParams.get('state') || !TOKEN_RE.test(verifier || '')) {
    return failPage('Sign-in expired. Please start again.');
  }

  if (url.searchParams.get('error') === 'access_denied') {
    return failPage('Sign-in was cancelled.');
  }

  const code = url.searchParams.get('code') || '';
  if (!TOKEN_RE.test(code)) return failPage('Invalid sign-in response.');
  if (!env.CHIRP_CLIENT_ID || !env.CHIRP_CLIENT_SECRET) {
    return failPage('Chirp sign-in is not configured.');
  }

  let profile;
  try {
    const res = await fetch(`${CHIRP_ORIGIN}/exchange/code`, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: env.CHIRP_CLIENT_ID,
        client_secret: env.CHIRP_CLIENT_SECRET,
        code,
        code_verifier: verifier,
        redirect_uri: chirpCallbackUri(env, request),
      }),
    });
    if (!res.ok) {
      console.warn('[api] chirp exchange failed', res.status);
      return failPage('Sign-in failed. Please start again.');
    }
    profile = await res.json();
  } catch (err) {
    console.warn('[api] chirp exchange error', err && err.message ? err.message : err);
    return failPage('Could not reach Chirp. Try again shortly.');
  }

  if (!profile || !TOKEN_RE.test(profile.sub || '') || typeof profile.name !== 'string') {
    return failPage('Sign-in failed. Please start again.');
  }
  const sub = profile.sub;
  const name = profile.name.trim().slice(0, 120);

  if (mode === 'link') {
    if (!TOKEN_RE.test(nonce || '') || !env.PLU_AUTH) {
      return failPage('Link request expired. Please start again.');
    }
    const uid = await env.PLU_AUTH.get(`auth:chirp-link:${nonce}`);
    if (!uid) return failPage('Link request expired. Please start again.');
    const previousSub = await env.PLU_AUTH.get(`auth:chirp-owner:${uid}`);
    if (previousSub && previousSub !== sub) {
      const mapped = await env.PLU_AUTH.get(`auth:chirp-user:${previousSub}`);
      if (mapped === uid) await env.PLU_AUTH.delete(`auth:chirp-user:${previousSub}`);
    }
    await env.PLU_AUTH.put(`auth:chirp-user:${sub}`, uid);
    await env.PLU_AUTH.put(`auth:chirp-owner:${uid}`, sub);
    await env.PLU_AUTH.delete(`auth:chirp-link:${nonce}`);
    return oauthPopupPage('', { link: { providerId: 'chirp', linked: true } }, null, messageType, { 'Set-Cookie': clearCookie });
  }

  let uid = null;
  if (env.PLU_AUTH) uid = await env.PLU_AUTH.get(`auth:chirp-user:${sub}`);
  if (!uid) uid = `chirp_${sub}`;

  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    return failPage('Chirp sign-in is not configured.');
  }

  let user;
  let stage = 'token';
  try {
    const customToken = await mintCustomToken(env, uid);
    stage = 'firebase';
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${env.FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      }
    );
    const data = await res.json();
    if (!res.ok || !data.idToken) {
      console.warn('[api] chirp firebase sign-in rejected', res.status, data.error?.message || '');
      return failPage(data.error?.message || 'Firebase sign-in failed');
    }
    stage = 'profile';
    if (name && data.displayName !== name) {
      await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${env.FIREBASE_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: data.idToken, displayName: name, returnSecureToken: false }),
        }
      ).catch(() => {});
    }
    user = {
      uid: data.localId || uid,
      idToken: data.idToken,
      refreshToken: data.refreshToken,
      expiresIn: data.expiresIn,
      displayName: name || data.displayName || '',
      email: data.email || '',
      photoUrl: data.photoUrl || '',
    };
  } catch (err) {
    console.error('[api] chirp sign-in failed', stage, err && err.message ? err.message : err);
    return failPage('Could not complete Chirp sign-in. Try again shortly.');
  }

  return oauthPopupPage('', user, null, messageType, { 'Set-Cookie': clearCookie });
}

function cleanSecret(value) {
  let text = String(value || '').trim();
  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text);
      if (json && typeof json.private_key === 'string') text = json.private_key;
    } catch (_) {}
  }
  return text.replace(/^["']+/, '').replace(/["']+$/, '').trim();
}

function derWrap(tag, content) {
  const len = content.length;
  const bytes = [];
  let n = len;
  do {
    bytes.unshift(n & 0xff);
    n >>= 8;
  } while (n > 0);
  const header = len < 128 ? [tag, len] : [tag, 0x80 | bytes.length, ...bytes];
  return Uint8Array.from([...header, ...content]);
}

function privateKeyDer(env) {
  const pem = cleanSecret(env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n').replace(/\r/g, '');
  const labelMatch = /-----BEGIN ([^-]+?)-----/.exec(pem);
  const label = labelMatch ? labelMatch[1].trim() : '';
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  if (!body) throw new Error('FIREBASE_PRIVATE_KEY is empty');
  let der;
  try {
    der = Uint8Array.from(atob(body), ch => ch.charCodeAt(0));
  } catch (_) {
    throw new Error(`FIREBASE_PRIVATE_KEY is not valid base64 (label: ${label || 'none'}, chars: ${body.length})`);
  }
  if (der[0] !== 0x30) {
    throw new Error(`FIREBASE_PRIVATE_KEY is not a DER key (label: ${label || 'none'}, bytes: ${der.length})`);
  }
  const headerBytes = der[1] < 0x80 ? 2 : 2 + (der[1] & 0x7f);
  // PKCS#8: SEQUENCE { INTEGER 0, SEQUENCE (algorithm), OCTET STRING }.
  // PKCS#1 RSA: SEQUENCE { INTEGER 0, INTEGER (modulus), ... }.
  const isPkcs8 = der[headerBytes] === 0x02 && der[headerBytes + 1] === 0x01 && der[headerBytes + 2] === 0x00 && der[headerBytes + 3] === 0x30;
  if (isPkcs8) return der;
  if (label && label !== 'RSA PRIVATE KEY') throw new Error(`Unsupported FIREBASE_PRIVATE_KEY type: ${label}`);
  const algorithm = Uint8Array.from([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
  return derWrap(0x30, Uint8Array.from([0x02, 0x01, 0x00, ...algorithm, ...derWrap(0x04, der)]));
}

async function mintCustomToken(env, uid) {
  const email = cleanSecret(env.FIREBASE_CLIENT_EMAIL);
  const der = privateKeyDer(env);
  if (!email) throw new Error('FIREBASE_CLIENT_EMAIL is empty');
  let key;
  try {
    key = await crypto.subtle.importKey(
      'pkcs8',
      der,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
  } catch (err) {
    throw new Error(`FIREBASE_PRIVATE_KEY rejected (${der.length} bytes): ${err && err.message ? err.message : err}`);
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64urlText(JSON.stringify({
    iss: email,
    sub: email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    uid,
  }));
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(`${header}.${payload}`)
  );
  return `${header}.${payload}.${b64urlBytes(new Uint8Array(signature))}`;
}

async function handleFirestore(request, env, path, url) {
  const firestorePath = path.replace(/^\/firestore/, '');
  const base = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const query = forwardableQuery(url.search);

  // `/firestore/query` and `/firestore/<doc path>/query` map to Firestore's
  // structured-query endpoint, at the database or at a document parent.
  const upstream = firestorePath.endsWith('/query')
    ? `${base}${firestorePath.slice(0, -'/query'.length)}:runQuery${query}`
    : `${base}${firestorePath}${query}`;

  const resp = await fetch(buildUpstreamRequest(request, upstream));
  return proxiedResponse(resp);
}

// Query strings carry pagination, ordering and create-only preconditions. The
// project key is dropped: callers authenticate with their own ID token, never
// with the deployment's API key.
function forwardableQuery(search) {
  const params = new URLSearchParams(search || '');
  params.delete('key');
  const query = params.toString();
  return query ? `?${query}` : '';
}

async function handleRTDB(request, env, path, url) {
  const rtdbPath = path.replace(/^\/rtdb/, '');
  const queryString = url.search || '';
  const upstream = `${env.FIREBASE_DATABASE_URL}${rtdbPath}.json${queryString}`;

  const resp = await fetch(buildUpstreamRequest(request, upstream));
  return proxiedResponse(resp);
}

function buildUpstreamRequest(original, upstreamUrl) {
  const headers = new Headers();
  const auth = original.headers.get('Authorization');
  if (auth) headers.set('Authorization', auth);
  headers.set('Content-Type', 'application/json');

  return new Request(upstreamUrl, {
    method:  original.method,
    headers,
    body:    ['GET', 'HEAD'].includes(original.method) ? undefined : original.body,
  });
}

async function proxiedResponse(upstreamResp) {
  const body = await upstreamResp.text();
  return new Response(body, {
    status:  upstreamResp.status,
    headers: {
      'Content-Type':                'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
