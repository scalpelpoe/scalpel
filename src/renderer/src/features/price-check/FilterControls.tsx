import { type Dispatch, type MouseEvent, type SetStateAction, useState } from 'react'
import { Down, Right } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import { FilterChip } from '../../components/primitives/FilterChip'
import { getChipColor, INFLUENCE_ICONS, MINMAX_CHIP_IDS, TERNARY_CHIP_IDS } from './constants'
import { adjustStatRange, isItemChip, setExactRoll } from './stat-ranges'
import { setFractureConstraint, toggleFilterAt } from './toggle-filter'
import type { StatFilter } from './types'

interface Props {
  filters: StatFilter[]
  setFilters: Dispatch<SetStateAction<StatFilter[]>>
}

/** Whether any stat has a roll to snap to, and whether every checked one is on it. */
function exactState(filters: StatFilter[]): { available: boolean; exact: boolean } {
  const stats = filters.filter((f) => !isItemChip(f) && f.value != null)
  return {
    available: stats.length > 0,
    exact: stats.every((f) => !f.enabled || (f.min ?? f.max) === f.value),
  }
}

/** Exact as a chip-row chip, for when the nudger (which has its own) is off. */
export function ExactChip({ filters, setFilters }: Props): JSX.Element | null {
  const { available, exact } = exactState(filters)
  if (!available) return null
  return (
    <FilterChip
      compact
      label={m.price_check_exact_values()}
      active={exact}
      onClick={() => setFilters((prev) => prev.map(setExactRoll))}
    />
  )
}

/** The nudger: -10% / Exact / +10%. */
export function StatRangeButtons({ filters, setFilters }: Props): JSX.Element | null {
  const { available, exact } = exactState(filters)
  const canChange = (direction: -1 | 1): boolean => filters.some((f) => adjustStatRange(f, direction) !== f)
  const lower = canChange(-1)
  const raise = canChange(1)
  if (!available && !lower && !raise) return null

  const adjustButton = (direction: -1 | 1, enabled: boolean): JSX.Element => (
    <button
      type="button"
      className="h-[18px] min-h-0 rounded-none px-1.5 py-0 text-[10px] leading-none font-semibold tabular-nums disabled:opacity-40 disabled:cursor-default enabled:hover:text-accent focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-accent"
      title={direction === 1 ? m.price_check_raise_bounds() : m.price_check_lower_bounds()}
      disabled={!enabled}
      onClick={() => setFilters((prev) => prev.map((f) => adjustStatRange(f, direction)))}
    >
      {direction === 1 ? '+10%' : '−10%'}
    </button>
  )
  return (
    <div className="flex shrink-0 ml-auto gap-px rounded overflow-hidden">
      {adjustButton(-1, lower)}
      {available && (
        <button
          type="button"
          className="h-[18px] min-h-0 rounded-none px-1.5 py-0 text-[10px] leading-none font-semibold aria-pressed:text-accent hover:text-accent focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-accent"
          aria-pressed={exact}
          onClick={() => setFilters((prev) => prev.map(setExactRoll))}
        >
          {m.price_check_exact()}
        </button>
      )}
      {adjustButton(1, raise)}
    </div>
  )
}

export function isItemChipActive(f: StatFilter): boolean {
  // In particular, Corrupted: No is an active constraint with enabled=false.
  return TERNARY_CHIP_IDS.has(f.id) || MINMAX_CHIP_IDS.has(f.id) ? f.chipState != null : f.enabled
}

/** Exact width in layout pixels. offsetWidth rounds, which can grow a chip and wrap
 *  its neighbours; getBoundingClientRect includes the overlay's scale. */
function layoutWidth(el: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(el).width) || 0
}

export function ItemFilterChips({ filters, setFilters }: Props): JSX.Element | null {
  const [expanded, setExpanded] = useState(false)
  // The chip under the pointer stays put while it is cycled through its off state,
  // even when collapsed. Its width is held too: losing the badge would otherwise
  // shrink the chip out from under the pointer and end the hover.
  const [held, setHeld] = useState<{ index: number; width: number } | null>(null)
  const chips = filters.map((f, i) => ({ f, i })).filter(({ f }) => isItemChip(f))
  if (!chips.length) return null
  const active = chips.filter(({ f }) => isItemChipActive(f))
  const collapsible = chips.length > 2 && (active.length < chips.length || expanded)

  const visible =
    collapsible && !expanded ? chips.filter(({ f, i }) => isItemChipActive(f) || held?.index === i) : chips

  const holdProps = (index: number): React.HTMLAttributes<HTMLSpanElement> => ({
    className: 'flex [&>button]:flex-1',
    style: held?.index === index ? { minWidth: held.width } : undefined,
    onMouseEnter: (e: MouseEvent<HTMLSpanElement>) => setHeld({ index, width: layoutWidth(e.currentTarget) }),
    onMouseLeave: () => setHeld(null),
    onClickCapture: (e: MouseEvent<HTMLSpanElement>) => {
      const width = layoutWidth(e.currentTarget)
      setHeld((h) => (h?.index === index ? { index, width: Math.max(h.width, width) } : h))
    },
  })

  function cycle(i: number, next: StatFilter['chipState']): void {
    if (filters[i].autoFracture != null) {
      setFilters((prev) => setFractureConstraint(prev, next))
      return
    }
    setFilters((prev) =>
      prev.map((f, j) => {
        if (j !== i) return f
        if (TERNARY_CHIP_IDS.has(f.id)) return { ...f, chipState: next }
        if (next === 'min') return { ...f, chipState: next, enabled: true, min: f.value, max: null }
        if (next === 'max') return { ...f, chipState: next, enabled: true, min: null, max: f.value }
        return { ...f, chipState: undefined, enabled: false }
      }),
    )
  }

  return (
    <div data-dock-item tabIndex={-1} className="flex flex-wrap items-center gap-1">
      {collapsible && (
        <button
          type="button"
          className="flex items-center gap-1 min-h-6 px-1.5 rounded-md text-[11px] font-semibold hover:text-accent focus-visible:ring-2 focus-visible:ring-accent"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? <Down size={12} /> : <Right size={12} />}
          {m.price_check_item_filters()}
          <span className="text-text-dim tabular-nums">
            {active.length}/{chips.length}
          </span>
        </button>
      )}
      {visible.map(({ f, i }) => (
        <span key={i} {...holdProps(i)}>
          {TERNARY_CHIP_IDS.has(f.id) || MINMAX_CHIP_IDS.has(f.id) ? (
            <FilterChip
              compact
              label={f.text}
              mode={MINMAX_CHIP_IDS.has(f.id) ? 'minmax' : 'yesno'}
              state={f.chipState}
              onChange={(next) => cycle(i, next)}
            />
          ) : (
            <FilterChip
              compact
              label={f.text}
              active={f.enabled}
              onClick={() => setFilters((prev) => toggleFilterAt(prev, i))}
              color={getChipColor(f.id)}
              icon={INFLUENCE_ICONS[f.id]}
            />
          )}
        </span>
      ))}
    </div>
  )
}
