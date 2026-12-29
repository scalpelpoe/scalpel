import type { RawListing } from '../listings/normalize'

export const TAP_SOURCE = 'scalpel-trade-tap' as const

/** Most result ids of one search the tap passes on. */
export const MAX_SEARCH_IDS = 1000

export type TapMessage =
  | {
      source: typeof TAP_SOURCE
      kind: 'search'
      url: string
      request: unknown
      response: { id: string; total: number; result: string[] }
    }
  | { source: typeof TAP_SOURCE; kind: 'fetch'; url: string; response: { result: RawListing[] } }
  /** The site asked for listings too often (429) and has to wait this many seconds. */
  | { source: typeof TAP_SOURCE; kind: 'limited'; wait: number }
  | { source: typeof TAP_SOURCE; kind: 'route'; url: string }
  /** A live-search socket is open. `results` and `request` are its search's, when the tap saw that search. */
  | { source: typeof TAP_SOURCE; kind: 'live'; url: string; results: string[]; request: unknown }

/** Content script -> tap: "is a live socket open?" It starts later than the page, so it may have missed that. */
export interface SyncMessage {
  source: typeof TAP_SOURCE
  kind: 'sync'
}

/** The game path and slug in a live socket's address: `/api/trade/live/<league>/<slug>`, or trade2 with a realm. */
export function parseLivePath(path: string): { trade2: boolean; slug: string } | null {
  const m = /^\/api\/trade(2?)\/live\/.+\/([^/]+)\/?$/.exec(path)
  try {
    return m && { trade2: m[1] === '2', slug: decodeURIComponent(m[2]) }
  } catch {
    return null
  }
}

export type RouteTapMessage = { source: typeof TAP_SOURCE; kind: 'route'; url: string }

export type FetchTapMessage = Extract<TapMessage, { kind: 'fetch' }>
