/** Whether the Currency Exchange dashboard takes over the results area, and
 *  whether the bulk trade search should still fire automatically.
 *
 *  Three-state `details` is load-bearing: `undefined` means the request is still
 *  in flight, `null` means it resolved with nothing. Auto-searching on
 *  `undefined` would race -- we'd burn a trade request and then hide its results
 *  a moment later when the panel took over. */
import type { ExchangeDetails } from '@shared/contracts/exchange'
import { primaryCurrencySwap } from '../../shared/trade-settings'

export interface ExchangeViewState {
  /** null while the bulk-routing check is still running. */
  isBulk: boolean | null
  /** undefined while in flight, null when there's no exchange data. */
  details: ExchangeDetails | null | undefined
}

export function shouldShowExchangePanel({ isBulk, details }: ExchangeViewState): boolean {
  return isBulk === true && details != null
}

/** Only bulk items that resolved to no exchange data auto-search. Everything
 *  else either has the panel, is still deciding, or is on the regular search
 *  path. */
export function shouldAutoBulkSearch({ isBulk, details }: ExchangeViewState): boolean {
  return isBulk === true && details === null
}

/** Most valuable first. PoE1 pairs never include exalted. */
const CURRENCY_BY_VALUE = ['divine', 'chaos', 'exalted']

/** Which pair the exchange panel opens on: the most valuable currency the item is
 *  worth at least one of, else the least valuable one. poe.ninja's own order can't be
 *  used, since PoE2 puts divine first and prices a Scroll of Wisdom at 1/12003. */
export function defaultPairIndex({ name, pairs }: ExchangeDetails, version: 1 | 2): number {
  const swap = primaryCurrencySwap(name, version)
  const swapIndex = pairs.findIndex((p) => p.currency === swap)
  if (swapIndex >= 0) return swapIndex

  const ranked = CURRENCY_BY_VALUE.map((c) => pairs.findIndex((p) => p.currency === c)).filter((i) => i >= 0)
  return ranked.find((i) => pairs[i].rate >= 1) ?? ranked[ranked.length - 1] ?? 0
}
