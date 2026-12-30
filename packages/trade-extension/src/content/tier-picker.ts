import type { Tier, TierGroup } from '../mod-tiers/resolve'

export interface PickerRow {
  group: number
  section: number
  tier: Tier
}

export interface PickerView {
  /** "t", "t2" */
  typed: string
  /** The rows that match, in order. Empty: no such tier. */
  rows: PickerRow[]
  /** Index in `rows`; -1 for none. */
  active: number
}

export interface TierPicker {
  view(): PickerView
  digit(d: string): void
  /** False when no digit was left: close the list. */
  backspace(): boolean
  move(by: 1 | -1): void
  /** The highlighted row, or null. */
  picked(): PickerRow | null
}

/** Tells one list from another. */
export interface ListKey {
  label: string | null
  affix: 'prefix' | 'suffix'
  with: string | null
  source: string | null
}

export function listKeyOf(groups: TierGroup[], row: PickerRow): ListKey {
  const { label, sections } = groups[row.group]
  const { affix, with: other, source } = sections[row.section]
  return { label, affix, with: other, source }
}

const sameKey = (a: ListKey, b: ListKey): boolean =>
  a.label === b.label && a.affix === b.affix && a.with === b.with && a.source === b.source

const sameList = (a: PickerRow, b: PickerRow): boolean => a.group === b.group && a.section === b.section

/** Whether the best tier has the lowest numbers, as with "-32% to Attribute Requirements". */
const isLowBest = (tiers: Tier[]): boolean => tiers[0].min < tiers[tiers.length - 1].min

/**
 * The tiers that make a range with the number in the other box: for min those that start at it or lower, for max those
 * that reach it. Where low is best and that number is of a tier, all of them do, as a pick then fits both boxes to both
 * tiers (coverBoth).
 */
export function tiersBeside(
  groups: TierGroup[],
  end: 'min' | 'max',
  other: { value: number; isPick: boolean },
): TierGroup[] {
  const fits = (tier: Tier) => (end === 'min' ? tier.min <= other.value : tier.max >= other.value)
  return groups.flatMap(({ label, sections }) => {
    const left = sections.flatMap((section) => {
      const tiers = other.isPick && isLowBest(section.tiers) ? section.tiers : section.tiers.filter(fits)
      return tiers.length ? [{ ...section, tiers }] : []
    })
    return left.length ? [{ label, sections: left }] : []
  })
}

/** `last`: the list that this row used before. `value`: the number in the box. */
export function createTierPicker(
  groups: TierGroup[],
  start: { last: ListKey | null; value: number | null },
): TierPicker {
  const all: PickerRow[] = groups.flatMap(({ sections }, group) =>
    sections.flatMap(({ tiers }, section) => tiers.map((tier) => ({ group, section, tier }))),
  )
  const { last, value } = start
  // A row of the list that the highlight stays in. Null between item types, which nobody may guess for the player.
  let list = (last && all.find((row) => sameKey(listKeyOf(groups, row), last))) || (groups.length === 1 ? all[0] : null)

  let digits = ''
  let rows = all
  let active = -1
  if (list) {
    const chosen = list
    const inList = all.filter((row) => sameList(row, chosen))
    const holds = inList.find(({ tier }) => value !== null && tier.min <= value && value <= tier.max)
    active = all.indexOf(holds ?? inList[0])
  }
  /** Where a bare `t` starts, until the player moves. */
  const first = active
  let moved = false

  function type(next: string): void {
    digits = next
    rows = all.filter(({ tier }) => String(tier.tier).startsWith(digits))
    active = digits || moved ? -1 : first
    if (!list || active >= 0) return
    const chosen = list
    const inList = rows.filter((row) => sameList(row, chosen))
    const row = inList.find(({ tier }) => String(tier.tier) === digits) ?? inList[0]
    if (row) active = rows.indexOf(row)
    // All lists of a single group are of the same base or item types, so any of them will do.
    else if (groups.length === 1 && rows.length) active = 0
  }

  return {
    view: () => ({ typed: `t${digits}`, rows, active }),
    digit: (d) => type(digits + d),
    backspace() {
      if (!digits) return false
      type(digits.slice(0, -1))
      return true
    },
    move(by) {
      if (!rows.length) return
      moved = true
      active = active < 0 ? 0 : Math.min(Math.max(active + by, 0), rows.length - 1)
      list = rows[active]
    },
    picked: () => rows[active] ?? null,
  }
}

/** The numbers for both boxes when both were picked by tier: they cover both tiers in full. */
export function coverBoth(a: Tier, b: Tier): { min: number; max: number } {
  return { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) }
}
