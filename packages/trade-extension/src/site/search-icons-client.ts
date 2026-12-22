import type { Game } from './location'

// React-free and tiny: the sidebar and the background both import this.

/** What a saved search tells us about its item. */
export interface SearchIconRequest {
  game: Game
  title: string
  slug: string
  query: unknown | null
}

/** Content -> background: item art URLs for these searches, in order; null where nothing fits. */
export interface SearchIconsMessage {
  type: 'searchIcons'
  searches: SearchIconRequest[]
}

const isRequest = (v: unknown): v is SearchIconRequest => {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Record<string, unknown>
  return (r.game === 'poe1' || r.game === 'poe2') && typeof r.title === 'string' && typeof r.slug === 'string'
}

export const isSearchIcons = (m: unknown): m is SearchIconsMessage => {
  if (typeof m !== 'object' || m === null) return false
  const r = m as Record<string, unknown>
  return r.type === 'searchIcons' && Array.isArray(r.searches) && r.searches.every(isRequest)
}

/** Item art lives on GGG's CDN, which the trade site itself loads from. */
const isArtUrl = (v: unknown): v is string => typeof v === 'string' && v.startsWith('https://web.poecdn.com/')

const keyOf = (s: SearchIconRequest) => JSON.stringify([s.game, s.title, s.slug])

/** The art URL (null: none fits) at once when it is known, else a promise for it. */
export type SearchIconLookup = (s: SearchIconRequest) => string | null | Promise<string | null>

/** Remembers answers, and sends everything asked in one tick (a folder's rows) as a single message. */
export function createSearchIconLookup(send: (m: SearchIconsMessage) => Promise<unknown>): SearchIconLookup {
  const known = new Map<string, string | null>()
  const waiting = new Map<string, Promise<string | null>>()
  let batch: { searches: SearchIconRequest[]; reply: Promise<unknown> } | null = null

  const enqueue = (s: SearchIconRequest): Promise<string | null> => {
    if (!batch) {
      const searches: SearchIconRequest[] = []
      batch = {
        searches,
        reply: Promise.resolve().then(() => {
          batch = null
          return send({ type: 'searchIcons', searches })
        }),
      }
    }
    const at = batch.searches.push(s) - 1
    return batch.reply.then((r) => {
      const url = Array.isArray(r) ? r[at] : undefined
      return isArtUrl(url) ? url : null
    })
  }

  return (s) => {
    const key = keyOf(s)
    const hit = known.get(key)
    if (hit !== undefined) return hit
    const pending = waiting.get(key)
    if (pending) return pending
    const p = enqueue(s).then(
      (url) => {
        known.set(key, url)
        waiting.delete(key)
        return url
      },
      () => {
        // Not remembered, so the next look tries again.
        waiting.delete(key)
        return null
      },
    )
    waiting.set(key, p)
    return p
  }
}
