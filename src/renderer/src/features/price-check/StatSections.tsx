import { useRef } from 'react'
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

// Centre the divider on the 24px controls even with enlarged type.
const LINE_TOP = 'max(12px, 0.75em)'

/** List background when labels are on: it starts at the first label's line, so that
 *  line is the list's top edge. */
export const LABELED_LIST_STYLE = {
  background: `linear-gradient(transparent ${LINE_TOP}, rgba(0,0,0,0.2) ${LINE_TOP})`,
}

/** A thin line with the section name and its collapse chevron breaking it near the left
 *  edge. The background switches from the row above's stripe to the row below's exactly
 *  at the line. `above` / `below` are null where no row touches the label. */
export function SectionLabel({
  section,
  above,
  below,
  collapsed,
  activeCount,
  onClear,
  onToggle,
}: {
  section: StatSection
  above: number | null
  below: number | null
  collapsed: boolean
  activeCount: number
  onClear: () => void
  onToggle: () => void
}): JSX.Element {
  const stripe = (row: number | null): string => (row == null ? 'transparent' : zebraRowBg(row))
  const disclosure = useRef<HTMLButtonElement>(null)
  const Chevron = collapsed ? Right : Down
  return (
    <div
      className="flex items-center gap-1.5 min-h-6 select-none"
      style={{ background: `linear-gradient(${stripe(above)} ${LINE_TOP}, ${stripe(below)} ${LINE_TOP})` }}
    >
      <span className="h-px w-1.5 bg-white/15" />
      <button
        ref={disclosure}
        type="button"
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="flex items-center flex-wrap min-w-0 break-words min-h-6 gap-1 px-1 py-0 bg-transparent text-[12px] font-semibold uppercase tracking-wider text-text-dim hover:text-text"
      >
        {LABELS[section]()}
        {collapsed && activeCount > 0 && (
          <span className="normal-case tracking-normal text-accent">
            {m.price_check_active_count({ count: activeCount })}
          </span>
        )}
        <Chevron size={9} theme="outline" fill="currentColor" className="flex" />
      </button>
      <span className="h-px flex-1 bg-white/15" />
      {activeCount > 0 && (
        <button
          type="button"
          className="min-h-6 shrink-0 mr-2 px-2 py-0 bg-transparent text-[12px] text-text-dim hover:text-text"
          aria-label={m.price_check_clear_section({ section: LABELS[section]() })}
          onClick={() => {
            disclosure.current?.focus({ preventScroll: true })
            onClear()
          }}
        >
          {m.price_check_clear()}
        </button>
      )}
    </div>
  )
}
