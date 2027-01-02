import { MAX_SEARCHED_BASES, MAX_SEARCHED_STATS, type SearchedTiersRequest } from '../background/mod-tiers'
import type { EnhancerContext } from '../content/enhancers'
import type { SearchedStat, SearchedTier, SearchedTiers } from '../mod-tiers/searched'
import type { SearchedNumbers } from '../mod-tiers/searched-numbers'
import type { Game } from '../site/location'

/** Asks the background. Null or a rejection means "not known". */
export type AskSearchedTiers = (req: SearchedTiersRequest) => Promise<SearchedTiers | null>

export const defaultAskSearchedTiers: AskSearchedTiers = async (req) => {
  const rt = (globalThis as { chrome?: { runtime?: { sendMessage?: (m: unknown) => Promise<unknown> } } }).chrome
    ?.runtime
  const reply = await rt?.sendMessage?.(req)
  return typeof reply === 'object' && reply !== null ? (reply as SearchedTiers) : null
}

/**
 * The tiers that the numbers of the current search ask for, per base. Each base is asked for once per search, and all
 * those of a batch of rows together.
 */
export function createSearchedTiers(ask: AskSearchedTiers, numbers: SearchedNumbers) {
  let game: Game | null = null
  let stats: SearchedStat[] = []
  let search = ''
  let known = new Map<string, Record<string, SearchedTier>>()
  /** Base -> the rows that wait for it. */
  let waiting = new Map<string, Map<HTMLElement, () => void>>()
  let queue = new Set<string>()

  const flush = async () => {
    const bases = [...queue].slice(0, MAX_SEARCHED_BASES)
    queue = new Set()
    const mine = search
    if (!game || bases.length === 0) return
    const reply = await ask({ type: 'searchedTiers', game, stats, bases }).catch(() => null)
    if (mine !== search) return
    for (const base of bases) {
      const rows = waiting.get(base)
      waiting.delete(base)
      // Without a reply the next rows of this base ask again.
      if (!reply) continue
      known.set(base, reply[base] ?? {})
      if (reply[base]) for (const draw of rows?.values() ?? []) draw()
    }
  }

  return {
    prepare(ctx: EnhancerContext): void {
      const next = numbers.of(ctx.searchQuery, ctx.location.game).slice(0, MAX_SEARCHED_STATS)
      const key = JSON.stringify([ctx.location.game, next])
      if (key === search) return
      search = key
      game = ctx.location.game
      stats = next
      known = new Map()
      waiting = new Map()
      queue = new Set()
    },
    /** What is known of a base. When nothing is yet, `draw` is called once it is and there is something to show. */
    get(base: string, row: HTMLElement, draw: () => void): Record<string, SearchedTier> | undefined {
      if (stats.length === 0 || !base) return undefined
      const found = known.get(base)
      if (found) return found
      let rows = waiting.get(base)
      if (!rows) {
        waiting.set(base, (rows = new Map()))
        if (queue.size === 0) queueMicrotask(() => void flush())
        queue.add(base)
      }
      rows.set(row, draw)
      return undefined
    },
    /** The row isn't to be drawn any more. */
    forget(row: HTMLElement): void {
      for (const rows of waiting.values()) rows.delete(row)
    },
  }
}
