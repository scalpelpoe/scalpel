/**
 * Storage for large text blobs in the background (the tier dataset, 2.8 MB for PoE1). Never
 * `storage.local`: every write there is broadcast to each content script's `onChanged`
 * listener, which would deserialize the whole blob in every open trade tab (I4).
 */
export interface BlobStore {
  get(key: string): Promise<string | null>
  /** Stores `text` under `key` and drops every other entry whose key starts with `prefix` (older versions). */
  put(key: string, text: string, prefix: string): Promise<void>
}

/** Cache API entries need an http(s) URL; this one never resolves and is never fetched. */
const URL_BASE = 'https://scalpel-trade.invalid/'

const keyOf = (url: string): string => {
  try {
    return new URL(url).pathname.slice(1)
  } catch {
    return ''
  }
}

/** The Cache API store, or null where the context has none (the caller then keeps blobs in memory only). */
export function createCacheBlobStore(
  name: string,
  storage: CacheStorage | undefined = (globalThis as { caches?: CacheStorage }).caches,
): BlobStore | null {
  if (!storage || typeof storage.open !== 'function') return null
  const open = () => storage.open(name)
  return {
    async get(key) {
      const hit = await (await open()).match(URL_BASE + key)
      return hit ? hit.text() : null
    },
    async put(key, text, prefix) {
      const cache = await open()
      await cache.put(URL_BASE + key, new Response(text, { headers: { 'content-type': 'application/json' } }))
      for (const req of await cache.keys()) {
        const k = keyOf(req.url)
        if (k !== key && k.startsWith(prefix)) await cache.delete(req)
      }
    },
  }
}

/** In-memory BlobStore (tests). */
export function createMemoryBlobStore(): BlobStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    async get(key) {
      return data.get(key) ?? null
    },
    async put(key, text, prefix) {
      for (const k of [...data.keys()]) if (k !== key && k.startsWith(prefix)) data.delete(k)
      data.set(key, text)
    },
  }
}
