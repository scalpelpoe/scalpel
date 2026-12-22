import { Down, Right } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import { zebraRowBg } from '../../shared/utils'
import { isItemChip } from './stat-ranges'
import type { StatFilter } from './types'

export type StatSection =
  | 'defence'
  | 'weapon'
  | 'pseudo'
  | 'enchant'
  | 'rune'
  | 'implicit'
  | 'explicit'
  | 'skill'
  | 'room'
  | 'property'

const SECTION_BY_TYPE: Record<string, StatSection> = {
  defence: 'defence',
  weapon: 'weapon',
  pseudo: 'pseudo',
  enchant: 'enchant',
  imbued: 'enchant',
  rune: 'rune',
  implicit: 'implicit',
  skill: 'skill',
  mercenary: 'skill',
  temple: 'room',
  'temple-key': 'room',
  // The matcher files levels, map stats and other printed properties under these.
  gem: 'property',
  map: 'property',
  heist: 'property',
  currency: 'property',
  ultimatum: 'property',
}

/** Crafted, fractured and relic mods, and any type not listed, are explicits. */
export function statSection(type: string): StatSection {
  return SECTION_BY_TYPE[type] ?? 'explicit'
}

/** Keep each section together, in order of first appearance, so no label repeats.
 *  Row order within a section is unchanged. */
export function groupBySection<T extends { f: StatFilter }>(rows: T[]): T[] {
  const sections = new Map<StatSection, T[]>()
  for (const row of rows) {
    const section = statSection(row.f.type)
    const group = sections.get(section)
    if (group) group.push(row)
    else sections.set(section, [row])
  }
  return [...sections.values()].flat()
}

/** Untick every row of a section, including rows hidden behind "more filters". */
export function uncheckSection(filters: StatFilter[], section: StatSection): StatFilter[] {
  return filters.map((f) =>
    f.enabled && !isItemChip(f) && statSection(f.type) === section ? { ...f, enabled: false } : f,
  )
}

/** Drop collapsed sections that have a ticked row again (Reset, a preset chip, the
 *  warrant auto-narrowing), so an active filter is never hidden. Same set if none do. */
export function reopenActiveSections(
  collapsed: ReadonlySet<StatSection>,
  filters: StatFilter[],
): ReadonlySet<StatSection> {
  const active = new Set(filters.filter((f) => f.enabled && !isItemChip(f)).map((f) => statSection(f.type)))
  const next = [...collapsed].filter((section) => !active.has(section))
  return next.length === collapsed.size ? collapsed : new Set(next)
}

const LABELS: Record<StatSection, () => string> = {
  defence: m.price_check_section_defence,
  weapon: m.price_check_section_weapon,
  pseudo: m.price_check_section_pseudo,
  enchant: m.price_check_section_enchant,
  rune: m.price_check_section_rune,
  implicit: m.price_check_section_implicit,
  explicit: m.price_check_section_explicit,
  skill: m.price_check_section_skill,
  room: m.price_check_section_room,
  property: m.price_check_section_property,
}

// Distance from the label's top edge to its line: pt-1.5 (6px) plus half the 9px text.
const LINE_TOP = 10
// An unchecked StatFilterRow is drawn at 0.4 opacity, stripe included: 0.02 * 0.4.
const FADED_STRIPE = 'rgba(255,255,255,0.008)'

/** List background when labels are on: it starts at the first label's line, so that
 *  line is the list's top edge. The margin absorbs the label's top padding. */
export const LABELED_LIST_STYLE = {
  background: `linear-gradient(transparent ${LINE_TOP}px, rgba(0,0,0,0.2) ${LINE_TOP}px)`,
  marginTop: -6,
}

/** A drawn row next to a label, with its position in the zebra striping. */
export interface LabelNeighbor {
  f: StatFilter
  rowIdx: number
}

/** A thin line with the section name and its collapse chevron breaking it near the left
 *  edge. The background switches from the row above's stripe to the row below's exactly
 *  at the line. `above` / `below` are null where no row touches the label. */
export function SectionLabel({
  section,
  above,
  below,
  fadeUnchecked,
  collapsed,
  onToggle,
}: {
  section: StatSection
  above: LabelNeighbor | null
  below: LabelNeighbor | null
  fadeUnchecked: boolean
  collapsed: boolean
  onToggle: () => void
}): JSX.Element {
  const stripe = (row: LabelNeighbor | null): string =>
    row ? zebraRowBg(row.rowIdx, fadeUnchecked && !row.f.enabled ? FADED_STRIPE : undefined) : 'transparent'
  const Chevron = collapsed ? Right : Down
  return (
    <div
      className="flex items-center gap-1.5 pt-1.5 pb-0.5 select-none"
      style={{ background: `linear-gradient(${stripe(above)} ${LINE_TOP}px, ${stripe(below)} ${LINE_TOP}px)` }}
    >
      <span className="h-px w-1.5 bg-white/15" />
      {/* The ::before widens the click target without making the label taller. */}
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="relative flex items-center gap-1 p-0 rounded-none bg-transparent hover:bg-transparent active:bg-transparent text-[9px] leading-none font-semibold uppercase tracking-wider text-text-dim hover:text-text before:absolute before:-inset-x-1.5 before:-top-1.5 before:-bottom-0.5 before:content-['']"
      >
        {LABELS[section]()}
        <Chevron size={9} theme="outline" fill="currentColor" className="flex" />
      </button>
      <span className="h-px flex-1 bg-white/15" />
    </div>
  )
}
