import { formatPriceTooltip } from '../currency-short-labels'

/** PoE2 exchange rates the price check already holds (the same poe.ninja
 *  numbers behind the header's "N = 1 divine" chip), used to show what a
 *  listing costs in Chaos Orbs. */
export interface ChaosRates {
  /** Exalted Orbs per Divine Orb. */
  exaltedPerDivine?: number
  /** Chaos Orbs per Divine Orb. */
  chaosPerDivine?: number
}

/** A listing's price in Chaos Orbs, or null when it is already in chaos, the
 *  rates are missing, or the currency has no rate here. */
export function toChaosEquivalent(
  amount: number,
  currency: string,
  rates: ChaosRates | null | undefined,
): number | null {
  const chaos = rates?.chaosPerDivine
  if (!(amount > 0) || chaos == null || !(chaos > 0)) return null
  if (currency === 'divine') return amount * chaos
  if (currency === 'exalted') {
    const ex = rates?.exaltedPerDivine
    return ex != null && ex > 0 ? (amount * chaos) / ex : null
  }
  return null
}

/** Whole chaos from 10 up (with thousands separators), one decimal below. */
export function formatChaos(value: number): string {
  if (value >= 10) return Math.round(value).toLocaleString('en-US')
  return String(parseFloat(value.toFixed(1)))
}

/** A listing price's hover text: "8 div", plus " ≈ 200 c" when it converts. */
export function priceTooltip(amount: number, currency: string, rates: ChaosRates | null | undefined): string {
  const base = formatPriceTooltip(amount, currency)
  const chaos = toChaosEquivalent(amount, currency, rates)
  return chaos == null ? base : `${base} \u2248 ${formatPriceTooltip(formatChaos(chaos), 'chaos')}`
}
