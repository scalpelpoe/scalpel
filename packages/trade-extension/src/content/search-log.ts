import { t } from '../messages'
import type { HistoryEntry } from '../history/types'
import { type Game, parseTradeLocation } from '../site/location'
import { UNTITLED_SEARCH } from '../site/search-title'
import type { TapMessage } from '../tap/messages'

type SearchMessage = Extract<TapMessage, { kind: 'search' }>

export interface SearchLogDeps {
  log(entry: HistoryEntry): void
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
    deps.log({
      id: newId(),
      title: mods.length > 0 && title === UNTITLED_SEARCH ? t('search_any_item') : title,
      ...(mods.length > 0 ? { mods } : {}),
      location: { ...loc, type: 'search', slug: msg.response.id, live: false },
      query,
      createdAt: now(),
    })
  }
}
