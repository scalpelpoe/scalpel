import type {
  ListedOverride,
  OverrideListEntry,
  OverrideScopeKind,
  PriceCheckOverride,
} from '@shared/price-check-overrides'
import { scopeLabel } from '@renderer/features/price-check/overrides'
import { toWords } from '@renderer/shared/search-words'

/** `item` groups by what the override applies to. The others are one flat list. */
export type OverrideSort = 'item' | 'filter' | 'latest'

/** What the filter dropdown lets through: everything, one source, one state, or one kind of item. */
export type OverrideShow = 'everything' | 'mine' | 'learned' | 'on' | 'off' | OverrideScopeKind

export interface OverrideGroup {
  kind: OverrideScopeKind | null
  entries: OverrideListEntry[]
}

const NARROW_TO_WIDE: OverrideScopeKind[] = ['unique', 'base', 'class', 'all']
/** Groups run the other way: the widest overrides touch the most items. */
const GROUP_ORDER = [...NARROW_TO_WIDE].reverse()

export function overrideKey(e: PriceCheckOverride): string {
  return JSON.stringify([e.id, e.option, e.scope, e.value])
}

export function overrideScopeLabel(e: PriceCheckOverride): string {
  return scopeLabel({ kind: e.scope, value: e.value })
}

export function passesShow(e: ListedOverride, show: OverrideShow): boolean {
  if (show === 'everything') return true
  if (show === 'mine' || show === 'learned') return !!e.learned === (show === 'learned')
  if (show === 'on' || show === 'off') return e.enabled === (show === 'on')
  return e.scope === show
}

/** Every word of the query has to be in the filter's name or in what it applies to, so "life ring" works. */
export function matchesSearch(e: OverrideListEntry, query: string): boolean {
  const words = toWords(`${e.name} ${overrideScopeLabel(e)}`)
  return toWords(query).every(
    (term) =>
      words.some((word) => word.includes(term)) ||
      // Names have "#" where a mod copied from an item has its roll.
      (/^\d+$/.test(term) && e.name.includes('#')),
  )
}

/** Splits a group into one run per item. The group is already sorted by item. */
export function byItem(entries: OverrideListEntry[]): OverrideListEntry[][] {
  const runs: OverrideListEntry[][] = []
  for (const e of entries) {
    const last = runs.at(-1)
    if (last?.[0].value === e.value) last.push(e)
    else runs.push([e])
  }
  return runs
}

/** The list in display order. `entries` come oldest first. */
export function arrangeOverrides(entries: OverrideListEntry[], sort: OverrideSort): OverrideGroup[] {
  if (sort === 'latest') return [{ kind: null, entries: [...entries].reverse() }]
  if (sort === 'filter') {
    const rank = (e: OverrideListEntry): number => NARROW_TO_WIDE.indexOf(e.scope)
    const sorted = [...entries].sort(
      (a, b) => a.name.localeCompare(b.name) || rank(a) - rank(b) || a.value.localeCompare(b.value),
    )
    return [{ kind: null, entries: sorted }]
  }
  return GROUP_ORDER.map((kind) => ({
    kind,
    entries: entries
      .filter((e) => e.scope === kind)
      .sort((a, b) => a.value.localeCompare(b.value) || a.name.localeCompare(b.name)),
  })).filter((g) => g.entries.length > 0)
}
