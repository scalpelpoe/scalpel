import type { Enhancer } from '../content/enhancers'
import type { PinsState } from '../pins/store'
import type { PersistedStore } from '../storage/persist'
import { createEquivalentPricing } from './equivalent-pricing'
import { type CopyItemDeps, createCopyItem } from './copy-item'
import { createHighlightStats } from './highlight-stats'
import { createItemLinks } from './item-links'
import { magebloodLegacies } from './mageblood-legacies'
import { maxSockets } from './max-sockets'
import { createOneLine } from './one-line'
import { createPinnable } from './pinnable'
import { createRegroupSimilars } from './regroup-similars'
import { createTierBadges } from './tier-badges'

export interface EnhancerDeps {
  /** The content script's pins store, shared with the sidebar through storage. */
  pins: PersistedStore<PinsState>
  copy: CopyItemDeps
}

/** Every row enhancer, in the order they decorate a row. Names match `Settings['enhancers']`. */
export function createAllEnhancers({ pins, copy }: EnhancerDeps): Enhancer[] {
  return [
    createEquivalentPricing(),
    createHighlightStats(),
    createRegroupSimilars(),
    maxSockets,
    createPinnable(pins),
    createItemLinks(),
    createCopyItem(copy),
    createTierBadges(),
    magebloodLegacies,
    // Last, so its arrow ends the line.
    createOneLine(),
  ]
}
