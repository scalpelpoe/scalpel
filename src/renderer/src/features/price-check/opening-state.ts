import {
  BASE_CHOICE,
  CRAFTING_READY_CHOICE,
  EXACT_CHOICE,
  FRACTURED_MODS_CHOICE,
  isOverridable,
  type ItemOverrides,
  type OverrideTarget,
  overrideTarget,
  winningOverride,
} from '@shared/price-check-overrides'
import type { AffixesPrechecked } from '@shared/types'
import { applyLearnedDecisions } from './learned-decisions'
import {
  applyAllModsToFilters,
  applyBaseModeToFilters,
  applyCraftingReadyToFilters,
  type DefaultPreset,
  resolveDefaultPreset,
} from './base-mode'
import { applyOverrides } from './overrides'
import { exactState, isItemChip, isItemChipActive, setExactRoll } from './stat-ranges'
import type { StatFilter } from './types'

export interface OpeningOptions {
  rarity: string
  corrupted: boolean
  vestigial?: boolean
  /** The "Affixes prechecked" setting. */
  mode: AffixesPrechecked
  craftingReadyEligible: boolean
  /** The "Crafting Ready by default" setting. */
  craftingReadySetting: boolean
  isClassDefault: boolean
  learned?: Record<string, boolean>
  /** The untouched producer list. */
  opening: StatFilter[]
}

const choice = (overrides: ItemOverrides, id: string): boolean | undefined =>
  winningOverride(overrides, { id })?.enabled

export function prioritizesFractured(overrides: ItemOverrides): boolean {
  return choice(overrides, FRACTURED_MODS_CHOICE) !== false
}

/** A fractured mod's row, or the plain row the matcher adds beside it. */
export function isFracturedMod(f: StatFilter): boolean {
  return f.type === 'fractured' || f.unfracturedDefault !== undefined
}

/** The rows and chip that change with the "prioritize fractured mods" choice. */
export function followsFracturedChoice(f: StatFilter): boolean {
  return isFracturedMod(f) || f.id === 'misc.fractured'
}

/** The preset a check opens on: the player's own choice for this item, then their settings. */
export function openingPreset(
  overrides: ItemOverrides,
  o: OpeningOptions,
): { preset: DefaultPreset; keepRowsVisible: boolean } {
  const base = choice(overrides, BASE_CHOICE)
  const ready = o.craftingReadyEligible ? choice(overrides, CRAFTING_READY_CHOICE) : undefined
  // Crafting Ready beats Base, except that a setting gives way to a choice made for Base itself.
  const craftingReadyDefault = ready ?? (o.craftingReadyEligible && o.craftingReadySetting && base !== true)
  const resolved = resolveDefaultPreset({
    mode: o.mode,
    craftingReadyDefault,
    isClassDefault: o.isClassDefault,
    isUnique: o.rarity === 'Unique',
  })
  if (craftingReadyDefault || base === undefined) return resolved
  if (base) return { preset: 'base', keepRowsVisible: true }
  return { ...resolved, preset: o.mode === 'all' ? 'all' : 'none' }
}

/** The state a check opens in: preset, then what was learned, then the player's overrides. */
export function openingState(
  rows: StatFilter[],
  overrides: ItemOverrides,
  o: OpeningOptions,
): { filters: StatFilter[]; keepVisible: Set<number> | null } {
  const prioritized = prioritizesFractured(overrides)
  const start = prioritized
    ? rows
    : rows.map((f) => {
        if (f.type === 'fractured') return { ...f, enabled: false }
        return f.unfracturedDefault === undefined ? f : { ...f, enabled: f.unfracturedDefault }
      })

  const { preset, keepRowsVisible } = openingPreset(overrides, o)
  let filters = start
  if (preset === 'crafting-ready') filters = applyCraftingReadyToFilters(start, o.rarity, o.corrupted)
  else if (preset === 'base') filters = applyBaseModeToFilters(start, o.rarity, o.corrupted, { vestigial: o.vestigial })
  else if (preset === 'all') filters = applyAllModsToFilters(start, o.rarity, o.corrupted, { vestigial: o.vestigial })
  filters = applyOverrides(applyLearnedDecisions(filters, o.learned), overrides, o.opening)

  if (!prioritized) {
    // "All" and learned decisions can tick a fractured row again. Only its own override may.
    filters = filters.map((f) => (f.type === 'fractured' && !f.override ? { ...f, enabled: false, learned: false } : f))
    const searched = filters.some((f) => f.type === 'fractured' && f.enabled)
    filters = filters.map((f) =>
      f.id === 'misc.fractured' && !f.override ? { ...f, chipState: searched ? 'yes' : undefined } : f,
    )
  }
  if (choice(overrides, EXACT_CHOICE)) filters = filters.map(setExactRoll)

  // Rows that a preset unticks stay above the fold if they were on before it, or something turns them on after it.
  const wanted = (f: StatFilter): boolean =>
    f.enabled ||
    o.learned?.[f.id] === true ||
    (isOverridable(f) && winningOverride(overrides, overrideTarget(f))?.enabled === true)
  const keepVisible = keepRowsVisible ? new Set(start.flatMap((f, i) => (wanted(f) ? [i] : []))) : null
  return { filters, keepVisible }
}

/** Whether a filter or preset chip opens on when the player has no override for it at any scope.
 *  `index` is the filter's place in the list, for a target that is one. */
export function onByDefault(
  target: OverrideTarget,
  index: number | undefined,
  overrides: ItemOverrides,
  o: OpeningOptions,
): boolean {
  const covers = (e: OverrideTarget): boolean =>
    e.id === target.id && (e.option === undefined || e.option === target.option)
  const without = { ...overrides, entries: overrides.entries.filter((e) => !covers(e)) }
  if (target.id === BASE_CHOICE) return openingPreset(without, o).preset === 'base'
  if (target.id === CRAFTING_READY_CHOICE) return openingPreset(without, o).preset === 'crafting-ready'
  const { filters } = openingState(o.opening, without, o)
  if (target.id === EXACT_CHOICE) return exactState(filters).exact
  const f = index === undefined ? undefined : filters[index]
  return !!f && (isItemChip(f) ? isItemChipActive(f) : f.enabled)
}

/** Bring open rows in line with a choice the player just changed. `settled` is the state this check would
 *  now open in. Bounds stay as they are unless the choice is about them. */
export function applyChoice(
  rows: StatFilter[],
  id: string,
  overrides: ItemOverrides,
  settled: StatFilter[],
): StatFilter[] {
  if (id === FRACTURED_MODS_CHOICE) {
    return rows.map((f, i) => (followsFracturedChoice(f) ? { ...settled[i], min: f.min, max: f.max } : f))
  }
  const on = choice(overrides, id)
  // Cleared, with nothing wider left: like any other filter, it stays as it is until the next check.
  if (on === undefined) return rows
  if (id === EXACT_CHOICE) {
    if (on) return rows.map(setExactRoll)
    return rows.map((f, i) => (isItemChip(f) ? f : { ...f, min: settled[i].min, max: settled[i].max }))
  }
  return rows.map((f, i) =>
    // Presets move the item level chip's bounds, and pin a perfect roll's.
    isItemChip(f) || f.perfectRoll ? settled[i] : { ...settled[i], min: f.min, max: f.max },
  )
}
