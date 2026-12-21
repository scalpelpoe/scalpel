import { type Dispatch, type SetStateAction, useState } from 'react'
import { Down, Right } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import { FilterChip } from '../../components/primitives/FilterChip'
import { getChipColor, INFLUENCE_ICONS, MINMAX_CHIP_IDS, TERNARY_CHIP_IDS } from './constants'
import { adjustStatRange, isItemChip, setExactRoll } from './stat-ranges'
import { toggleFilterAt } from './toggle-filter'
import type { StatFilter } from './types'

interface Props {
  filters: StatFilter[]
  setFilters: Dispatch<SetStateAction<StatFilter[]>>
}

export function StatRangeButtons({ filters, setFilters }: Props): JSX.Element | null {
  const stats = filters.filter((f) => !isItemChip(f) && f.value != null)
  const exact = stats.every((f) => !f.enabled || (f.min ?? f.max) === f.value)
  const canChange = (direction: -1 | 1): boolean => filters.some((f) => adjustStatRange(f, direction) !== f)
  const lower = canChange(-1)
  const raise = canChange(1)
  if (!stats.length && !lower && !raise) return null

  const adjustButton = (direction: -1 | 1, enabled: boolean): JSX.Element => (
    <button
      type="button"
      className="min-h-6 rounded-none px-2 text-[11px] font-semibold tabular-nums disabled:opacity-40 disabled:cursor-default enabled:hover:text-accent focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-accent"
      title={direction === 1 ? m.price_check_raise_bounds() : m.price_check_lower_bounds()}
      disabled={!enabled}
      onClick={() => setFilters((prev) => prev.map((f) => adjustStatRange(f, direction)))}
    >
      {direction === 1 ? '+10%' : '−10%'}
    </button>
  )
  return (
    <div className="flex gap-px rounded-md overflow-hidden">
      {adjustButton(-1, lower)}
      {stats.length > 0 && (
        <button
          type="button"
          className="min-h-6 rounded-none px-2 text-[11px] font-semibold aria-pressed:text-accent hover:text-accent focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-accent"
          aria-pressed={exact}
          onClick={() => setFilters((prev) => prev.map(setExactRoll))}
        >
          {m.price_check_exact_values()}
        </button>
      )}
      {adjustButton(1, raise)}
    </div>
  )
}

function isActive(f: StatFilter): boolean {
  // In particular, Corrupted: No is an active constraint with enabled=false.
  return TERNARY_CHIP_IDS.has(f.id) || MINMAX_CHIP_IDS.has(f.id) ? f.chipState != null : f.enabled
}

export function ItemFilterChips({ filters, setFilters }: Props): JSX.Element | null {
  const [expanded, setExpanded] = useState(false)
  const chips = filters.map((f, i) => ({ f, i })).filter(({ f }) => isItemChip(f))
  if (!chips.length) return null
  const active = chips.filter(({ f }) => isActive(f))
  const collapsible = chips.length > 2 && (active.length < chips.length || expanded)

  function cycle(i: number, next: StatFilter['chipState']): void {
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
    <div className="flex flex-wrap items-center gap-1">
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
      {(collapsible && !expanded ? active : chips).map(({ f, i }) =>
        TERNARY_CHIP_IDS.has(f.id) || MINMAX_CHIP_IDS.has(f.id) ? (
          <FilterChip
            compact
            key={i}
            label={f.text}
            mode={MINMAX_CHIP_IDS.has(f.id) ? 'minmax' : 'yesno'}
            state={f.chipState}
            onChange={(next) => cycle(i, next)}
          />
        ) : (
          <FilterChip
            compact
            key={i}
            label={f.text}
            active={f.enabled}
            onClick={() => setFilters((prev) => toggleFilterAt(prev, i))}
            color={getChipColor(f.id)}
            icon={INFLUENCE_ICONS[f.id]}
          />
        ),
      )}
    </div>
  )
}
