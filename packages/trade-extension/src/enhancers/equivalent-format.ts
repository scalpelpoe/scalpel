import type { Rates } from '../background/prices'
import { t } from '../messages'
import type { Game } from '../site/location'

/** The currencies a price is converted to, in chip order: divine, then the game's everyday currency. */
export const EQUIVALENT_CURRENCIES: Record<Game, readonly string[]> = {
  poe1: ['divine', 'chaos', 'exalted'],
  poe2: ['divine', 'exalted', 'chaos'],
}

export interface Equivalent {
  /** Trade-site currency id. */
  currency: string
  text: string
}

/** Below this the rounded amount would read as 0. */
const SMALLEST = 0.01

function amountText(n: number, currency: string): string {
  if (n < SMALLEST) return t('price_equivalent_tiny')
  // A divine is worth a lot, so it keeps its decimals longer than the others.
  const maximumFractionDigits = n >= 1000 ? 0 : currency === 'divine' ? 2 : n >= 100 ? 0 : n >= 10 ? 1 : 2
  return t('price_equivalent', { value: n.toLocaleString('en-US', { maximumFractionDigits }) })
}

/**
 * What a price is worth in divine, chaos and exalted, without the currency it is listed in. Pure.
 * Empty when the price or its currency has no usable rate, or the rates are for the other game;
 * a target currency without a rate is left out.
 */
export function equivalentsOf(price: { amount: number; currency: string }, rates: Rates, game: Game): Equivalent[] {
  if (rates.game !== game) return []
  // Currency ids come from the listing (page-forgeable): own keys only, never Object.prototype's.
  const valueOf = (id: string) => (Object.hasOwn(rates.chaosValue, id) ? rates.chaosValue[id] : 0)
  const unit = valueOf(price.currency)
  if (!(price.amount > 0) || !Number.isFinite(price.amount) || !(unit > 0)) return []
  const out: Equivalent[] = []
  for (const currency of EQUIVALENT_CURRENCIES[game]) {
    const target = valueOf(currency)
    if (currency === price.currency || !(target > 0)) continue
    out.push({ currency, text: amountText((price.amount * unit) / target, currency) })
  }
  return out
}
