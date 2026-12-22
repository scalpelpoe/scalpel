import { t } from '../messages'
import type { SiteSelectors } from './selectors'

export const UNTITLED_SEARCH = t('search_untitled')

// The search panel's Vue multiselect markup (same on all three sites, see test/fixtures).
const PANEL = '.search-panel'
const ITEM_SEARCH = '.search-left'
const TYPE_GROUP = '.search-advanced-items .filter-group'
const PROPERTY = '.filter-property'
/** A multiselect the user (or the URL's query) moved off its default. */
const SET_SELECT = '.multiselect.modified'
const SELECTED_LABEL = '.multiselect__single'

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

/**
 * A title for the search on screen, from what the user sees selected:
 * the picked item name, else the set type filters ("Ring (Rare)"), else the typed
 * item search text, else "Untitled search". Selections are read from rendered labels, not input values,
 * since Vue keeps the inputs empty once a choice is made.
 */
export function recommendTitle(doc: Document, sel: SiteSelectors): string {
  const panel = doc.querySelector(PANEL)
  if (!panel) return UNTITLED_SEARCH

  const search = panel.querySelector(ITEM_SEARCH)
  const itemName = text(search?.querySelector(SELECTED_LABEL))
  if (itemName) return itemName

  // The first filter group is Type Filters: category, rarity, then the rest in page order.
  const group = panel.querySelector(TYPE_GROUP)
  const labels: string[] = []
  for (const prop of group?.querySelectorAll(PROPERTY) ?? []) {
    if (!prop.querySelector(sel.filterLabel)) continue
    const select = prop.querySelector(SET_SELECT)
    const label = text(select?.querySelector(SELECTED_LABEL))
    if (label) labels.push(label)
  }
  if (labels.length > 0) {
    const [head, ...rest] = labels
    return rest.length > 0 ? `${head} (${rest.join(', ')})` : head
  }

  const typed = (search?.querySelector('input') as HTMLInputElement | null)?.value.trim()
  return typed || UNTITLED_SEARCH
}
