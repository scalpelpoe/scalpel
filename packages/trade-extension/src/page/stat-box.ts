import { STAT_INPUT } from '../content/stat-prefix'
import type { ItemRef } from '../mod-pools/resolve'
import { TAP_SOURCE } from '../tap/messages'
import type { PageItemMessage } from './messages'
import { type Component, field, findComponent, findStore, type Store } from './vue'

/**
 * The page-world half of the item mod filter. It reads the selected item from the site's store, and
 * while the "+ Add Stat Filter" box is open it swaps the box's options for a narrower copy. The entries
 * stay the site's own objects, so a pick works as before. Anything unexpected is left alone.
 */

const STAT_BOX = '.multiselect.filter-select-mutate'

/**
 * On `window`: the stop function of the copy that runs. After an update of the extension Firefox runs the script again
 * in open tabs, next to the old copy. The new one would take the old one's narrower list for the site's own.
 */
export const STOP_KEY = '__scalpelTradeStopStatBox'

interface Group {
  entries: Array<{ id: string }>
}

/** A `stat-hide` as sets. */
interface StatFilter {
  hide: Set<string>
  keep: Set<string>
  spare: number
}

const isGroups = (options: unknown): options is Group[] =>
  Array.isArray(options) &&
  options.every((group) => {
    const entries = field(group, 'entries')
    return Array.isArray(entries) && entries.every((entry) => typeof field(entry, 'id') === 'string')
  })

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string')

/** Null shows everything; undefined is a message that doesn't say what to do. */
function readFilter(data: unknown): StatFilter | null | undefined {
  const hide = field(data, 'hide')
  if (hide === null) return null
  const keep = field(data, 'keep')
  const spare = field(data, 'spare')
  if (!isIds(hide) || !isIds(keep) || typeof spare !== 'number' || !Number.isInteger(spare) || spare < 0) return
  return { hide: new Set(hide), keep: new Set(keep), spare }
}

