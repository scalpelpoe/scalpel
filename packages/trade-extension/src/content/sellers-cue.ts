import type { StoreApi } from 'zustand/vanilla'
import { hasRepeatSeller } from '../listings/sellers'
import type { ListingStore } from '../listings/store'
import type { LayoutState } from '../sidebar/layout-state'

/**
 * Says when the Sellers page has something the player has not looked at: on with the first seller that has two
 * listings, off once the page is open. Only a new search turns it on again, so it does not come back on every scroll.
 */
export function watchSellers(
  listings: Pick<ListingStore, 'loaded' | 'onChange'>,
  layout: StoreApi<LayoutState>,
  onCue: (on: boolean) => void,
): () => void {
  let seen = false
  let cued = false
  const update = () => {
    const loaded = listings.loaded()
    if (loaded.length === 0) seen = false
    const ready = !seen && hasRepeatSeller(loaded)
    const { collapsed, page } = layout.getState()
    if (ready && !collapsed && page === 'sellers') seen = true
    const on = ready && !seen
    if (on === cued) return
    cued = on
    onCue(on)
  }
  const offListings = listings.onChange(update)
  const offLayout = layout.subscribe(update)
  update()
  return () => {
    offListings()
    offLayout()
  }
}
