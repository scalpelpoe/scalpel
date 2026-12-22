import type { Rates } from '../background/prices'
import { type Enhancer, isEnabled } from '../content/enhancers'
import { type MessageKey, t } from '../messages'
import { currencyIconUrl } from '../sidebar/folder-icons'
import type { Game } from '../site/location'
import { type Equivalent, equivalentsOf } from './equivalent-format'
import { addChips, createBadge, removeChips } from './row-ui'

export interface EquivalentPricingDeps {
  getRates(game: Game, league: string): Promise<Rates | null>
}

const DECO_ATTR = 'data-st-equivalent'

/** Asks the background for rates; any failure (rejected message, no chrome.runtime) resolves to null. */
export const defaultGetRates = async (game: Game, league: string): Promise<Rates | null> => {
  try {
    const rt = (globalThis as { chrome?: { runtime?: { sendMessage?: (m: unknown) => Promise<unknown> } } }).chrome
      ?.runtime
    if (!rt?.sendMessage) return null
    return ((await rt.sendMessage({ type: 'getRates', game, league })) as Rates | null | undefined) ?? null
  } catch {
    return null
  }
}

/** "= 2.5x" and the currency's icon; its name when there is no icon to show. */
function chipFor(doc: Document, game: Game, { currency, text }: Equivalent): HTMLElement {
  const name = t(`currency_${currency}` as MessageKey)
  const chip = createBadge(doc, text, name)
  const src = currencyIconUrl(game, currency)
  if (src) {
    const img = doc.createElement('img')
    img.src = src
    img.alt = name
    chip.append(img)
  } else chip.append(` ${name}`)
  return chip
}

export function createEquivalentPricing(deps: EquivalentPricingDeps = { getRates: defaultGetRates }): Enhancer {
  let rates: Rates | null = null
  let token = 0
  const self: Enhancer = {
    name: 'equivalentPricing',
    async prepare(ctx) {
      const mine = ++token
      rates = null
      // Off: no background or poe.ninja traffic. Turning it on re-runs this prepare.
      if (!isEnabled(self, ctx)) return
      const r = await deps.getRates(ctx.location.game, ctx.location.league)
      // A newer prepare (league change) owns the slot; drop this result.
      if (mine === token) rates = r
    },
    apply(row, listing, ctx) {
      removeChips(row, DECO_ATTR)
      if (!rates || !listing.price) return
      if (rates.league !== ctx.location.league || rates.game !== ctx.location.game) return
      const { game } = ctx.location
      const equivalents = equivalentsOf(listing.price, rates, game)
      if (equivalents.length === 0 || !row.querySelector(ctx.selectors.priceBlock)) return
      const chips = equivalents.map((e) => chipFor(row.ownerDocument, game, e))
      addChips(row, ctx, DECO_ATTR, chips, { first: true })
    },
    cleanup(row) {
      removeChips(row, DECO_ATTR)
    },
  }
  return self
}
