/* IndexedDB storage for Wallpaper Engine wallpapers (metadata + image bytes).

   Every installed wallpaper is saved here. The cloud only keeps a small
   reference (id, title, URLs); the image itself is downloaded again when it is
   missing on this device. */

export type WallpaperRef = {
  id: string
  wallhavenId: string
  title: string
  preview: string
  full: string
  resolution: string
  quality: string
  size: string
  type: string
}

const DB_NAME = 'plu-wallpaper-engine'
const DB_VERSION = 1
const ITEMS_STORE = 'items'
const BLOBS_STORE = 'blobs'
const META_STORE = 'meta'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(ITEMS_STORE)) db.createObjectStore(ITEMS_STORE, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(BLOBS_STORE)) db.createObjectStore(BLOBS_STORE)
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'))
  })
  return dbPromise
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

async function withStore<T>(store: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  const tx = db.transaction(store, mode)
  const result = reqToPromise(fn(tx.objectStore(store)))
  return result
}

export async function dbPutItem(item: WallpaperRef): Promise<void> {
  await withStore(ITEMS_STORE, 'readwrite', (store) => store.put(item))
}

export async function dbGetItem(id: string): Promise<WallpaperRef | null> {
  try {
    const value = await withStore<WallpaperRef | undefined>(ITEMS_STORE, 'readonly', (store) => store.get(id))
    return value ?? null
  } catch {
    return null
  }
}

export async function dbGetItems(): Promise<WallpaperRef[]> {
  try {
    const rows = await withStore<WallpaperRef[]>(ITEMS_STORE, 'readonly', (store) => store.getAll())
    return Array.isArray(rows) ? rows.filter((row) => row && typeof row.id === 'string') : []
  } catch {
    return []
  }
}

export async function dbDeleteItem(id: string): Promise<void> {
  try {
    await withStore(ITEMS_STORE, 'readwrite', (store) => store.delete(id))
  } catch {
  }
}

export async function dbPutBlob(id: string, blob: Blob): Promise<void> {
  await withStore(BLOBS_STORE, 'readwrite', (store) => store.put(blob, id))
}

export async function dbGetBlob(id: string): Promise<Blob | null> {
  try {
    const value = await withStore<Blob | undefined>(BLOBS_STORE, 'readonly', (store) => store.get(id))
    return value instanceof Blob ? value : null
  } catch {
    return null
  }
}

export async function dbDeleteBlob(id: string): Promise<void> {
  try {
    await withStore(BLOBS_STORE, 'readwrite', (store) => store.delete(id))
  } catch {
  }
}

export async function dbGetMeta<T = unknown>(key: string): Promise<T | null> {
  try {
    const value = await withStore<T | undefined>(META_STORE, 'readonly', (store) => store.get(key))
    return value === undefined ? null : value
  } catch {
    return null
  }
}

export async function dbSetMeta(key: string, value: unknown): Promise<void> {
  try {
    await withStore(META_STORE, 'readwrite', (store) => store.put(value, key))
  } catch {
  }
}

export async function dbDeleteMeta(key: string): Promise<void> {
  try {
    await withStore(META_STORE, 'readwrite', (store) => store.delete(key))
  } catch {
  }
}
