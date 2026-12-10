/*
 * Our own copy of each installed extension package.
 *
 * Sapphire unpacks a .crx into single files, which is right for running it but
 * useless for moving it to another device. We keep the original bytes here, so
 * the settings list works before any proxy boots, and cloud sync has something
 * whole to upload.
 */
export type StoredExtension = {
  id: string
  name: string
  version: string
  filename: string
  bytes: ArrayBuffer
  installedAt: number
  /** Off extensions keep their files but do not load into Sapphire. */
  enabled?: boolean
}

const DB_NAME = 'plu_extensions'
const STORE = 'packages'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
  return dbPromise
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const request = work(tx.objectStore(STORE))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function listStored(): Promise<StoredExtension[]> {
  try {
    const all = await run<StoredExtension[]>('readonly', (store) => store.getAll() as IDBRequest<StoredExtension[]>)
    return all.sort((a, b) => b.installedAt - a.installedAt)
  } catch {
    return []
  }
}

export async function readStored(id: string): Promise<StoredExtension | undefined> {
  try {
    return await run<StoredExtension | undefined>('readonly', (store) => store.get(id) as IDBRequest<StoredExtension | undefined>)
  } catch {
    return undefined
  }
}

export async function saveStored(entry: StoredExtension): Promise<void> {
  await run('readwrite', (store) => store.put(entry))
}

export async function deleteStored(id: string): Promise<void> {
  try {
    await run('readwrite', (store) => store.delete(id))
  } catch {
  }
}
