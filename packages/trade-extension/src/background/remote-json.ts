import type { Game } from '../site/location'
import type { KeyValueStore } from '../storage/kv'
import type { BlobStore } from './blob-store'

/**
 * A per-game JSON file from the repo, behind a hash manifest `{schemaVersion, perGameHash}`, for
 * the files too big for a bundle or a content script (tier data, mod pools).
 *
 * Storage (I4): the raw file lives in the blob store (Cache API), keyed by game and hash; kv
 * holds only `{hash, fetchedAt, schemaVersion}`. Without a blob store the parsed copy stays in
 * memory only.
 */
export interface RemoteDeps {
  fetchJson(url: string): Promise<unknown>
  fetchText(url: string): Promise<string>
  kv: KeyValueStore
  /** Where the raw file is kept between service-worker runs; null keeps it in memory only. */
  blobs: BlobStore | null
  now(): number
}

export interface RemoteJsonOptions<T> {
  /** Prefix of the kv and blob keys. */
  name: string
  manifestUrl: string
  fileUrl(game: Game): string
  /** The manifest, and a cached copy, must be of this version. */
  schemaVersion: number
  isValid(v: unknown): v is T
  deps: RemoteDeps
}

export interface RemoteJson<T> {
  /** Memory, then the blob cache, then the remote file. Null when nothing valid is available. Never throws. */
  get(game: Game): Promise<T | null>
}

export const REMOTE_TTL_MS = 6 * 60 * 60 * 1000
/** After a failed refresh nothing is fetched again for this long (stale data keeps serving). */
export const REMOTE_FAILURE_BACKOFF_MS = 30 * 60 * 1000

interface Meta {
  hash: string
  fetchedAt: number
  schemaVersion: number
}

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function createRemoteJson<T>(opts: RemoteJsonOptions<T>): RemoteJson<T> {
  const { name, schemaVersion, isValid, deps } = opts
  type Entry = Meta & { data: T }

  const metaKey = (g: Game) => `${name}:meta:${g}`
  const failureKey = (g: Game) => `${name}:failure:${g}`
  const blobPrefix = (g: Game) => `${name}/${g}/`
  const blobKey = (g: Game, hash: string) => `${blobPrefix(g)}${hash}`

  /** The parsed copies (one set per service worker). */
  const memory = new Map<Game, Entry>()
  const inFlight = new Map<Game, Promise<T | null>>()

  const fresh = (e: Meta) => {
    const age = deps.now() - e.fetchedAt
    return age >= 0 && age < REMOTE_TTL_MS
  }

  const isMeta = (v: unknown): v is Meta =>
    isObj(v) &&
    typeof v.hash === 'string' &&
    /^[0-9a-f]{64}$/i.test(v.hash) &&
    typeof v.fetchedAt === 'number' &&
    Number.isFinite(v.fetchedAt) &&
    v.schemaVersion === schemaVersion

  async function readCached(game: Game): Promise<Entry | null> {
    if (!deps.blobs) return null
    try {
      const meta = await deps.kv.get<unknown>(metaKey(game))
      if (!isMeta(meta)) return null
      const text = await deps.blobs.get(blobKey(game, meta.hash))
      if (text === null) return null
      const data: unknown = JSON.parse(text)
      return isValid(data) ? { ...meta, data } : null
    } catch {
      return null
    }
  }

  async function load(game: Game): Promise<T | null> {
    let cached = memory.get(game) ?? null
    if (!cached) {
      cached = await readCached(game)
      if (cached) memory.set(game, cached)
    }
    if (cached && fresh(cached)) return cached.data

    try {
      const f = await deps.kv.get<{ failedAt?: number }>(failureKey(game))
      const since = typeof f?.failedAt === 'number' ? deps.now() - f.failedAt : -1
      if (since >= 0 && since < REMOTE_FAILURE_BACKOFF_MS) return cached?.data ?? null
    } catch {
      // ignore
    }

    try {
      const manifest = await deps.fetchJson(opts.manifestUrl)
      if (!isObj(manifest) || manifest.schemaVersion !== schemaVersion || !isObj(manifest.perGameHash))
        throw new Error(`${name} manifest rejected`)
      const hash = manifest.perGameHash[game]
      if (typeof hash !== 'string' || !hash) throw new Error(`${name} manifest has no hash for game`)
      if (cached && cached.hash === hash) {
        // Unchanged upstream: renew the TTL without downloading the file again.
        const renewed: Entry = { ...cached, fetchedAt: deps.now() }
        memory.set(game, renewed)
        const meta: Meta = { hash, fetchedAt: renewed.fetchedAt, schemaVersion }
        await deps.kv.set(metaKey(game), meta).catch(() => {})
        return renewed.data
      }
      const text = await deps.fetchText(opts.fileUrl(game))
      if ((await sha256Hex(text)) !== hash) throw new Error(`${name} data hash mismatch`)
      const data: unknown = JSON.parse(text)
      if (!isValid(data)) throw new Error(`${name} data schema mismatch`)
      const meta: Meta = { hash, fetchedAt: deps.now(), schemaVersion }
      memory.set(game, { ...meta, data })
      try {
        // The file first, so a meta record never points at a blob that is not there.
        if (deps.blobs) await deps.blobs.put(blobKey(game, hash), text, blobPrefix(game))
        await deps.kv.set(metaKey(game), meta)
      } catch {
        // A storage failure must not discard data we already hold in memory.
      }
      return data
    } catch {
      try {
        await deps.kv.set(failureKey(game), { failedAt: deps.now() })
      } catch {
        // ignore
      }
      return cached?.data ?? null
    }
  }

  return {
    get(game) {
      const mem = memory.get(game)
      if (mem && fresh(mem)) return Promise.resolve(mem.data)
      const pending = inFlight.get(game)
      if (pending) return pending
      const p = load(game)
        .catch(() => null)
        .finally(() => inFlight.delete(game))
      inFlight.set(game, p)
      return p
    },
  }
}
