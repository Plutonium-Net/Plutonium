import { handlesParty, gameServer } from '../Chirp-Party-Kit/game-worker.mjs'

/*
 * Cloudflare Pages Function for ChirpPartyKit.
 *
 * The site runs on Cloudflare Pages, so the game routes are served from the
 * approved site origin (https://plutoniumnet.work). The Chirp key stays in
 * the Pages project secret CHIRP_PARTY_KEY and never reaches the browser.
 *
 * Plutonium signs in with a Firebase ID token in localStorage. API calls send
 * that token as a Bearer header. Game frames, event streams and sockets cannot
 * send headers, so after a valid Bearer call we set a signed HttpOnly session
 * cookie that carries the same token, and verify the token again for every
 * request that uses the cookie.
 */

const COOKIE_NAME = 'plu_party_session'
const COOKIE_MAX_AGE = 3600
const FIREBASE_API_KEY = 'AIzaSyAOINIoYIoKuaMqFnWdn33VddkM8A9IcyA'
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const tokenCache = new Map()

function privateJson(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      ...extraHeaders,
    },
  })
}

function base64url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function hmac(env, value) {
  const raw = env.CHIRP_PARTY_SESSION_SECRET || env.CHIRP_PARTY_KEY || ''
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode('plu-party:' + raw),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value))
  return base64url(new Uint8Array(signature))
}

function sameString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function cookieValue(request, name) {
  const header = request.headers.get('Cookie') || ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim()
  }
  return ''
}

function tokenExpiry(token) {
  try {
    const payload = token.split('.')[1]
    if (!payload) return 0
    const decoded = JSON.parse(decoder.decode(fromBase64url(payload)))
    return typeof decoded.exp === 'number' ? decoded.exp * 1000 : 0
  } catch {
    return 0
  }
}

async function verifyFirebaseIdToken(token, env) {
  if (typeof token !== 'string' || token.length < 30 || token.length > 4096) return null
  const expiry = tokenExpiry(token)
  if (!expiry || expiry <= Date.now()) return null

  const cacheKey = token.length + ':' + token.slice(-96)
  const cached = tokenCache.get(cacheKey)
  if (cached && cached.until > Date.now()) return cached.uid

  const apiKey = env.PLU_FIREBASE_API_KEY || FIREBASE_API_KEY
  let response
  try {
    response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      },
    )
  } catch {
    return null
  }
  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  const uid = data?.users?.[0]?.localId
  if (typeof uid !== 'string' || !uid) return null

  tokenCache.set(cacheKey, { uid, until: Math.min(Date.now() + 30000, expiry - 5000) })
  if (tokenCache.size > 200) {
    for (const [key, entry] of tokenCache) {
      if (entry.until <= Date.now()) tokenCache.delete(key)
    }
    while (tokenCache.size > 200) tokenCache.delete(tokenCache.keys().next().value)
  }
  return uid
}

async function sessionCookie(session, env) {
  const payload = base64url(encoder.encode(JSON.stringify({ uid: session.uid, token: session.token })))
  const signature = await hmac(env, 'session:' + payload)
  return `${COOKIE_NAME}=v1.${payload}.${signature}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`
}

async function readSession(request, env) {
  const header = request.headers.get('Authorization') || ''
  const bearer = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim() || ''
  if (bearer) {
    const uid = await verifyFirebaseIdToken(bearer, env)
    return uid ? { uid, token: bearer, fresh: true } : null
  }

  const raw = cookieValue(request, COOKIE_NAME)
  const parts = raw.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  const payload = parts[1]
  const expected = await hmac(env, 'session:' + payload)
  if (!sameString(parts[2], expected)) return null

  let data
  try {
    data = JSON.parse(decoder.decode(fromBase64url(payload)))
  } catch {
    return null
  }
  if (typeof data?.uid !== 'string' || typeof data?.token !== 'string') return null
  const uid = await verifyFirebaseIdToken(data.token, env)
  if (!uid || uid !== data.uid) return null
  return { uid, token: data.token, fresh: false }
}

function partyConfig(env) {
  const raw = typeof env.CHIRP_PARTY_KEY === 'string' ? env.CHIRP_PARTY_KEY : ''
  const key = raw.trim().replace(/^['"]|['"]$/g, '').trim()
  if (!/^cpg_[A-Za-z0-9_-]{16,}$/.test(key)) return null
  const rawOrigin = typeof env.CHIRP_PARTY_ORIGIN === 'string' ? env.CHIRP_PARTY_ORIGIN.trim() : ''
  const origin = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/.test(rawOrigin)
    ? rawOrigin
    : 'https://chirp0.com'
  return { key, origin }
}

export async function onRequest(context) {
  const { request } = context
  const url = new URL(request.url)
  if (!handlesParty(url.pathname)) return context.next()

  // Static kit assets carry no data; serve them even before sign-in.
  if (
    request.method === 'GET' &&
    (url.pathname === '/party-games/widget.js' || url.pathname === '/party-games/party-games.css')
  ) {
    return context.env.ASSETS.fetch(request)
  }

  // /party-games is a page in the Plutonium desktop. Let the SPA open it.
  if (
    request.method === 'GET' &&
    (url.pathname === '/party-games' || url.pathname === '/party-games/') &&
    (request.headers.get('Accept') || '').includes('text/html')
  ) {
    return context.env.ASSETS.fetch(new Request(new URL('/', url), { method: 'GET', headers: { Accept: 'text/html' } }))
  }

  const config = partyConfig(context.env)
  if (!config) {
    console.error('CHIRP_PARTY_KEY is missing or invalid for this deployment.')
    return privateJson({ error: 'Game server key is not set for this deployment.' }, 503)
  }
  const partyEnv = Object.assign(Object.create(context.env), {
    CHIRP_PARTY_KEY: config.key,
    CHIRP_PARTY_ORIGIN: config.origin,
  })

  const session = await readSession(request, partyEnv)
  if (!session) return privateJson({ error: 'Sign in first.' }, 401)

  const csrf = await hmac(partyEnv, 'csrf:' + session.uid + ':' + session.token.slice(-32))
  let response
  try {
    response = await gameServer(request, partyEnv, {
      playerId: session.uid,
      csrf,
      files: partyEnv.ASSETS,
    })
  } catch {
    console.error('Party upstream request failed.')
    return privateJson({ error: 'Party unavailable. Refresh and try again.' }, 503)
  }
  if (!response) return context.next()

  if (session.fresh && request.method === 'GET' && url.pathname === '/party-games/directory' && response.ok) {
    const headers = new Headers(response.headers)
    headers.append('Set-Cookie', await sessionCookie(session, partyEnv))
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
  return response
}