/** How many stats of the site's list the data doesn't know. A stat can be in more than one group. */
function countUnknown(groups: Group[], { hide, keep }: StatFilter): number {
  const unknown = new Set<string>()
  for (const { entries } of groups) for (const { id } of entries) if (!hide.has(id) && !keep.has(id)) unknown.add(id)
  return unknown.size
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** A name or type is a string, or `{ option, discriminator }`. */
const named = (value: unknown): string | null => text(value) ?? text(field(value, 'option'))

function readItem(state: unknown): ItemRef | null {
  const persistent = field(state, 'persistent')
  if (typeof persistent !== 'object' || persistent === null) return null
  const group = field(field(persistent, 'filters'), 'type_filters')
  // An unticked group stays in the store, but the search ignores it.
  const filters = field(group, 'disabled') === true ? undefined : field(group, 'filters')
  return {
    name: named(field(persistent, 'name')),
    type: named(field(persistent, 'type')),
    category: text(field(field(filters, 'category'), 'option')),
    rarity: text(field(field(filters, 'rarity'), 'option')),
  }
}

/** `other` may be anything the page sent. */
const sameItem = (item: ItemRef, other: unknown): boolean =>
  (['name', 'type', 'category', 'rarity'] as const).every((key) => field(other, key) === item[key])

/** Stops the copy that ran before. The page can put anything under the key. */
function stopEarlier(slot: Record<string, unknown>) {
  try {
    const stop = slot[STOP_KEY]
    if (typeof stop === 'function') stop()
  } catch {
    // not ours, or it can't be stopped
  }
}

/** Returns the stop function. An earlier copy in the same page is stopped first. */
export function startStatBox(win: Window): () => void {
  const slot = win as unknown as Record<string, unknown>
  stopEarlier(slot)
  const doc = win.document
  let store: Store | null = null
  let unwatch: (() => void) | null = null
  /** The item last posted, which `filter` belongs to. */
  let item: ItemRef | null = null
  let filter: StatFilter | null = null
  /** The box that has the focus. */
  let open: Element | null = null
  let swapped: {
    component: Component
    original: unknown
    ours: Group[]
  } | null = null
  /** The list left alone because the data is behind it. */
  let behindOn: { component: Component; original: unknown } | null = null
  /** What the last `stat-list` said; null when it has to be posted again. */
  let told: 'full' | 'filtered' | 'behind' | null = 'full'
  let failed = false

  const post = (message: PageItemMessage) => win.postMessage(message, win.location.origin)

  const fail = (reason: string) => {
    if (failed) return
    failed = true
    post({ source: TAP_SOURCE, kind: 'stat-box-error', reason })
  }

  const tell = () => {
    const filtered = swapped !== null && swapped.component.props.options === swapped.ours
    // Options the site has set since were never counted.
    const behind = behindOn !== null && behindOn.component.props.options === behindOn.original
    const state = filtered ? 'filtered' : behind ? 'behind' : 'full'
    if (state === told) return
    told = state
    post({ source: TAP_SOURCE, kind: 'stat-list', filtered, behind })
  }

  /** The page must never see an error from here. Whatever happened to the list is told at the end. */
  const guard =
    <A extends unknown[]>(fn: (...args: A) => void) =>
    (...args: A) => {
      try {
        try {
          fn(...args)
        } finally {
          tell()
        }
      } catch (error) {
        fail(`unexpected error: ${(text(field(error, 'message')) ?? '').slice(0, 120)}`)
      }
    }

  /** Puts the site's options back, unless it has set new ones since. */
  const restore = () => {
    if (swapped && swapped.component.props.options === swapped.ours) swapped.component.props.options = swapped.original
    swapped = null
    behindOn = null
  }

  const apply = () => {
    restore()
    if (!open?.isConnected || !filter) return
    const app = open.closest('[data-v-app]')
    const component = findComponent(app, open, (c) => Array.isArray(c.props.options))
    if (!component) return fail('no options list on the stat box')
    const original = component.props.options
    if (!isGroups(original)) return fail('unknown option list')
    if (countUnknown(original, filter) > filter.spare) {
      behindOn = { component, original }
      return
    }
    const hidden = filter.hide
    const ours: Group[] = []
    for (const group of original) {
      const entries = group.entries.filter((entry) => !hidden.has(entry.id))
      if (entries.length) ours.push({ ...group, entries })
    }
    component.props.options = ours
    swapped = { component, original, ours }
  }

  /** Reads the item and, when it changed or `answer` asks for it, posts it. A new item voids the filter. */
  const sync = (answer = false) => {
    const next = store && readItem(store.state)
    if (!next) {
      // What can't be read can't hold a list; the next item that reads is posted again.
      item = null
      filter = null
      restore()
      return
    }
    const changed = !item || !sameItem(next, item)
    if (changed) {
      item = next
      filter = null
      restore()
    }
    if (changed || answer) post({ source: TAP_SOURCE, kind: 'item', item: next })
  }

  const onStoreChange = guard(() => sync())

  /** Finds the store: the app may mount after us, and may mount again. The page has other Vue apps too. */
  const look = () => {
    const found = [...doc.querySelectorAll('[data-v-app]')].map(findStore).find(Boolean) ?? null
    if (found === store) return
    unwatch?.()
    unwatch = null
    restore()
    store = found
    if (found) unwatch = found.watch(readItem, onStoreChange)
  }

  const onReady = guard(() => {
    look()
    sync()
  })

  const onFocusIn = guard((event: FocusEvent) => {
    const target = event.target as Element | null
    if (!target?.matches?.(STAT_INPUT)) return
    const box = target.closest(STAT_BOX)
    if (box !== open) {
      restore()
      // Also when the next one is swapped right after: for the content script a new box starts out full.
      tell()
    } else if (!box?.contains(event.relatedTarget as Node | null)) {
      // The site took the focused box away, without a `focusout`, and put it back. The content script may
      // have counted it as closed.
      told = null
    }
    open = box
    look()
    sync()
    if (!item) fail('no item in the store')
    // Focus coming back from elsewhere in the box finds it swapped already.
    else if (!swapped || swapped.component.props.options !== swapped.ours) apply()
  })

  const onFocusOut = guard((event: FocusEvent) => {
    if (!open?.contains(event.target as Node)) return
    if (open.contains(event.relatedTarget as Node | null)) return
    restore()
    open = null
  })

  const onMessage = guard((event: MessageEvent) => {
    const data: unknown = event.data
    if (event.source !== win || field(data, 'source') !== TAP_SOURCE) return
    const kind = field(data, 'kind')
    if (kind === 'item?') {
      look()
      sync(true)
    } else if (kind === 'stat-hide') {
      look()
      sync()
      const next = readFilter(data)
      if (next === undefined || !item || !sameItem(item, field(data, 'item'))) return
      filter = next
      apply()
    }
  })

  doc.addEventListener('focusin', onFocusIn, true)
  doc.addEventListener('focusout', onFocusOut, true)
  win.addEventListener('message', onMessage)
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', onReady)
  else onReady()

  const stop = () => {
    doc.removeEventListener('focusin', onFocusIn, true)
    doc.removeEventListener('focusout', onFocusOut, true)
    doc.removeEventListener('DOMContentLoaded', onReady)
    win.removeEventListener('message', onMessage)
    try {
      // The list first: it matters more, should the site's store throw.
      restore()
      unwatch?.()
    } catch {
      // the page is left as it is
    }
    try {
      if (slot[STOP_KEY] === stop) delete slot[STOP_KEY]
    } catch {
      // the page has locked the key
    }
  }
  try {
    slot[STOP_KEY] = stop
  } catch {
    // the page has locked the key: only a later copy would miss it
  }
  return stop
}
