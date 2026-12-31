import { FilterChip } from '@renderer/components/primitives/FilterChip'
import { type PriceOption, getPriceOptions } from './search-settings'
import { m } from '@shared/paraglide/messages.js'

const CYCLE: Record<1 | 2, readonly PriceOption[]> = {
  1: ['chaos_divine', 'chaos', 'divine'],
  2: ['exalted_divine', 'exalted_chaos_divine', 'exalted_equivalent', 'exalted', 'chaos', 'divine'],
}

const LABELS: Partial<Record<PriceOption, string>> = {
  chaos_divine: 'Chaos/Div',
  exalted_divine: 'Ex/Div',
  exalted_chaos_divine: 'E/C/D',
  // Every currency, like the trade site's default "Exalted Orb Equivalent".
  exalted_equivalent: 'All',
  exalted: 'Ex',
  chaos: 'Chaos',
  divine: 'Div',
}

/** Shows this search's buyout currency and steps through the common ones on click. */
export function BuyoutCurrencyChip({
  version,
  value,
  defaultValue,
  onChange,
}: {
  version: 1 | 2
  value: PriceOption
  defaultValue: PriceOption
  onChange: (next: PriceOption) => void
}): JSX.Element {
  const fullLabel = (option: PriceOption): string =>
    getPriceOptions(version).find((o) => o.value === option)?.label ?? option
  // A default outside the common set (mirror, an "equivalent" mode) joins the
  // front so the cycle can always get back to it.
  const common = CYCLE[version]
  const cycle = common.includes(defaultValue) ? common : [defaultValue, ...common]
  // A value picked from the Settings dropdown may not be in the cycle: indexOf's
  // -1 then lands on the first entry.
  const next = cycle[(cycle.indexOf(value) + 1) % cycle.length]
  return (
    <FilterChip
      compact
      // Every label shares one grid cell, so the chip keeps the widest one's width.
      label={
        <span className="grid text-center">
          {[...new Set([...cycle, value])].map((option) => (
            <span
              key={option}
              aria-hidden={option !== value}
              style={{ gridArea: '1 / 1', visibility: option === value ? 'visible' : 'hidden' }}
            >
              {LABELS[option] ?? fullLabel(option)}
            </span>
          ))}
        </span>
      }
      active
      onClick={() => onChange(next)}
      title={m.price_check_buyout_title({ currency: fullLabel(value) })}
    />
  )
}
