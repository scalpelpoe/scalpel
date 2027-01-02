import {
  STAT_FIELD_EVENT,
  STAT_FIELDS_ASK_EVENT,
  STAT_FIELDS_CHANGED_EVENT,
  STAT_FIELDS_EVENT,
  STAT_OPTION,
  STAT_OPTIONS_ASK_EVENT,
  STAT_OPTIONS_EVENT,
  type StatFieldMessage,
  type StatFieldsMessage,
  type StatOptionsMessage,
} from './messages'
import { readItem, STAT_BOX } from './stat-box'
import { takeOver } from './take-over'
import { type Component, components, field, findComponent, findStore, type Store } from './vue'

/**
 * The page-world half of typing a tier into a min or max box. Only the site's app knows which stat a box
 * belongs to, so this tells the content script, with the selected item, when such a box gets a `focusin`.
 * The content script sends one itself to ask again. It can also ask for all boxes at once, and for the rows of the open
 * list of stats. It only reads.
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

const statIdOf = ({ props }: Component) => field(props.filter, 'id') as string

/** What decides which boxes have tiers, as one text: the item, and the stats with their places. */
const digest = (state: unknown): string => {
  const groups = field(field(state, 'persistent'), 'stats')
  const ids = (group: unknown) => {
    const filters = field(group, 'filters')
    return Array.isArray(filters) ? filters.map((filter) => field(filter, 'id')) : null
  }
  return JSON.stringify([readItem(state), Array.isArray(groups) ? groups.map(ids) : null])
}

/** Returns the stop function. An earlier copy in the same page is stopped first. */
export function startStatField(win: Window): () => void {
  const claim = takeOver(win, FIELD_STOP_KEY)
  const doc = win.document
  let watched: Store | null = null
  let unwatch: (() => void) | null = null

  /** Looked up each time: the app may mount again. The page has other Vue apps without a store. */
  const lookUp = () => {
    for (const app of doc.querySelectorAll('[data-v-app]')) {
      const store = findStore(app)
      if (store) return { app, store }
    }
    return null
  }

  const tell = (box: Element) => {
    const row = box.closest('.filter')
    const component = row && findComponent(box.closest('[data-v-app]'), row, isStatRow)
    if (!component) return
    const site = lookUp()
    const item = site && readItem(site.store.state)
    if (!item) return
    const message: StatFieldMessage = {
      at: [...doc.querySelectorAll('input.minmax')].indexOf(box),
      statId: statIdOf(component),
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

  const onStoreChange = () => {
    try {
      doc.dispatchEvent(new CustomEvent(STAT_FIELDS_CHANGED_EVENT))
    } catch {
      // as above
    }
  }

  const onAsk = () => {
    try {
      const site = lookUp()
      if (site?.store !== watched) {
        unwatch?.()
        watched = site?.store ?? null
        unwatch = site?.store.watch(digest, onStoreChange) ?? null
      }
      const item = site && readItem(site.store.state)
      if (!item) return
      const stats = new Map<unknown, string>()
      for (const { component, el } of components(site.app)) if (isStatRow(component)) stats.set(el, statIdOf(component))
      const message: StatFieldsMessage = {
        stats: [...doc.querySelectorAll('input.minmax')].map(
          (box) => (box.matches(BOX) && stats.get(box.closest('.filter'))) || null,
        ),
        item,
      }
      doc.dispatchEvent(new CustomEvent(STAT_FIELDS_EVENT, { detail: JSON.stringify(message) }))
    } catch {
      // as above
    }
  }

  const onAskOptions = () => {
    try {
      const box = doc.activeElement?.closest(STAT_BOX)
      const site = box && lookUp()
      const item = site && readItem(site.store.state)
      if (!item) return
      const list = findComponent(box.closest('[data-v-app]'), box, (c) => Array.isArray(c.props.options))
      // What the site's list component draws its rows from.
      const shown = field(field(list, 'proxy'), 'filteredOptions')
      if (!Array.isArray(shown) || shown.length !== box.querySelectorAll(STAT_OPTION).length) return
      const message: StatOptionsMessage = {
        stats: shown.map((option) => {
          const id = field(option, 'id')
          return typeof id === 'string' ? id : null
        }),
        item,
      }
      doc.dispatchEvent(new CustomEvent(STAT_OPTIONS_EVENT, { detail: JSON.stringify(message) }))
    } catch {
      // as above
    }
  }

  doc.addEventListener('focusin', onFocusIn, true)
  doc.addEventListener(STAT_FIELDS_ASK_EVENT, onAsk)
  doc.addEventListener(STAT_OPTIONS_ASK_EVENT, onAskOptions)
  return claim(() => {
    doc.removeEventListener('focusin', onFocusIn, true)
    doc.removeEventListener(STAT_FIELDS_ASK_EVENT, onAsk)
    doc.removeEventListener(STAT_OPTIONS_ASK_EVENT, onAskOptions)
    try {
      unwatch?.()
    } catch {
      // the page is left as it is
    }
  })
}
