import { useRef } from 'react'
import { CloseSmall } from '@icon-park/react'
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

/** Clearing changes the selection. The regular search snapshot controls when rows disappear. */
export function SectionLabel({
  section,
  rowIdx,
  active,
  onClear,
}: {
  section: StatSection
  rowIdx: number
  active: boolean
  onClear: () => void
}): JSX.Element {
  const heading = useRef<HTMLSpanElement>(null)
  const label = LABELS[section]()
  const clear = m.price_check_clear_section({ section: label })
  const above = rowIdx === 0 ? 'transparent' : zebraRowBg(rowIdx - 1)
  return (
    <div
      className="flex items-center gap-1 min-h-6 pl-2 select-none"
      style={{ background: `linear-gradient(${above} ${LINE_TOP}, ${zebraRowBg(rowIdx)} ${LINE_TOP})` }}
    >
      {active ? (
        <button
          type="button"
          className="size-6 min-h-[1em] min-w-[1em] shrink-0 grid place-items-center p-0 text-[18px] bg-transparent text-text-dim hover:text-text"
          aria-label={clear}
          title={clear}
          onClick={() => {
            // The button disappears once its last checked row is cleared.
            heading.current?.focus({ preventScroll: true })
            onClear()
          }}
        >
          <CloseSmall size="1em" theme="outline" fill="currentColor" className="flex" aria-hidden />
        </button>
      ) : (
        <span className="h-px w-6 min-w-[1em] shrink-0 text-[18px] bg-white/15" />
      )}
      <span
        ref={heading}
        tabIndex={-1}
        className="min-w-0 break-words text-[12px] font-semibold uppercase tracking-wider text-text-dim"
      >
        {label}
      </span>
      <span className="h-px flex-1 bg-white/15" />
    </div>
  )
}
