import type { ParsedFolder, ParsedTrade } from '../bookmarks/bt-format'
import { folderTree } from '../bookmarks/tree'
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
  /** Exact copies of a saved folder (same game, title, trades in order, and folder it is in), left out. */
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
  const keyOf = (f: BookmarkFolder) =>
    folderKey(
      f.game,
      f.title,
      (tradesOf.get(f.id) ?? []).sort((a, b) => a.order - b.order),
    )
  /** A folder that is saved or about to be, with what is in it. */
  interface Home {
    saved: string | null
    archived: boolean
    subs: Set<string>
  }
  const homes = new Map<string, Home[]>()
  const note = (key: string, home: Home) => {
    const list = homes.get(key)
    if (list) list.push(home)
    else homes.set(key, [home])
  }
  for (const { folder, subs } of folderTree(existing.folders)) {
    note(keyOf(folder), { saved: folder.id, archived: !!folder.archivedAt, subs: new Set(subs.map(keyOf)) })
  }

  const parsedKey = (p: ParsedFolder) => folderKey(p.folder.game, p.folder.title, p.trades)
  const subsOf = new Map<ParsedFolder, ParsedFolder[]>()
  for (const p of parsed) if (p.parent) subsOf.set(p.parent, [...(subsOf.get(p.parent) ?? []), p])

  const fresh: ParsedFolder[] = []
  let duplicates = 0
  for (const p of parsed) {
    if (p.parent) continue
    const subs = (subsOf.get(p) ?? []).map((sub) => ({ sub, key: parsedKey(sub) }))
    const same = homes.get(parsedKey(p)) ?? []
    // A copy has every subfolder too. Else the new ones go in the saved folder, if that one shows in the same list.
    let home =
      same.find((h) => subs.every((s) => h.subs.has(s.key))) ??
      same.find((h) => h.saved !== null && h.archived === !!p.archivedAt)
    if (home) duplicates++
    else {
      fresh.push(p)
      home = { saved: null, archived: !!p.archivedAt, subs: new Set() }
      note(parsedKey(p), home)
    }
    for (const { sub, key } of subs) {
      if (home.subs.has(key)) {
        duplicates++
        continue
      }
      home.subs.add(key)
      fresh.push(home.saved === null ? sub : { ...sub, parent: undefined, into: home.saved })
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
