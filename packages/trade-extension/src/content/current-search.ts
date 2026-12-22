import { decodeQuerySlug, isQuerySlug } from '../site/slug'

/** For a route with no query slug, a tap query this recent is still considered current. */
export const TAP_WINDOW_MS = 5000

export interface CurrentSearch {
  get(): unknown | null
  /** The query, only when it belongs to the search at this slug. `get` may still hold the one before. */
  queryOf(slug: string): unknown | null
  onChange(cb: () => void): () => void
  /** The page's own search request body query; `id` is the server's search id (== the URL slug). */
  setFromTap(query: unknown | null, id?: string | null): void
  /** Keeps the tap query only when its id is this slug; otherwise decodes the slug. */
  routeChanged(slug: string | null): Promise<void>
  /** The last tap search: a counter that grows with every one, and its server id (null when it had none). */
  lastTap(): { seq: number; id: string | null }
}

export function createCurrentSearch(now: () => number = Date.now): CurrentSearch {
  let query: unknown | null = null
  /** The slug `query` belongs to: the tapped search's id, or the slug it was decoded from. */
  let querySlug: string | null = null
  let tapId: string | null = null
  let lastTapAt = Number.NEGATIVE_INFINITY
  let seq = 0
  const listeners = new Set<() => void>()
  const set = (q: unknown | null) => {
    if (q === query) return
    query = q
    for (const cb of [...listeners]) {
      try {
        cb()
      } catch {
        // one bad listener must not starve the others
      }
    }
  }
  return {
    get: () => query,
    queryOf: (slug) => (slug === querySlug ? query : null),
    lastTap: () => ({ seq, id: tapId }),
    onChange(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },
    setFromTap(q, id = null) {
      seq++
      lastTapAt = now()
      tapId = id
      querySlug = id
      set(q)
    },
    async routeChanged(slug) {
      if (slug && tapId === slug) return
      if (slug && isQuerySlug(slug)) {
        const mine = seq
        const decoded = await decodeQuerySlug(slug)
        if (mine !== seq) return // a tap query arrived while decoding
        querySlug = slug
        set(decoded)
        return
      }
      // Not a query slug (home, short id): trust a very recent tap, else no known query.
      if (now() - lastTapAt < TAP_WINDOW_MS) return
      set(null)
    },
  }
}
