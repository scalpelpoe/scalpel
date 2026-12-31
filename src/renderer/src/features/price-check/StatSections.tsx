import { syncFractureChip } from '@shared/price-fractures'
import { useRef } from 'react'
import { Close } from '@icon-park/react'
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
  const rows = filters.map((f) =>
    f.enabled && !isItemChip(f) && statSection(f.type) === section ? { ...f, enabled: false } : f,
  )
  return section === 'explicit' ? syncFractureChip(rows) : rows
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
export const LINE_TOP = 'max(12px, 0.75em)'

export function sectionLabel(section: StatSection): string {
  return LABELS[section]()
}

/** Active filters in a category, beside its name. */
export function DockCount({ count }: { count: number }): JSX.Element {
  return <span className="ml-1 tabular-nums text-accent">{count}</span>
}

/** Clearing changes the selection. The regular search snapshot controls when rows disappear.
 *
 *  CategoryBar drives the `--dock-*` values as the list scrolls: the label slides along its line,
 *  swapping its clear button for the count of active filters, until it is over its place in the bar. */
export function SectionLabel({
  section,
  rowIdx,
  count,
  onClear,
}: {
  section: StatSection
  rowIdx: number
  /** Active filters in the section, including rows hidden behind "more filters". */
  count: number
  onClear: () => void
}): JSX.Element {
  const heading = useRef<HTMLSpanElement>(null)
  const label = sectionLabel(section)
  const clear = m.price_check_clear_section({ section: label })
  const above = rowIdx === 0 ? 'transparent' : zebraRowBg(rowIdx - 1)
  return (
    <div
      data-dock={section}
      className="relative flex items-center gap-1.5 min-h-6 overflow-x-clip select-none text-[12px]"
      style={{ background: `linear-gradient(${above} ${LINE_TOP}, ${zebraRowBg(rowIdx)} ${LINE_TOP})` }}
    >
      <span
        className="h-px w-1.5 shrink-0 origin-left bg-white/15"
        style={{ transform: 'scaleX(var(--dock-stub, 1))' }}
      />
      <span
        ref={heading}
        data-dock-label
        tabIndex={-1}
        // Capitals sit below the middle of their line box, so lift them onto the line.
        // Above the bar, so it stays in sight while it slides into it. With nothing active, or with reduced
        // motion, it doesn't slide there, so it goes behind.
        className={`relative ${count > 0 ? 'z-30 motion-reduce:z-auto' : ''} -top-[0.06em] min-w-0 break-words text-[12px] font-semibold uppercase tracking-wider text-text-dim`}
        style={{ transform: 'translateX(var(--dock-x, 0))', opacity: 'var(--dock-label, 1)' }}
      >
        {label}
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute left-full top-0 whitespace-nowrap pointer-events-none"
            style={{ opacity: 'var(--dock-in, 0)' }}
          >
            <DockCount count={count} />
          </span>
        )}
      </span>
      {count > 0 && (
        // The margins cancel the padding, which is only there to widen the click target.
        <button
          type="button"
          className="-mx-1 min-h-6 shrink-0 flex items-center px-1 py-0 text-[12px] bg-transparent hover:bg-transparent active:bg-transparent text-text-dim hover:text-text"
          style={{ transform: 'translateX(var(--dock-x, 0))', opacity: 'var(--dock-out, 1)' }}
          aria-label={clear}
          title={clear}
          onClick={() => {
            // The button disappears once its last checked row is cleared.
            heading.current?.focus({ preventScroll: true })
            onClear()
          }}
        >
          <Close size="0.75em" theme="outline" fill="currentColor" className="flex" aria-hidden />
        </button>
      )}
      <span
        data-dock-wire
        className="h-px flex-1 bg-white/15"
        style={{ transform: 'translateX(var(--dock-wire, 0))' }}
      />
    </div>
  )
}
