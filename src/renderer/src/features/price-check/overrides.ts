import {
  isOverridable,
  overrideTarget,
  winningOverride,
  type ItemOverrides,
  type OverrideScope,
  type OverrideTarget,
} from '@shared/price-check-overrides'
import { syncFractureChip } from '@shared/price-fractures'
import { m } from '@shared/paraglide/messages.js'
import { MINMAX_CHIP_IDS, TERNARY_CHIP_IDS } from './constants'
import { isItemChip } from './stat-ranges'
import type { StatFilter } from './types'

export function targetKey(t: OverrideTarget): string {
  return `${t.id}|${t.option ?? ''}`
}

export function scopeLabel(scope: OverrideScope): string {
  if (scope.kind === 'class') return m.price_check_override_scope_class({ name: scope.value })
  if (scope.kind === 'all') return m.price_check_override_scope_all()
  return scope.value
}

/** The state a filter takes from an override. `opening` is the same row as the producer built it. */
function withState(f: StatFilter, on: boolean, opening: StatFilter, hasFracturedRow: boolean): StatFilter {
  if (isItemChip(f) && TERNARY_CHIP_IDS.has(f.id)) {
    if (!on) return { ...f, chipState: undefined }
    if (opening.chipState) return { ...f, chipState: opening.chipState }
    // The producer leaves Foulborn open only on an unidentified unique, where it can't be known.
    if (f.id === 'misc.foulborn') return { ...f, chipState: undefined }
    return { ...f, chipState: f.id === 'misc.fractured' && hasFracturedRow ? 'yes' : 'no' }
  }
  if (isItemChip(f) && MINMAX_CHIP_IDS.has(f.id)) {
    if (!on) return { ...f, chipState: undefined, enabled: false }
    if (opening.chipState === 'max') return { ...f, chipState: 'max', enabled: true, min: null, max: opening.value }
    return { ...f, chipState: 'min', enabled: true, min: opening.value, max: null }
  }
  return { ...f, enabled: on }
}

/**
 * Put saved overrides on top of the current filters. `opening` is the untouched producer list in the
 * same order, which says what "matches the item" means. With `only`, just the rows for that filter
 * change, plus rows for another option of the same id whose override went away with it: a pin saved
 * without an option covers them all. A row that no override covers keeps its state and loses its marker.
 */
export function applyOverrides(
  filters: StatFilter[],
  overrides: ItemOverrides,
  opening: StatFilter[],
  only?: OverrideTarget,
): StatFilter[] {
  const onlyKey = only && targetKey(only)
  const hasFracturedRow = opening.some((f) => f.type === 'fractured')
  const winner = (f: StatFilter) => (isOverridable(f) ? winningOverride(overrides, overrideTarget(f)) : undefined)
  let fracturedTurnedOn = false

  const applied = filters.map((f, i) => {
    if (!isOverridable(f)) return f
    const target = overrideTarget(f)
    const won = winner(f)
    if (only && targetKey(target) !== onlyKey) {
      const stale = f.override && (f.override.kind !== won?.scope || f.override.value !== won.value)
      // A skill that comes back on brings back the supports the player always wants.
      const skillBackOn = f.mercenarySkillId === only.id && won?.enabled && winningOverride(overrides, only)?.enabled
      if (!skillBackOn && (target.id !== only.id || !stale)) return f
    }
    if (!won) {
      const { override: _, ...rest } = f
      return rest
    }
    if (won.enabled && f.type === 'fractured') fracturedTurnedOn = true
    return {
      ...withState(f, won.enabled, opening[i], hasFracturedRow),
      override: { kind: won.scope, value: won.value },
      learned: false,
      // The player's own choice for the Fractured chip, so it stops following the fractured rows.
      ...(f.autoFracture && { autoFracture: false }),
    }
  })

  // A support is searched inside its skill's group, so it can't stay on under a skill set Off.
  const offSkills = new Set(
    applied
      .filter((f) => f.type === 'mercenary' && !f.mercenarySkillId && !f.enabled && winner(f)?.enabled === false)
      .map((f) => f.id),
  )

  const rows = applied.map((f): StatFilter => {
    if (f.mercenarySkillId && f.enabled && offSkills.has(f.mercenarySkillId)) {
      const changed = !only || f.mercenarySkillId === only.id || f.id === only.id
      return changed ? { ...f, enabled: false } : f
    }
    if (fracturedTurnedOn && f.id === 'misc.fractured' && !winner(f)) return { ...f, chipState: 'yes' }
    return f
  })
  return syncFractureChip(rows)
}

/** The rows the learning engine may record. A state that came from an override, now or earlier in this
 *  check, is not a fresh choice, and neither is a support that went off with its skill. `plain` is the state
 *  the check would have opened in without learning, in the same order. */
export function learnableChips(
  filters: StatFilter[],
  touched: ReadonlySet<string>,
  plain?: StatFilter[],
): Array<{ id: string; type: string; enabled: boolean; base?: boolean }> {
  const overridden = (f: StatFilter): boolean => !!f.override || touched.has(targetKey(overrideTarget(f)))
  const overriddenSkills = new Set(filters.filter((f) => !f.mercenarySkillId && overridden(f)).map((f) => f.id))
  return filters.flatMap((f, i) => {
    if (overridden(f) || (f.mercenarySkillId && overriddenSkills.has(f.mercenarySkillId))) return []
    return [{ id: f.id, type: f.type, enabled: f.enabled, ...(plain?.[i] ? { base: plain[i].enabled } : {}) }]
  })
}
