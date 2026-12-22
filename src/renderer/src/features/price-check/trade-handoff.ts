import { lockedSuffix, TERNARY_CHIP_IDS } from '@shared/price-check-chips'
import type { PoeItem } from '@shared/types'
import { type Handoff, type HandoffFilter, linkGame } from '@shared/trade-link/protocol'
import type { StatFilter } from './types'

/** Rows whose card text is Yes/No from `enabled`. */
const YES_NO_ROWS = new Set(['misc.identified', 'misc.gem_transfigured'])

/** How a sent row reads on the card. */
function formatFilter(f: StatFilter): HandoffFilter {
  const learned = f.learned === true
  if (YES_NO_ROWS.has(f.id)) return { text: `${f.text}: ${f.enabled ? 'Yes' : 'No'}`, min: null, max: null, learned }
  // Yes/No chips go by their chip state, not `enabled`.
  if (TERNARY_CHIP_IDS.has(f.id)) return { text: f.text + lockedSuffix(f), min: null, max: null, learned }
  const text = f.option !== undefined ? f.text + lockedSuffix(f) : f.text
  return { text, min: f.min, max: f.max, learned }
}

/**
 * What the Scalpel Trade extension shows on the trade site: the item and the filters this search ran with.
 * `sentIndexes` is the search result's sentFilterIndexes, indexes into `searched`: buildTradeQuery decides
 * which rows reached the query, so only those rows go on the card.
 */
export function buildHandoff(
  version: 1 | 2,
  queryId: string,
  item: Pick<PoeItem, 'name' | 'baseType' | 'rarity'>,
  searched: StatFilter[],
  sentIndexes: readonly number[],
): Handoff {
  const sent = new Set(sentIndexes)
  return {
    game: linkGame(version),
    slug: queryId,
    name: item.name,
    baseType: item.baseType,
    rarity: item.rarity,
    filters: searched.filter((_, i) => sent.has(i)).map(formatFilter),
  }
}
