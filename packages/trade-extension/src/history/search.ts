import type { HistoryEntry } from './types'

export interface HistoryMatch {
  /** The latest time the user ran this search. */
  entry: HistoryEntry
  /** Every time the user ran it. */
  ids: string[]
}

/** "Mjolner" finds Mjölner. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Entries never change, and a long history is searched on every key press. */
const folded = new WeakMap<HistoryEntry, string>()
function textOf(e: HistoryEntry): string {
  let text = folded.get(e)
  if (text === undefined) {
    // A line break is never in a word, so a word can't match across two of these.
    text = fold([e.title, ...(e.mods ?? []), e.location.league].join('\n'))
    folded.set(e, text)
  }
  return text
}

/**
 * The searches that have every word in their title, mods or league, each one once. Keeps the order (newest first).
 * One run that matches is enough: runs of the same search can differ, as older versions saved no mods.
 */
export function searchHistory(entries: readonly HistoryEntry[], text: string): HistoryMatch[] {
  const words = fold(text).split(/\s+/).filter(Boolean)
  const searches = new Map<string, HistoryMatch & { matches: boolean }>()
  for (const entry of entries) {
    const { game, type, league, slug } = entry.location
    const key = [game, type, league, slug].join('\n')
    let search = searches.get(key)
    if (search) search.ids.push(entry.id)
    else {
      search = { entry, ids: [entry.id], matches: false }
      searches.set(key, search)
    }
    if (!search.matches) {
      const all = textOf(entry)
      search.matches = words.every((w) => all.includes(w))
    }
  }
  return [...searches.values()].filter((s) => s.matches).map(({ entry, ids }) => ({ entry, ids }))
}
