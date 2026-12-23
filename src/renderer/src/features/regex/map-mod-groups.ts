import { DANGER_COLORS, DANGER_LABELS, type Danger, type MapAffix, type MapMod } from '@shared/data/regex/map-mods'
import { m } from '@shared/paraglide/messages.js'
import { orderByReward, rankMapRewards, type RewardMod } from './map-reward-plan'
import { TAB_COLORS } from './mapmods-helpers'

/** Which axes section the Avoid/Want lists. Independent: both on nests prefix/suffix
 *  inside each danger tier, both off is one flat list. */
export interface MapModGrouping {
  danger: boolean
  affix: boolean
}

export const DEFAULT_MAP_MOD_GROUPING: MapModGrouping = { danger: true, affix: false }

export interface MapModGroup<T = MapMod> {
  mods: T[]
  label: string
  color: string
  /** Stable key for collapse-state lookup. */
  key: string
}

const DANGER_ORDER: Danger[] = ['lethal', 'dangerous', 'annoying', 'mild', 'harmless', 'beneficial']

export function allMapMods<T>(mods: T[]): MapModGroup<T>[] {
  return mods.length ? [{ key: 'all', label: 'All modifiers', color: 'var(--accent)', mods }] : []
}

export function groupByDanger<T extends { danger: Danger | undefined }>(mods: T[], want: boolean): MapModGroup<T>[] {
  const order = want ? [...DANGER_ORDER].reverse() : DANGER_ORDER
  const groups: MapModGroup<T>[] = order.map((danger) => ({
    key: danger,
    label: DANGER_LABELS[danger],
    color: DANGER_COLORS[danger],
    mods: mods.filter((mod) => mod.danger === danger),
  }))
  const unrated = mods.filter((mod) => !mod.danger)
  if (unrated.length) groups.push({ key: 'unrated', label: 'Unrated', color: TAB_COLORS.custom, mods: unrated })
  return groups.filter((group) => group.mods.length > 0)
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
export function groupMapMods<T extends { affix: MapAffix }>(
  dangerGroups: MapModGroup<T>[],
  grouping: MapModGrouping,
): MapModGroup<T>[] {
  if (grouping.danger && !grouping.affix) return dangerGroups
  const mods = dangerGroups.flatMap((g) => g.mods)
  if (!grouping.danger && !grouping.affix) {
    return allMapMods(mods)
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
export function orderGroupsByReward<T extends RewardMod>(
  groups: MapModGroup<T>[],
  targets: Record<string, number>,
): MapModGroup<T>[] {
  return groups.map((g) => ({ ...g, label: `${g.label} · by reward`, mods: orderByReward(g.mods, targets) }))
}

/** A flat ranking separates non-contributors. Grouped views preserve each section. */
export function arrangeMapMods<T extends RewardMod & { affix: MapAffix }>(
  dangerGroups: MapModGroup<T>[],
  grouping: MapModGrouping,
  sortByReward: boolean,
  targets: Record<string, number>,
): MapModGroup<T>[] {
  if (sortByReward && !grouping.affix && !grouping.danger) {
    return rankMapRewards(
      dangerGroups.flatMap((group) => group.mods),
      targets,
    ).map((group) => ({
      ...group,
      label: localizeMapGroupLabel(group.key, group.label, false),
      color: TAB_COLORS.qualifiers,
    }))
  }
  const groups = groupMapMods(dangerGroups, grouping)
  const ordered = sortByReward ? orderGroupsByReward(groups, targets) : groups
  return ordered.map((group) => ({ ...group, label: localizeMapGroupLabel(group.key, group.label, sortByReward) }))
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
export function parseMapModGrouping(raw: string, fallback = DEFAULT_MAP_MOD_GROUPING): MapModGrouping {
  if (raw === 'none') return { danger: false, affix: false }
  const axes = new Set(raw.split(','))
  const grouping = { danger: axes.has('danger'), affix: axes.has('affix') }
  return grouping.danger || grouping.affix ? grouping : fallback
}

export function localizeDangerLabel(danger: string): string {
  switch (danger) {
    case 'lethal':
      return m.regex_maps_danger_lethal()
    case 'dangerous':
      return m.regex_maps_danger_dangerous()
    case 'annoying':
      return m.regex_maps_danger_annoying()
    case 'mild':
      return m.regex_maps_danger_mild()
    case 'harmless':
      return m.regex_maps_danger_harmless()
    case 'beneficial':
      return m.regex_maps_danger_beneficial()
    case 'unrated':
      return m.regex_waystone_unrated()
    case 'nightmare':
      return m.regex_maps_nightmare()
    default:
      return danger
  }
}

function localizeMapGroupLabel(key: string, fallback: string, withByReward: boolean): string {
  let base = fallback
  if (key === 'all') base = m.regex_maps_group_all()
  else if (key === 'prefix') base = m.regex_maps_group_prefixes()
  else if (key === 'suffix') base = m.regex_maps_group_suffixes()
  else if (key === 'contributors') base = m.regex_maps_group_sorted_rewards()
  else if (key === 'other') base = m.regex_maps_group_other()
  else if (key === 'nightmare') base = m.regex_maps_nightmare()
  else if (key.startsWith('prefix:'))
    base = m.regex_maps_group_danger_prefixes({ danger: localizeDangerLabel(key.slice(7)) })
  else if (key.startsWith('suffix:'))
    base = m.regex_maps_group_danger_suffixes({ danger: localizeDangerLabel(key.slice(7)) })
  else if (key === 'unrated' || key in DANGER_LABELS) base = localizeDangerLabel(key)
  return withByReward ? m.regex_maps_group_by_reward({ label: base }) : base
}
