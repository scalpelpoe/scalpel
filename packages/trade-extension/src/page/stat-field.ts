import { STAT_FIELD_EVENT, type StatFieldMessage } from './messages'
import { readItem } from './stat-box'
import { takeOver } from './take-over'
import { type Component, field, findComponent, findStore } from './vue'

/**
 * The page-world half of typing a tier into a min or max box. Only the site's app knows which stat a box
 * belongs to, so this tells the content script, with the selected item, when such a box gets a `focusin`.
 * The content script sends one itself to ask again. It only reads.
 */

/** The group's own min and max are in its header, and the weight box has another class. */
const BOX = '.filter-group-body input.minmax'

/** On `window`: the stop function of the copy that runs, as `STOP_KEY` of the stat box. */
export const FIELD_STOP_KEY = '__scalpelTradeStopStatField'

/** Item properties and price share the row's markup. Only a stat has a dotted id and can be changed. */
const isStatRow = ({ props }: Component) => {
  const id = field(props.filter, 'id')
  return typeof id === 'string' && /^[^.]+\../.test(id) && field(props.filter, 'mutable') === true
}

/** Returns the stop function. An earlier copy in the same page is stopped first. */
export function startStatField(win: Window): () => void {
  const claim = takeOver(win, FIELD_STOP_KEY)
  const doc = win.document

  const tell = (box: Element) => {
    const row = box.closest('.filter')
    const component = row && findComponent(box.closest('[data-v-app]'), row, isStatRow)
    if (!component) return
    // Looked up each time: the app may mount again. The page has other Vue apps without a store.
    const store = [...doc.querySelectorAll('[data-v-app]')].map(findStore).find(Boolean)
    const item = store && readItem(store.state)
    if (!item) return
    const message: StatFieldMessage = {
      at: [...doc.querySelectorAll('input.minmax')].indexOf(box),
      statId: field(component.props.filter, 'id') as string,
      item,
    }
    doc.dispatchEvent(new CustomEvent(STAT_FIELD_EVENT, { detail: JSON.stringify(message) }))
  }

  const onFocusIn = (event: FocusEvent) => {
    try {
      const box = event.target as Element | null
      if (box?.matches?.(BOX)) tell(box)
    } catch {
      // the page must never see an error from here
    }
  }

  doc.addEventListener('focusin', onFocusIn, true)
  return claim(() => doc.removeEventListener('focusin', onFocusIn, true))
}
