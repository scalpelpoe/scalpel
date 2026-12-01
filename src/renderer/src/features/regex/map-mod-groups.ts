import type { MapAffix, MapMod, MapRewards } from '@shared/data/regex/map-mods'
import { orderByReward } from './map-reward-plan'

/** Which axes section the Avoid/Want lists. Independent: both on nests prefix/suffix
 *  inside each danger tier, both off is one flat list. */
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

/** Section the danger-ordered groups by the chosen axes, keeping the danger groups'
 *  row order so the tab's most relevant mods stay on top: worst first on Avoid, best
 *  first on Want.
 *  - danger only: the danger groups as given.
 *  - affix only: "Prefixes" then "Suffixes".
 *  - both: each danger tier splits into its prefix and suffix halves ("Lethal
 *    prefixes", "Lethal suffixes", then "Dangerous prefixes" ...), keyed
 *    `prefix:<danger key>` so their collapse state is separate from danger mode's.
 *  - neither: one "All modifiers" group. */
export function groupMapMods(dangerGroups: MapModGroup[], grouping: MapModGrouping): MapModGroup[] {
  if (grouping.danger && !grouping.affix) return dangerGroups
  const mods = dangerGroups.flatMap((g) => g.mods)
  if (!grouping.danger && !grouping.affix) {
    return mods.length ? [{ key: 'all', label: 'All modifiers', color: 'var(--accent)', mods }] : []
  }
  if (!grouping.danger) {
    return AFFIX_GROUPS.map(({ affix, label }) => ({
      key: affix,
      label,
      color: 'var(--accent)',
      mods: mods.filter((m) => m.affix === affix),
    })).filter((g) => g.mods.length > 0)
  }
  return dangerGroups
    .flatMap((g) =>
      AFFIX_GROUPS.map(({ affix, label }) => ({
        key: `${affix}:${g.key}`,
        label: `${g.label} ${label.toLowerCase()}`,
        color: g.color,
        mods: g.mods.filter((m) => m.affix === affix),
      })),
    )
    .filter((g) => g.mods.length > 0)
}

/** Sort by reward inside each final group. Runs after `groupMapMods`, so an affix-only
 *  "Prefixes" list ranks across every danger tier instead of tier by tier. */
export function orderGroupsByReward(groups: MapModGroup[], targets: MapRewards): MapModGroup[] {
  return groups.map((g) => ({ ...g, label: `${g.label} · by reward`, mods: orderByReward(g.mods, targets) }))
}

export function toggleMapModGrouping(grouping: MapModGrouping, axis: keyof MapModGrouping): MapModGrouping {
  return { ...grouping, [axis]: !grouping[axis] }
}

/** Danger collapse keys plus their per-affix variants, so the combined view opens with
 *  the same groups expanded as danger mode. */
export function withAffixKeys(keys: string[]): string[] {
  return [...keys, ...AFFIX_GROUPS.flatMap(({ affix }) => keys.map((k) => `${affix}:${k}`))]
}

export function serializeMapModGrouping(grouping: MapModGrouping): string {
  const axes = (['danger', 'affix'] as const).filter((axis) => grouping[axis])
  return axes.length ? axes.join(',') : 'none'
}

/** Reads `danger`, `affix`, `danger,affix` or `none`. A single value is what the
 *  one-axis switch stored before both could be on; anything else is the default. */
export function parseMapModGrouping(raw: string): MapModGrouping {
  if (raw === 'none') return { danger: false, affix: false }
  const axes = new Set(raw.split(','))
  const grouping = { danger: axes.has('danger'), affix: axes.has('affix') }
  return grouping.danger || grouping.affix ? grouping : DEFAULT_MAP_MOD_GROUPING
}
