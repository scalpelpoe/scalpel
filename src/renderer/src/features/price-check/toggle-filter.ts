import { syncFractureChip } from '@shared/price-fractures'
import { MINMAX_CHIP_IDS, TERNARY_CHIP_IDS } from './constants'
import { isItemChip } from './stat-ranges'
import type { StatFilter } from './types'

/**
 * Flip one filter row, applying the knock-on rules a plain boolean toggle can't
 * express. Pure so the rules can be tested without mounting the panel; the
 * component just feeds it the previous state.
 */
export function toggleFilterAt(prev: StatFilter[], idx: number): StatFilter[] {
  const target = prev[idx]
  if (!target) return prev
  // Ternary and minmax chips are driven via chipState through the FilterChip's onChange path;
  // toggling them via this binary path would silently desync state. Rows can reuse a chip's id
  // (`misc.ilvl` as Item Level or Mercenary Level), and those toggle like any row.
  if (isItemChip(target) && (TERNARY_CHIP_IDS.has(target.id) || MINMAX_CHIP_IDS.has(target.id))) return prev
  const toggling = !target.enabled
  const rows = prev.map((f, i): StatFilter => {
    if (i === idx) {
      if (toggling && f.type === 'timeless') return { ...f, enabled: true }
      return { ...f, enabled: toggling }
    }
    // Timeless chips are mutually exclusive: enabling one disables the other
    if (f.type === 'timeless' && target.type === 'timeless' && toggling) {
      return { ...f, enabled: false }
    }
    // Auto-flip the Fractured chip to "yes" when a fractured-mod row is toggled on
    if (f.id === 'misc.fractured' && target.type === 'fractured' && toggling) {
      return { ...f, chipState: 'yes' }
    }
    // Switching a Mercenary Warrant skill off takes its supports with it: a
    // support is searched inside its skill's group, so one left on without its
    // skill would silently pull the skill back into the query. Switching the
    // skill back on does NOT restore them -- that would resurrect picks the user
    // may have cleared on purpose.
    if (!toggling && target.type === 'mercenary' && f.mercenarySkillId === target.id) {
      return { ...f, enabled: false }
    }
    return f
  })
  return target.type === 'fractured' ? syncFractureChip(rows) : rows
}

/** An explicit "No" cannot coexist with an active fractured stat.
 * Keep the row and its bounds available if the player changes their mind. */
export function setFractureConstraint(rows: StatFilter[], state: StatFilter['chipState']): StatFilter[] {
  return rows.map((f) => {
    // Unset means the chip never follows the rows (magic items, PoE1 jewels), and has to stay that way.
    if (f.id === 'misc.fractured') return { ...f, chipState: state, autoFracture: f.autoFracture && false }
    if (state === 'no' && f.type === 'fractured' && f.enabled) return { ...f, enabled: false }
    return f
  })
}

/** Set a row's min or max. A real change to an unticked row ticks it too, or the search would ignore it. */
export function editBoundAt(prev: StatFilter[], idx: number, bound: 'min' | 'max', value: number | null): StatFilter[] {
  const target = prev[idx]
  if (!target || target[bound] === value) return prev
  const ticked = target.enabled ? prev : toggleFilterAt(prev, idx)
  return ticked.map((f, i) => (i === idx ? { ...f, [bound]: value } : f))
}
