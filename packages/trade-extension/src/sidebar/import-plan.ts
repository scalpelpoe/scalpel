import type { ParsedFolder, ParsedTrade } from '../bookmarks/bt-format'
import type { BookmarkFolder, BookmarkTrade } from '../bookmarks/types'
import type { Game } from '../site/location'
import { isQuerySlug } from '../site/slug'

type TradeKeyFields = Pick<ParsedTrade, 'title' | 'game' | 'type' | 'slug' | 'league' | 'query'>

const tradeKey = (t: TradeKeyFields) =>
  JSON.stringify([t.title, t.game, t.type, t.slug, t.league ?? null, t.query ?? null])

const folderKey = (game: Game, title: string, trades: TradeKeyFields[]) =>
  JSON.stringify([game, title, trades.map(tradeKey)])

export interface ImportPlan {
  /** Folders to import. */
  fresh: ParsedFolder[]
  /** Exact copies of a saved folder (same game, title and trades, in order), left out. */
  duplicates: number
}

/** Leaves out folders that are already saved exactly as-is, so re-importing a backup is a no-op. */
export function planImport(
  existing: { folders: BookmarkFolder[]; trades: BookmarkTrade[] },
  parsed: ParsedFolder[],
): ImportPlan {
  const tradesOf = new Map<string, BookmarkTrade[]>()
  for (const t of existing.trades) {
    const list = tradesOf.get(t.folderId)
    if (list) list.push(t)
    else tradesOf.set(t.folderId, [t])
  }
  const seen = new Set(
    existing.folders.map((f) =>
      folderKey(
        f.game,
        f.title,
        (tradesOf.get(f.id) ?? []).sort((a, b) => a.order - b.order),
      ),
    ),
  )
  const fresh: ParsedFolder[] = []
  let duplicates = 0
  for (const p of parsed) {
    const key = folderKey(p.folder.game, p.folder.title, p.trades)
    if (seen.has(key)) duplicates++
    else {
      seen.add(key)
      fresh.push(p)
    }
  }
  return { fresh, duplicates }
}

/** How many imported folders belong to each game other than `current`. */
export function otherGameCounts(folders: ParsedFolder[], current: Game): Partial<Record<Game, number>> {
  const out: Partial<Record<Game, number>> = {}
  for (const f of folders) if (f.folder.game !== current) out[f.folder.game] = (out[f.folder.game] ?? 0) + 1
  return out
}

/** Searches with only a short id the site may have dropped, and no query to fall back on. */
export const legacyCount = (folders: ParsedFolder[]): number =>
  folders.reduce(
    (n, f) => n + f.trades.filter((t) => t.type === 'search' && t.query == null && !isQuerySlug(t.slug)).length,
    0,
  )
