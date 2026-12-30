import { createButton } from '../enhancers/row-ui'
import { t } from '../messages'
import { createShadowHost } from './shadow'

/** Also in add-mods.css. */
const BAR_ID = 'st-search-bar'
const SITE_SEARCH = '.search-btn'
const RESULTS = '.results'

export interface SearchBar {
  /** A + or - changed the search form. */
  changed(statId: string, change: 'added' | 'removed'): void
  /** What the form searches for now. A change that the player has undone there no longer counts. */
  check(on: ReadonlySet<string>): void
  /** A search was sent, for these stats. Null when they aren't known. */
  searched(on: ReadonlySet<string> | null): void
  /** Nothing left to search for. */
  clear(): void
}

/**
 * After a + or - on a listing: says what changed, with a button that presses the site's own Search button. That one is
 * at the top of the page, so the bar hides while it is in view.
 */
export function startSearchBar(doc: Document): SearchBar {
  const changes = new Map<string, 'added' | 'removed'>()
  let made: { host: HTMLElement; text: HTMLElement } | null = null
  let watcher: IntersectionObserver | null = null
  let watched: Element | null = null
  // Of a copy that an update of the extension ended.
  doc.getElementById(BAR_ID)?.remove()

  const hide = () => {
    watcher?.disconnect()
    watcher = null
    made?.host.remove()
    made = null
  }
  const clear = () => {
    changes.clear()
    hide()
  }

  const create = () => {
    const { host, root } = createShadowHost(doc, BAR_ID, 'add-mods')
    const bar = doc.createElement('div')
    bar.className = 'st-bar'
    const text = doc.createElement('span')
    text.setAttribute('role', 'status')
    const button = createButton(doc, t('search_bar_search'), '')
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      const search = doc.querySelector<HTMLElement>(SITE_SEARCH)
      // Gone at once, so a double click is one search. The changes count until the site has searched.
      hide()
      search?.click()
    })
    bar.append(text, button)
    root.append(bar)
    return { host, text }
  }

  const render = () => {
    const search = doc.querySelector(SITE_SEARCH)
    const results = doc.querySelector(RESULTS)
    if (!changes.size || !search || !results) return clear()
    made ??= create()
    const count = (kind: 'added' | 'removed') => [...changes.values()].filter((change) => change === kind).length
    const [added, removed] = [count('added'), count('removed')]
    made.text.textContent = [
      added && t(added === 1 ? 'search_bar_added_one' : 'search_bar_added_many', { count: added }),
      removed && t(removed === 1 ? 'search_bar_removed_one' : 'search_bar_removed_many', { count: removed }),
    ]
      .filter(Boolean)
      .join(', ')
    // The site may have drawn its results anew.
    if (results.lastElementChild !== made.host) results.append(made.host)
    if ((watcher && watched === search) || !('IntersectionObserver' in globalThis)) return
    watcher?.disconnect()
    watched = search
    const { host } = made
    watcher = new IntersectionObserver((entries) => {
      host.hidden = entries[entries.length - 1].isIntersecting
    })
    watcher.observe(search)
  }

  return {
    changed(statId, change) {
      // A + and a - on the same mod leave the search as it was (page/search-form.ts).
      if (changes.has(statId) && changes.get(statId) !== change) changes.delete(statId)
      else changes.set(statId, change)
      render()
    },
    check(on) {
      if (!changes.size) return
      for (const [statId, change] of changes) if (on.has(statId) !== (change === 'added')) changes.delete(statId)
      if (made) render()
    },
    searched(on) {
      // What was clicked while the search ran is not in it.
      for (const [statId, change] of changes) if (!on || on.has(statId) === (change === 'added')) changes.delete(statId)
      if (changes.size) render()
      else hide()
    },
    clear,
  }
}
