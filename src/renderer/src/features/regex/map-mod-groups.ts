import type { MapAffix, MapMod } from '@shared/data/regex/map-mods'

export type MapModGrouping = 'danger' | 'affix'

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

/** Regroup the danger-ordered groups into Prefixes and Suffixes. Each affix group keeps
 *  the danger groups' row order, so the tab's most relevant mods stay on top: worst
 *  first on Avoid, best first on Want. Nightmare mods fold in, marked by their NM badge. */
export function groupByAffix(dangerGroups: MapModGroup[]): MapModGroup[] {
  const mods = dangerGroups.flatMap((g) => g.mods)
  return AFFIX_GROUPS.map(({ affix, label }) => ({
    key: affix,
    label,
    color: 'var(--accent)',
    mods: mods.filter((m) => m.affix === affix),
  })).filter((g) => g.mods.length > 0)
}

export function parseMapModGrouping(raw: string): MapModGrouping {
  return raw === 'affix' ? 'affix' : 'danger'
}
