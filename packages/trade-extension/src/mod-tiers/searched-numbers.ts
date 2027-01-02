import { type SearchedStat, statNumbers } from './searched'
import type { Game } from '../site/location'

/** How many numbers of a box count. Enough for a min that goes up in small steps, with a search after each. */
export const MAX_NUMBERS = 50

/** What the boxes of a stat got from a tier that the user picked. */
export interface PickedNumbers {
  min?: number
  max?: number
}

export interface SearchedNumbers {
  /** The user picked a tier for a box. It counts from the next search on. */
  picked(game: Game, statId: string, numbers: PickedNumbers): void
  /** The stats of a search that have a number, with their earlier ones. */
  of(query: unknown, game: Game): SearchedStat[]
}

const add = (now: number | undefined, before: number[], isStricter: (earlier: number) => boolean): number[] =>
  now === undefined ? [] : [now, ...new Set(before.filter(isStricter))].slice(0, MAX_NUMBERS)

/**
 * Keeps what a min was before it was raised, and a max before it was lowered: someone who picks T1 and then wants a
 * better roll still wants T1. Going the other way, past the earlier number, forgets it. So does a search without the stat.
 */
export function createSearchedNumbers(): SearchedNumbers {
  let last: { query: unknown; game: Game; stats: SearchedStat[] } | null = null
  const picks = new Map<string, PickedNumbers>()
  const keyOf = (game: Game, statId: string) => `${game} ${statId}`

  return {
    picked(game, statId, numbers) {
      picks.set(keyOf(game, statId), numbers)
    },
    of(query, game) {
      // Between two searches there can be a moment without one.
      if (query === null) return []
      if (last && last.query === query && last.game === game) return last.stats
      const before = last?.game === game ? last.stats : []
      const stats = statNumbers(query).map(({ statId, min, max }) => {
        const pick = picks.get(keyOf(game, statId))
        const earlier = before.find((stat) => stat.statId === statId)
        const numbers = (end: 'min' | 'max') => [
          ...(pick?.[end] === undefined ? [] : [pick[end]]),
          ...(earlier?.[end] ?? []),
        ]
        return {
          statId,
          min: add(min, numbers('min'), (n) => n < (min as number)),
          max: add(max, numbers('max'), (n) => n > (max as number)),
        }
      })
      picks.clear()
      last = { query, game, stats }
      return stats
    },
  }
}
