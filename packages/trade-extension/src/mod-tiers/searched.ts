import { type Roll, rollsOf } from '../listings/search-value'
import type { ListingMod } from '../listings/types'
import { own } from '../mod-pools/resolve'
import { isLowBest, laddersOf } from './resolve'
import type { ModTiers } from './types'

/** A stat of the search with the numbers in its boxes, each with what it was before, newest first. */
export interface SearchedStat {
  statId: string
  min: number[]
  max: number[]
}

/** The tier that a searched number is the limit of, or was before it got stricter, on one base. */
export interface SearchedTier {
  /** The lowest roll of the tier, or the highest where low is best. */
  limit: number
  isLowBest: boolean
  /** Every list of tiers that the stat has on the base. `wanted` is null for one where no tier has that limit. */
  ladders: Array<{ wanted: number | null; rolls: Roll[] }>
}

/** Base -> stat -> tier. Only the stats where the number is the limit of a tier. */
export type SearchedTiers = Record<string, Record<string, SearchedTier>>

/** What a mod that is below the searched tier gets. */
export interface BelowTier {
  wanted: number
  /** The mod is from the list of tiers that `wanted` is from, so the two numbers can be compared. */
  isSameList: boolean
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
/** The files and the site round to two decimals at most. */
const isSame = (a: number, b: number) => Math.abs(a - b) < 0.011

/** The stats of a captured query that have a number. Of a stat that is in it twice, the first. */
export function statNumbers(q: unknown): Array<{ statId: string; min?: number; max?: number }> {
  const query = isObj(q) && isObj(q.query) ? q.query : q
  if (!isObj(query) || !Array.isArray(query.stats)) return []
  const out = new Map<string, { statId: string; min?: number; max?: number }>()
  for (const group of query.stats) {
    if (!isObj(group) || group.type === 'not' || group.disabled === true || !Array.isArray(group.filters)) continue
    for (const filter of group.filters) {
      if (!isObj(filter) || typeof filter.id !== 'string' || filter.disabled === true || !isObj(filter.value)) continue
      const { min, max } = filter.value
      const stat: { statId: string; min?: number; max?: number } = { statId: filter.id }
      if (Number.isFinite(min)) stat.min = min as number
      if (Number.isFinite(max)) stat.max = max as number
      if ((stat.min !== undefined || stat.max !== undefined) && !out.has(filter.id)) out.set(filter.id, stat)
    }
  }
  return [...out.values()]
}

function tierOf(data: ModTiers, base: string, { statId, min, max }: SearchedStat): SearchedTier | null {
  const ladders = laddersOf(data, base, statId)
  for (const lowBest of [false, true]) {
    const lists = ladders.filter((ladder) => isLowBest(ladder) === lowBest)
    // The number of now first: it can be the limit of another tier than the one it was before.
    for (const limit of lowBest ? max : min) {
      const found = lists.map((tiers) => ({
        // Tiers with the same rolls are as good as each other: the last of them is the one that is just good enough.
        wanted: tiers.filter((tier) => isSame(lowBest ? tier.max : tier.min, limit)).at(-1)?.tier ?? null,
        rolls: tiers.map((tier) => ({ min: tier.min, max: tier.max })),
      }))
      if (found.some(({ wanted }) => wanted !== null)) return { limit, isLowBest: lowBest, ladders: found }
    }
  }
  return null
}

/** Which tier each searched number asks for, on each of these bases. */
export function resolveSearchedTiers(data: ModTiers, stats: SearchedStat[], bases: string[]): SearchedTiers {
  // The bases come from the page: no prototype, so "__proto__" is just a key.
  const out: SearchedTiers = Object.create(null)
  for (const base of bases) {
    if (!own(data.bases, base)) continue
    for (const stat of stats) {
      const tier = tierOf(data, base, stat)
      if (tier) (out[base] ??= Object.create(null))[stat.statId] = tier
    }
  }
  return out
}

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * Whether a mod is of a lower tier than the search asks for, although its number is high enough. A line that is two mods
 * is, when neither of them is good enough. Null when it isn't, or when the rolls are not those of a known tier.
 */
export function belowTier(mod: ListingMod, searched: SearchedTier): BelowTier | null {
  const { ladders, limit, isLowBest: lowBest } = searched
  const affixes = rollsOf(mod)
  if (affixes.length === 0) return null
  let wanted: number | null = null
  let isSameList = true
  for (const ranges of affixes) {
    const min = average(ranges.map((roll) => Math.min(roll.min, roll.max)))
    const max = average(ranges.map((roll) => Math.max(roll.min, roll.max)))
    // The site can have "18% reduced" as -18 or as 18.
    const isIt = (roll: Roll) =>
      (isSame(roll.min, min) && isSame(roll.max, max)) || (isSame(roll.min, -max) && isSame(roll.max, -min))
    const found = ladders.flatMap((ladder) => ladder.rolls.filter(isIt).map((roll) => ({ ladder, roll })))
    const isGoodEnough = ({ roll }: { roll: Roll }) =>
      lowBest ? roll.max < limit || isSame(roll.max, limit) : roll.min > limit || isSame(roll.min, limit)
    if (found.length === 0 || found.some(isGoodEnough)) return null
    const inList = found.find(({ ladder }) => ladder.wanted !== null)
    if (inList) wanted ??= inList.ladder.wanted
    else isSameList = false
  }
  wanted ??= ladders.find((ladder) => ladder.wanted !== null)?.wanted ?? null
  return wanted === null ? null : { wanted, isSameList }
}
