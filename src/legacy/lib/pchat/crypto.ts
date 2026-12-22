/**
 * pChat v1 crypto.
 *
 * Identity: P-256 ECDH for key agreement, P-256 ECDSA for signatures.
 * Message key: HKDF-SHA256 over the ECDH secret, info `pchat/v1|<conv>|<target>`.
 * Message body: AES-256-GCM, AAD `pchat/v1|<conv>|<from>|<at>`.
 * Vault: PBKDF2-SHA256 (600k) + AES-256-GCM, AAD `pchat/v1|vault|<uid>`.
 *
 * Nothing here touches storage; callers decide where a vault document lives.
 */

const enc = new TextEncoder()
const dec = new TextDecoder()
const subtle = crypto.subtle

export const PBKDF2_ITERATIONS = 600000

export type PublicKey = { x: string; y: string }

export type IdentityJson = {
  v: 1
  uid: string
  enc: { x: string; y: string; d: string }
  encPub: PublicKey
  sig: { x: string; y: string; d: string }
  sigPub: PublicKey
  createdAt: number
}

export type Identity = {
  encPrivate: CryptoKey
  sigPrivate: CryptoKey
  encPub: PublicKey
  sigPub: PublicKey
}

export type VaultDoc = {
  id?: string
  v: number
  kdf: string
  iterations: number
  salt: string
  iv: string
  ct: string
  /** Saved passphrase, so pChat reopens on any signed-in device. */
  pass?: string
  updatedAt?: number
}

export type Sealed = { iv: string; ct: string }

/** WebCrypto typings require ArrayBuffer-backed views; ours always are. */
const bytes = (value: Uint8Array): BufferSource => value as unknown as BufferSource

export function bytesToB64u(input: Uint8Array): string {
  let binary = ''
  for (const byte of input) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function b64uToBytes(value: string): Uint8Array {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export function bufferToB64u(buffer: ArrayBuffer): string {
  return bytesToB64u(new Uint8Array(buffer))
}

export function b64uToBuffer(value: string): ArrayBuffer {
  const view = b64uToBytes(value)
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
}

export function sameKey(a?: PublicKey | null, b?: PublicKey | null): boolean {
  return Boolean(a && b && a.x === b.x && a.y === b.y)
}

async function pbkdf2Key(passphrase: string, salt: Uint8Array, iterations: number) {
  const base = await subtle.importKey('raw', enc.encode(passphrase.normalize('NFC')), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: bytes(salt), iterations, hash: 'SHA-256' },
    base,
    256,
  )
  return subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function createIdentity(uid: string): Promise<{ identity: Identity; json: IdentityJson }> {
  const ecdh = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const ecdsa = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const encJwk = await subtle.exportKey('jwk', ecdh.privateKey)
  const sigJwk = await subtle.exportKey('jwk', ecdsa.privateKey)

  const encPub = { x: String(encJwk.x), y: String(encJwk.y) }
  const sigPub = { x: String(sigJwk.x), y: String(sigJwk.y) }

  return {
    identity: { encPrivate: ecdh.privateKey, sigPrivate: ecdsa.privateKey, encPub, sigPub },
    json: {
      v: 1,
      uid,
      enc: { ...encPub, d: String(encJwk.d) },
      encPub,
      sig: { ...sigPub, d: String(sigJwk.d) },
      sigPub,
      createdAt: Date.now(),
    },
  }
}

export async function importIdentity(json: IdentityJson): Promise<Identity> {
  const encPrivate = await subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: json.enc.x, y: json.enc.y, d: json.enc.d },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits'],
  )
  const sigPrivate = await subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: json.sig.x, y: json.sig.y, d: json.sig.d },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  return { encPrivate, sigPrivate, encPub: json.encPub, sigPub: json.sigPub }
}

export async function wrapVault(uid: string, passphrase: string, json: IdentityJson): Promise<VaultDoc> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await pbkdf2Key(passphrase, salt, PBKDF2_ITERATIONS)
  const aad = enc.encode(`pchat/v1|vault|${uid}`)
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: bytes(aad) },
    key,
    bytes(enc.encode(JSON.stringify(json))),
  )

  return {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToB64u(salt),
    iv: bytesToB64u(iv),
    ct: bufferToB64u(ct),
    pass: passphrase,
    updatedAt: Date.now(),
  }
}

