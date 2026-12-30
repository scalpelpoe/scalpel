import { removeItemModsMarks } from './item-mods-chip'
import { removeTierChevrons } from './tier-chevron'
import { removeTierLists } from './tier-list'

/** A DOM event reaches the content script of another copy at once, before the new one adds anything. */
const STARTED = 'scalpel-trade-item-mods-started'

/**
 * An update of the extension can leave an earlier copy of the content script in the page. Firefox ends it, but what it
 * added stays. In Chrome it goes on without a background; should a new copy start next to it, both would take the same
 * backtick. So a new copy tells it to stop, and then removes what a dead one left. Typing a tier takes keys too, and
 * goes along. Call it before anything else of the two starts. `stop` runs when a later copy does the same. Returns the
 * function that stops listening for one.
 */
export function takeOverItemMods(doc: Document, stop: () => void): () => void {
  doc.dispatchEvent(new Event(STARTED))
  removeItemModsMarks(doc)
  removeTierLists(doc)
  removeTierChevrons(doc)
  doc.addEventListener(STARTED, stop)
  return () => doc.removeEventListener(STARTED, stop)
}
