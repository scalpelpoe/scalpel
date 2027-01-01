import { revealSimilar } from '../enhancers/regroup-similars'
import type { SiteSelectors } from '../site/selectors'

const FLASH_MS = 2000

/** The ids of the listings that have a row in the results. */
export function shownIds(doc: Document, sel: Pick<SiteSelectors, 'resultRow' | 'rowIdAttr'>): Set<string | null> {
  return new Set([...doc.querySelectorAll(sel.resultRow)].map((row) => row.getAttribute(sel.rowIdAttr)))
}

/** Scrolls to a listing in the results and marks it for a moment. Does nothing when the page no longer has it. */
export function showListing(doc: Document, sel: Pick<SiteSelectors, 'resultRow' | 'rowIdAttr'>, id: string): void {
  for (const row of doc.querySelectorAll<HTMLElement>(sel.resultRow)) {
    if (row.getAttribute(sel.rowIdAttr) !== id) continue
    revealSimilar(row)
    row.scrollIntoView({ block: 'center' })
    // Drawn inside the row: the site clips what is outside. The color is --accent, which the site's page doesn't have.
    row.animate(
      [
        { outline: '2px solid #c8a96e', outlineOffset: '-2px' },
        { outline: '2px solid transparent', outlineOffset: '-2px' },
      ],
      { duration: FLASH_MS, easing: 'ease-in' },
    )
    return
  }
}
