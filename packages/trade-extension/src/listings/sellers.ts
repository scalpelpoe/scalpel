import type { Rates } from '../background/prices'
import type { Game } from '../site/location'
import type { Listing } from './types'

export type SellerSort = 'count' | 'total'

export interface Amount {
  amount: number
  currency: string
}

export interface SellerTotal {
  /** What to show. */
  amounts: Amount[]
  /** True when converted. */
  approx: boolean
  /** Listings without a price. */
  unpriced: number
  /** For sorting only: the worth in the base currency, or in the one currency that all sellers use. Null when unknown. */
  value: number | null
}

export interface Seller {
  account: string
  listings: Listing[]
  total: SellerTotal
}

const BASE_CURRENCY: Record<Game, string> = { poe1: 'chaos', poe2: 'exalted' }

/** Removes float noise, so 0.1 + 0.2 is 0.3. */
const clean = (n: number) => Number(n.toPrecision(12))

export function totalOf(listings: readonly Listing[], rates: Rates | null, game: Game): SellerTotal {
  const sums = new Map<string, number>()
  let unpriced = 0
  for (const { price } of listings) {
    if (price) sums.set(price.currency, (sums.get(price.currency) ?? 0) + price.amount)
    else unpriced++
  }
  const amounts = [...sums].map(([currency, amount]) => ({ currency, amount: clean(amount) }))

  let worth: number | null = null
  if (rates && rates.game === game) {
    worth = 0
    for (const { currency, amount } of amounts) {
      // Currency ids come from the page: own keys only, never Object.prototype's.
      const unit = Object.hasOwn(rates.chaosValue, currency) ? rates.chaosValue[currency] : 0
      if (!(unit > 0)) {
        worth = null
        break
      }
      worth += amount * unit
    }
    if (worth !== null) worth = clean(worth)
  }
  const value = unpriced > 0 ? null : worth

  if (amounts.length < 2 || !rates || worth === null) return { amounts, approx: false, unpriced, value }
  const converted =
    worth >= rates.chaosPerDivine
      ? { currency: 'divine', amount: clean(worth / rates.chaosPerDivine) }
      : { currency: BASE_CURRENCY[game], amount: worth }
  return { amounts: [converted], approx: true, unpriced, value }
}

const byCount = (a: Seller, b: Seller) => b.listings.length - a.listings.length

function byTotal(a: Seller, b: Seller): number {
  const x = a.total.value
  const y = b.total.value
  if (x === y) return byCount(a, b)
  if (x === null) return 1
  if (y === null) return -1
  return x - y
}

export function hasRepeatSeller(listings: readonly Listing[]): boolean {
  return new Set(listings.map((l) => l.seller.account)).size < listings.length
}

/** Sellers with two or more of `listings`, which are in search order. */
export function groupSellers(
  listings: readonly Listing[],
  rates: Rates | null,
  game: Game,
  sort: SellerSort,
): Seller[] {
  const byAccount = new Map<string, Listing[]>()
  for (const l of listings) {
    const own = byAccount.get(l.seller.account)
    if (own) own.push(l)
    else byAccount.set(l.seller.account, [l])
  }
  const sellers: Seller[] = []
  for (const [account, own] of byAccount) {
    if (own.length > 1) sellers.push({ account, listings: own, total: totalOf(own, rates, game) })
  }
  // With one currency between all that can be ranked, the totals compare without rates.
  const priced = sellers.map((s) => s.total).filter((total) => total.unpriced === 0)
  if (new Set(priced.flatMap((total) => total.amounts.map((a) => a.currency))).size === 1) {
    for (const total of priced) total.value = total.amounts[0].amount
  }
  return sellers.sort(sort === 'total' ? byTotal : byCount)
}