export async function unwrapVault(uid: string, passphrase: string, vault: VaultDoc): Promise<IdentityJson> {
  const salt = b64uToBytes(vault.salt)
  const key = await pbkdf2Key(passphrase, salt, Number(vault.iterations) || PBKDF2_ITERATIONS)
  const aad = enc.encode(`pchat/v1|vault|${uid}`)
  const plain = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes(b64uToBytes(vault.iv)),
      additionalData: bytes(aad),
    },
    key,
    bytes(b64uToBytes(vault.ct)),
  )
  return JSON.parse(dec.decode(plain)) as IdentityJson
}

async function importPublic(pub: PublicKey) {
  return subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
}

async function importVerifyKey(pub: PublicKey) {
  return subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  )
}

export async function conversationKey(
  privateKey: CryptoKey,
  peerEncPub: PublicKey,
  convId: string,
  targetUid: string,
) {
  const publicKey = await importPublic(peerEncPub)
  const bits = await subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256)
  const hkdf = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey'])
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: bytes(new Uint8Array(0)),
      info: bytes(enc.encode(`pchat/v1|${convId}|${targetUid}`)),
    },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export function identityLine(uid: string, identity: { encPub: PublicKey; sigPub: PublicKey }): string {
  return [uid, identity.encPub.x, identity.encPub.y, identity.sigPub.x, identity.sigPub.y].join(',')
}

export function signaturePayload(
  convId: string,
  from: string,
  messageId: string,
  at: number,
  peer: { uid: string; encPub: PublicKey; sigPub: PublicKey },
  self: { uid: string; encPub: PublicKey; sigPub: PublicKey },
  editedAt = 0,
): string {
  return [
    'pchat/v1',
    convId,
    from,
    messageId,
    String(at),
    identityLine(peer.uid, peer),
    identityLine(self.uid, self),
    // Only appended for edited messages, so untouched payloads stay identical.
    ...(editedAt ? [`edited:${editedAt}`] : []),
  ].join('\n')
}

export async function sealBlob(
  key: CryptoKey,
  convId: string,
  from: string,
  at: number,
  text: string,
): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const aad = enc.encode(`pchat/v1|${convId}|${from}|${at}`)
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: bytes(aad) },
    key,
    bytes(enc.encode(text)),
  )
  return { iv: bytesToB64u(iv), ct: bufferToB64u(ct) }
}

export async function openBlob(
  key: CryptoKey,
  convId: string,
  from: string,
  at: number,
  blob: Sealed,
): Promise<string> {
  const aad = enc.encode(`pchat/v1|${convId}|${from}|${at}`)
  const plain = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes(b64uToBytes(blob.iv)),
      additionalData: bytes(aad),
    },
    key,
    bytes(b64uToBytes(blob.ct)),
  )
  return dec.decode(plain)
}

export async function signPayload(privateKey: CryptoKey, payload: string): Promise<string> {
  const sig = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    bytes(enc.encode(payload)),
  )
  return bufferToB64u(sig)
}

export async function verifyPayload(sigPub: PublicKey, sig: string, payload: string): Promise<boolean> {
  try {
    const key = await importVerifyKey(sigPub)
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      bytes(b64uToBytes(sig)),
      bytes(enc.encode(payload)),
    )
  } catch {
    return false
  }
}

export async function safetyNumber(
  myUid: string,
  mine: { encPub: PublicKey; sigPub: PublicKey },
  peerUid: string,
  peer: { encPub: PublicKey; sigPub: PublicKey },
): Promise<string> {
  const mineLine = identityLine(myUid, mine)
  const peerLine = identityLine(peerUid, peer)
  const ordered = [myUid, peerUid].sort()[0] === myUid ? [mineLine, peerLine] : [peerLine, mineLine]
  const digest = new Uint8Array(
    await subtle.digest('SHA-256', bytes(enc.encode(`pchat/v1|safety|${ordered.join('|')}`))),
  )
  const hex = Array.from(digest)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24)
    .toUpperCase()
  return hex.match(/.{4}/g)?.join(' ') ?? hex
}
