import type { TradeLocation } from '../site/location'
import type { KeyValueStore } from '../storage/kv'
import { KEYS, normalizeBookmarks } from '../storage/schema'

/**
 * The query to show in place of a dead legacy search, from the bookmark that holds it: its saved
 * query, else one rebuilt from its title. Read straight from storage, since the content script has
 * no bookmarks store and only ever needs this on a dead page.
 */
export async function queryForDeadSearch(
  kv: KeyValueStore,
  loc: TradeLocation,
  rebuild: (game: TradeLocation['game'], title: string) => Promise<unknown>,
): Promise<unknown | null> {
  const raw = await kv.get<{ data?: unknown }>(KEYS.bookmarks)
  const { trades } = normalizeBookmarks(raw?.data).value
  const saved = trades.filter((t) => t.slug === loc.slug && t.game === loc.game && t.type === loc.type)
  const withQuery = saved.find((t) => t.query != null)
  if (withQuery) return withQuery.query
  for (const t of saved) {
    const query = await rebuild(t.game, t.title)
    if (query != null) return query
  }
  return null
}
