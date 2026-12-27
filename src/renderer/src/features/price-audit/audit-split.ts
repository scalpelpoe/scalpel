import type { FilterBlock, TierSibling } from '@shared/types'
import type { AuditItem } from './constants'

export type AuditMode = 'price' | 'dust' | 'both'
/** `missing` is an item with no value for the active mode. It is never moved. */
export type AuditZone = 'above' | 'middle' | 'below' | 'missing'

/** Where the audited tier is split. `null` until the player touches the slider. */
export interface AuditSplit {
  price: number | null
  dust: number | null
}

export const NO_SPLIT: AuditSplit = { price: null, dust: null }

export const SLIDER_MAX = 1000

/** Log-scale slider position to value. Position 0 is "off": nothing is split. */
export function sliderToValue(pos: number, min: number, max: number): number | null {
  if (pos <= 0 || max <= 0) return null
  if (pos >= SLIDER_MAX) return max
  const lo = Math.log1p(min)
  return Math.expm1(lo + (pos / SLIDER_MAX) * (Math.log1p(max) - lo))
}

export function valueToSlider(value: number | null, min: number, max: number): number {
  if (value === null || max <= 0) return 0
  if (value >= max) return SLIDER_MAX
  const lo = Math.log1p(min)
  const pos = Math.round(((Math.log1p(value) - lo) / (Math.log1p(max) - lo)) * SLIDER_MAX)
  // A saved split can fall under the cheapest item once prices refresh.
  return Math.max(1, pos)
}

export function isSplit(split: AuditSplit, mode: AuditMode): boolean {
  if (mode === 'price') return split.price !== null
  if (mode === 'dust') return split.dust !== null
  return split.price !== null && split.dust !== null
}

export function zoneOf(item: AuditItem, split: AuditSplit, mode: AuditMode): AuditZone {
  if (mode !== 'dust' && item.chaosValue === null) return 'missing'
  if (mode !== 'price' && item.dustValue === null) return 'missing'
  // Nothing is split yet, so nothing is on either side.
  if (!isSplit(split, mode)) return 'middle'
  const priceAbove = (item.chaosValue ?? 0) >= (split.price ?? 0)
  const dustAbove = (item.dustValue ?? 0) >= (split.dust ?? 0)
  if (mode === 'price') return priceAbove ? 'above' : 'below'
  if (mode === 'dust') return dustAbove ? 'above' : 'below'
  if (priceAbove && dustAbove) return 'above'
  return priceAbove || dustAbove ? 'middle' : 'below'
}

const ruleKeys = (block: FilterBlock): string[] =>
  block.conditions
    .filter((c) => c.type !== 'BaseType')
    .map((c) => `${c.type} ${c.operator ?? ''} ${c.values.join('|')}`)

/**
 * Tiers a whole batch can safely move to.
 *
 * The tier group only guarantees that the opened item fits each sibling. A batch
 * holds other bases, so a sibling with a rule the audited tier lacks (`Sockets < 1`,
 * `StackSize >= 3`) could take their names and then never match them. FilterBlade's
 * `ex` tiers are exceptions made for particular items, so they are left out too.
 */
export function batchTargets(siblings: TierSibling[], from: FilterBlock): TierSibling[] {
  const own = new Set(ruleKeys(from))
  return siblings.filter(
    (s) =>
      !/^(ex|2x\d*$|rest$)/.test(s.tier) &&
      s.tier !== 'restex' &&
      s.block.conditions.some((c) => c.type === 'BaseType') &&
      ruleKeys(s.block).every((k) => own.has(k)),
  )
}

/** The nearest numbered tier (`t3`), or the nearest one of any name. `nearestFirst` is ordered. */
export function defaultTarget(nearestFirst: TierSibling[]): TierSibling | null {
  return nearestFirst.find((s) => /^t\d/.test(s.tier)) ?? nearestFirst[0] ?? null
}
