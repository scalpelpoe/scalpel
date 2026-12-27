import { t } from '../messages'
import type { HistoryEntry, HistoryState } from '../history/store'
import { type Game, parseTradeLocation } from '../site/location'
import { UNTITLED_SEARCH } from '../site/search-title'
import type { TapMessage } from '../tap/messages'

type SearchMessage = Extract<TapMessage, { kind: 'search' }>

export interface SearchLogDeps {
  getHistory(): Pick<HistoryState, 'log' | 'ready' | 'readOnly'>
  /** Resolves once the history store has hydrated (or failed to). */
  ready: Promise<unknown>
  getUrl(): string
  /** The recommended title for the search on screen. */
  title(game: Game): string
  /** The mods the search on screen asks for. */
  mods?(game: Game, query: unknown): string[]
  newId?: () => string
  now?: () => string
}

/**
 * Turns a tapped search into a history entry. The search response id is the slug the page
 * is about to navigate to, so it is the entry's slug, whatever the URL says right now.
 * Title and time are taken at capture time; the write waits for hydrate.
 */
export function createSearchLogger(deps: SearchLogDeps): (msg: SearchMessage) => void {
  const newId = deps.newId ?? (() => crypto.randomUUID())
  const now = deps.now ?? (() => new Date().toISOString())
  return (msg) => {
    const loc = parseTradeLocation(deps.getUrl())
    if (!loc || !msg.response.id) return
    const query = (msg.request as { query?: unknown } | null)?.query ?? null
    const title = deps.title(loc.game)
    const mods = deps.mods?.(loc.game, query) ?? []
    const entry: HistoryEntry = {
      id: newId(),
      title: mods.length > 0 && title === UNTITLED_SEARCH ? t('search_any_item') : title,
      ...(mods.length > 0 ? { mods } : {}),
      location: { ...loc, type: 'search', slug: msg.response.id, live: false },
      query,
      createdAt: now(),
    }
    void deps.ready.then(() => {
      const h = deps.getHistory()
      if (!h.ready || h.readOnly) return
      try {
        h.log(entry)
      } catch {
        // storage trouble shows in the sidebar's banner
      }
    })
  }
}
