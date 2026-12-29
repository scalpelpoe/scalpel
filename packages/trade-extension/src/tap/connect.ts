import { normalizeListing, type RawListing } from '../listings/normalize'
import type { ListingStore } from '../listings/store'
import { MAX_SEARCH_IDS, type SyncMessage, TAP_SOURCE, type TapMessage } from './messages'

const isRawListing = (r: unknown): r is RawListing => {
  if (typeof r !== 'object' || r === null) return false
  const o = r as { id?: unknown; listing?: { account?: { name?: unknown } }; item?: unknown }
  return (
    typeof o.id === 'string' &&
    typeof o.listing?.account?.name === 'string' &&
    typeof o.item === 'object' &&
    o.item !== null
  )
}

const stringIds = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((i): i is string => typeof i === 'string').slice(0, MAX_SEARCH_IDS) : []

/** Asks the tap for the live socket that is open now, if any. It answers with a `live` message. */
export function askForLiveSocket(win: Window): void {
  try {
    win.postMessage({ source: TAP_SOURCE, kind: 'sync' } satisfies SyncMessage, win.location.origin)
  } catch {
    // the live socket is then only seen when it opens
  }
}

/** Isolated-world side of the tap: validates tap messages, normalizes, stores. Returns a disconnect function. */
export function connectTap(
  win: Window,
  store: ListingStore,
  onSearch?: (msg: Extract<TapMessage, { kind: 'search' }>) => void,
  onRoute?: (url: string) => void,
  onLive?: (url: string, resultIds: string[], request: object | null) => void,
  /** The site got listings, or a 429 with the seconds to wait. */
  onAnswer?: (wait: number | null) => void,
): () => void {
  const onMessage = (event: MessageEvent) => {
    if (event.source !== win) return
    const data = event.data as {
      source?: unknown
      kind?: unknown
      url?: unknown
      response?: { result?: unknown; id?: unknown }
      results?: unknown
      request?: unknown
      wait?: unknown
    } | null
    if (typeof data !== 'object' || data === null || data.source !== TAP_SOURCE) return
    if (data.kind === 'search') {
      const ids = data.response?.result
      if (typeof data.response?.id !== 'string' || !Array.isArray(ids)) return
      store.retainOnly(stringIds(ids))
      try {
        onSearch?.(data as Extract<TapMessage, { kind: 'search' }>)
      } catch {
        // a bad subscriber must not break the tap
      }
      return
    }
    if (data.kind === 'route') {
      if (typeof data.url !== 'string') return
      try {
        onRoute?.(data.url)
      } catch {
        // ignore
      }
      return
    }
    if (data.kind === 'live') {
      if (typeof data.url !== 'string') return
      try {
        const { request } = data
        const valid = typeof request === 'object' && !Array.isArray(request) ? request : null
        onLive?.(data.url, stringIds(data.results), valid)
      } catch {
        // ignore
      }
      return
    }
    if (data.kind === 'limited') {
      if (typeof data.wait === 'number' && data.wait > 0) onAnswer?.(data.wait)
      return
    }
    if (data.kind !== 'fetch') return
    const result = data.response?.result
    if (!Array.isArray(result)) return
    onAnswer?.(null)
    const listings = []
    const items = new Map<string, object>()
    for (const r of result) {
      try {
        if (!isRawListing(r)) continue
        listings.push(normalizeListing(r))
        if (typeof r.item.extended?.text !== 'string') items.set(r.id, r.item)
      } catch {
        // skip the one bad result
      }
    }
    store.put(listings, items)
  }
  win.addEventListener('message', onMessage)
  if (onLive) askForLiveSocket(win)
  return () => win.removeEventListener('message', onMessage)
}
