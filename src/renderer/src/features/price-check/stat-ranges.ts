import { MINMAX_CHIP_IDS, TERNARY_CHIP_IDS } from './constants'
import type { StatFilter } from './types'

function decimalPlaces(n: number | null): number {
  if (n == null || !Number.isFinite(n) || Number.isInteger(n)) return 0
  return String(n).split('.')[1]?.length ?? 0
}

// Use the same precision and limits for scrubbing and bulk adjustments. Computed
// stats (including multi-roll averages and pseudo totals) scrub as integers.
export function statDecimals(f: StatFilter): number {
  return f.type === 'pseudo' || f.aggregated
    ? 0
    : Math.max(decimalPlaces(f.value), decimalPlaces(f.min), decimalPlaces(f.max))
}

export function statLimit(f: StatFilter): number {
  // Facetor's Lens can hold ~1.95B experience.
  return f.id === 'misc.stored_experience' ? 2_000_000_000 : 99999
}

export function isItemChip(f: StatFilter): boolean {
  return f.type === 'socket' || f.type === 'misc' || f.type === 'timeless'
}

export function isItemChipActive(f: StatFilter): boolean {
  // In particular, Corrupted: No is an active constraint with enabled=false.
  return TERNARY_CHIP_IDS.has(f.id) || MINMAX_CHIP_IDS.has(f.id) ? f.chipState != null : f.enabled
}

/** Whether the search sits on the item's own rolls. */
export function exactState(filters: StatFilter[]): { available: boolean; exact: boolean } {
  const stats = filters.filter((f) => !isItemChip(f) && f.value != null)
  return {
    available: stats.length > 0,
    exact: stats.every((f) => !f.enabled || (f.min ?? f.max) === f.value),
  }
}

// Preserve a max-only search (e.g. reduced costs). If a previous −10% step
// put the upper bound below the roll, bringing the minimum back must not cross it.
export function setExactRoll(f: StatFilter): StatFilter {
  if (isItemChip(f) || f.value == null) return f
  if (f.min == null && f.max != null) return { ...f, max: f.value }
  return { ...f, min: f.value, max: f.max == null ? null : Math.max(f.value, f.max) }
}

const discreteIds = new Set([
  'misc.area_level',
  'misc.memory_level',
  'map.map_tier',
  'map.map_revives',
  'map.chart_shape',
  'pseudo.pseudo_number_of_affix_mods',
  'socket.white_sockets',
  'explicit.stat_3527617737', // Abyssal sockets
  'implicit.stat_3527617737',
])

// Cluster jewel passive and socket counts. The matcher gives these exact brackets
// (a Large 8 searches max 8), so scaling one would exclude the jewel itself.
const PASSIVE_COUNT = /^(?:adds \d+ (?:small )?passive skills?|\d+ added passive skills?)\b/i

function isDiscrete(f: StatFilter): boolean {
  // The matcher also routes item, requirement and mercenary levels through 'gem'.
  if (f.type === 'gem') return f.id !== 'misc.quality' && f.id !== 'misc.intangibility'
  if (f.type === 'skill' || f.type === 'heist' || f.type === 'mercenary' || f.type === 'ultimatum') return true
  // Level affixes can be implicit, explicit or crafted, with ordinary trade stat IDs.
  return (
    !!f.randomSupport ||
    discreteIds.has(f.id) ||
    PASSIVE_COUNT.test(f.text) ||
    /\b(?:levels? of |level \d+\b)/i.test(f.text)
  )
}

/** Scale the current search bounds, leaving the item's own roll untouched. */
export function adjustStatRange(f: StatFilter, direction: -1 | 1, percent = 10): StatFilter {
  if (!f.enabled || isItemChip(f) || f.option != null || isDiscrete(f)) return f
  if (f.min == null && f.max == null) return f
  if (f.min != null && f.max != null && f.min > f.max) return f
  const limit = statLimit(f)
  const valid = (n: number | null): boolean => n == null || (Number.isFinite(n) && Math.abs(n) <= limit)
  if (!valid(f.min) || !valid(f.max)) return f

  const factor = 10 ** statDecimals(f)
  const adjust = (n: number | null): number | null => {
    if (n == null) return null
    // Work in scrub steps to avoid floating-point rounding at half steps.
    // Raising a negative bound moves it toward zero.
    const steps = factor === 1 ? n : Math.round(n * factor)
    const next = Math.round(steps + direction * ((Math.abs(steps) * percent) / 100)) / factor
    return Math.max(-limit, Math.min(limit, next))
  }
  const min = adjust(f.min)
  const max = adjust(f.max)
  return min === f.min && max === f.max ? f : { ...f, min, max }
}

/** Widen a ticked row's range: the minimum goes down and the maximum goes up. */
export function loosenStatRange(f: StatFilter, percent: number): StatFilter {
  const { min } = adjustStatRange(f, -1, percent)
  const { max } = adjustStatRange(f, 1, percent)
  return min === f.min && max === f.max ? f : { ...f, min, max }
}
