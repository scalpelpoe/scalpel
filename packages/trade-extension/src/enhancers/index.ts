import type { Enhancer } from '../content/enhancers'
import type { PinsState } from '../pins/store'
import type { SearchedNumbers } from '../mod-tiers/searched-numbers'
import type { PersistedStore } from '../storage/persist'
import { type AddModsDeps, createAddMods } from './add-mods'
import { createEquivalentPricing } from './equivalent-pricing'
import { type CopyItemDeps, createCopyItem } from './copy-item'
import { createHighlightStats } from './highlight-stats'
import { createItemLinks } from './item-links'
import { magebloodLegacies } from './mageblood-legacies'
import { maxSockets } from './max-sockets'
import { createOneLine } from './one-line'
import { createPinnable } from './pinnable'
import { createRegroupSimilars } from './regroup-similars'
import { createTierBadges, defaultGetTierContext } from './tier-badges'

export interface EnhancerDeps {
  /** The content script's pins store, shared with the sidebar through storage. */
  pins: PersistedStore<PinsState>
  copy: CopyItemDeps
  searchBar: AddModsDeps
  searchedNumbers: SearchedNumbers
}

/** Every row enhancer, in the order they decorate a row. Names match `Settings['enhancers']`. */
export function createAllEnhancers({ pins, copy, searchBar, searchedNumbers }: EnhancerDeps): Enhancer[] {
  return [
    createEquivalentPricing(),
    createHighlightStats(),
    createRegroupSimilars(),
    maxSockets,
    createPinnable(pins),
    createItemLinks(),
    createCopyItem(copy),
    createTierBadges({ getTierContext: defaultGetTierContext, searchedNumbers }),
    magebloodLegacies,
    createAddMods(searchBar),
    // Last, so its arrow ends the line.
    createOneLine(),
  ]
}
