import type { Enhancer } from '../content/enhancers'
import type { PinsState } from '../pins/store'
import type { PersistedStore } from '../storage/persist'
import { createEquivalentPricing } from './equivalent-pricing'
import { externalLinks } from './external-links'
import { createHighlightStats } from './highlight-stats'
import { maxSockets } from './max-sockets'
import { createOneLine } from './one-line'
import { createPinnable } from './pinnable'
import { createRegroupSimilars } from './regroup-similars'
import { createTierBadges } from './tier-badges'

export interface EnhancerDeps {
  /** The content script's pins store, shared with the sidebar through storage. */
  pins: PersistedStore<PinsState>
}

/** Every row enhancer, in the order they decorate a row. Names match `Settings['enhancers']`. */
export function createAllEnhancers({ pins }: EnhancerDeps): Enhancer[] {
  return [
    createEquivalentPricing(),
    createHighlightStats(),
    createRegroupSimilars(),
    maxSockets,
    createPinnable(pins),
    createTierBadges(),
    externalLinks,
    // Last, so its arrow ends the line.
    createOneLine(),
  ]
}
