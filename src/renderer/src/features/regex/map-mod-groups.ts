import type { MapAffix, MapMod } from '@shared/data/regex/map-mods'

/** Which axes section the Avoid/Want lists. Both on nests danger groups inside each
 *  affix; at least one is always on. */
export interface MapModGrouping {
  danger: boolean
  affix: boolean
}

export const DEFAULT_MAP_MOD_GROUPING: MapModGrouping = { danger: true, affix: false }

export interface MapModGroup {
  mods: MapMod[]
  label: string
  color: string
  /** Stable key for collapse-state lookup. */
  key: string
}

const AFFIX_GROUPS: ReadonlyArray<{ affix: MapAffix; label: string }> = [
  { affix: 'prefix', label: 'Prefixes' },
  { affix: 'suffix', label: 'Suffixes' },
]

/** Section the danger-ordered groups by the chosen axes. Affix groups keep the danger
 *  groups' row order, so the tab's most relevant mods stay on top: worst first on
 *  Avoid, best first on Want. With both axes on, each danger group splits into its
 *  prefix and suffix halves ("Lethal prefixes" ... then "Lethal suffixes" ...), keyed
 *  `prefix:<danger key>` so their collapse state is separate from danger mode's. */
export function groupMapMods(dangerGroups: MapModGroup[], grouping: MapModGrouping): MapModGroup[] {
  if (!grouping.affix) return dangerGroups
  if (!grouping.danger) {
    const mods = dangerGroups.flatMap((g) => g.mods)
    return AFFIX_GROUPS.map(({ affix, label }) => ({
      key: affix,
      label,
      color: 'var(--accent)',
      mods: mods.filter((m) => m.affix === affix),
    })).filter((g) => g.mods.length > 0)
  }
  return AFFIX_GROUPS.flatMap(({ affix, label }) =>
    dangerGroups.map((g) => ({
      key: `${affix}:${g.key}`,
      label: `${g.label} ${label.toLowerCase()}`,
      color: g.color,
      mods: g.mods.filter((m) => m.affix === affix),
    })),
  ).filter((g) => g.mods.length > 0)
}

/** Flip one axis, refusing to turn off the last one on. */
export function toggleMapModGrouping(grouping: MapModGrouping, axis: keyof MapModGrouping): MapModGrouping {
  const next = { ...grouping, [axis]: !grouping[axis] }
  return next.danger || next.affix ? next : grouping
}

/** Danger collapse keys plus their per-affix variants, so the combined view opens with
 *  the same groups expanded as danger mode. */
export function withAffixKeys(keys: string[]): string[] {
  return [...keys, ...AFFIX_GROUPS.flatMap(({ affix }) => keys.map((k) => `${affix}:${k}`))]
}

export function serializeMapModGrouping(grouping: MapModGrouping): string {
  return (['danger', 'affix'] as const).filter((axis) => grouping[axis]).join(',')
}

/** Reads `danger`, `affix` or `danger,affix`. A single value is what the one-axis
 *  switch stored before both could be on. */
export function parseMapModGrouping(raw: string): MapModGrouping {
  const axes = new Set(raw.split(','))
  const grouping = { danger: axes.has('danger'), affix: axes.has('affix') }
  return grouping.danger || grouping.affix ? grouping : DEFAULT_MAP_MOD_GROUPING
}
