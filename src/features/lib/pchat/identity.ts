/**
 * pChat key bootstrap. A handle claim creates the account record, then this
 * fills in the encryption keys and a local vault whose passphrase is saved
 * with the account so chat opens without a passphrase prompt.
 */

import {
  createIdentity,
  importIdentity,
  unwrapVault,
  wrapVault,
} from '@/features/lib/pchat/crypto'
import {
  loadAccount,
  loadVault,
  publishKeys,
  saveVault,
  type Account,
} from '@/features/lib/pchat/api'

function randomPassphrase() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Makes sure the account has a usable pChat identity. Safe to call on every
 * page load: it only creates keys when none exist, and never unwraps an
 * existing vault unless the public account is missing its keys.
 */
const inflight = new Map<string, Promise<Account | null>>()

export function ensureChatIdentity(uid: string): Promise<Account | null> {
  const existing = inflight.get(uid)
  if (existing) return existing
  const promise = ensureChatIdentityOnce(uid).finally(() => {
    if (inflight.get(uid) === promise) inflight.delete(uid)
  })
  inflight.set(uid, promise)
  return promise
}

async function ensureChatIdentityOnce(uid: string): Promise<Account | null> {
  const account = await loadAccount(uid)
  if (!account) return null

  const vault = await loadVault(uid)
  if (!vault) {
    if (account.encPub && account.sigPub) return account

    const passphrase = randomPassphrase()
    const { identity, json } = await createIdentity(uid)
    const wrapped = await wrapVault(uid, passphrase, json)
    await saveVault(uid, wrapped as unknown as Record<string, unknown>)
    await publishKeys(uid, account, identity)
    return (await loadAccount(uid)) ?? account
  }

  if (account.encPub && account.sigPub) return account

  // A vault exists but the public keys are missing. If the saved passphrase is
  // there, publish the keys again without asking the user.
  if (typeof vault.pass === 'string' && vault.pass) {
    try {
      const parsed = await unwrapVault(uid, vault.pass, vault as never)
      const identity = await importIdentity(parsed)
      await publishKeys(uid, account, identity)
      return (await loadAccount(uid)) ?? account
    } catch {
      return account
    }
  }

  return account
}
