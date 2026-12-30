import { createButton } from '../enhancers/row-ui'
import { t } from '../messages'
import { type StatIds, type StatUse, statUse } from '../page/messages'
import { createShadowHost } from './shadow'

/** Also in add-mods.css. */
const BAR_ID = 'st-search-bar'
const SITE_SEARCH = '.search-btn'
const RESULTS = '.results'

export interface SearchBar {
  /** A button on a mod changed the search form. */
  changed(statId: string, from: StatUse, to: StatUse): void
  /** What the form searches for now. A change that the player has undone there no longer counts. */
  check(form: StatIds): void
  /** A search was sent, for these stats. Null when they aren't known. */
  searched(ids: StatIds | null): void
  /** Nothing left to search for. */
  clear(): void
}

/**
 * After a click on a listing's mod: says what changed, with a button that presses the site's own Search button. That one is
 * at the top of the page, so the bar hides while it is in view.
 */
export function startSearchBar(doc: Document): SearchBar {
  /** What the last search did with the stat, and what the form does now. */
  const changes = new Map<string, { from: StatUse; to: StatUse }>()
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
    const count = (use: StatUse) => [...changes.values()].filter(({ to }) => to === use).length
    const [added, excluded, removed] = [count('in'), count('not'), count('out')]
    made.text.textContent = [
      added && t(added === 1 ? 'search_bar_added_one' : 'search_bar_added_many', { count: added }),
      excluded && t(excluded === 1 ? 'search_bar_excluded_one' : 'search_bar_excluded_many', { count: excluded }),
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
    changed(statId, before, to) {
      const from = changes.get(statId)?.from ?? before
      // Back to what it was leaves the search as it was (page/search-form.ts).
      if (from === to) changes.delete(statId)
      else changes.set(statId, { from, to })
      render()
    },
    check(form) {
      if (!changes.size) return
      for (const [statId, { to }] of changes) if (statUse(form, statId) !== to) changes.delete(statId)
      if (made) render()
    },
    searched(ids) {
      // What was clicked while the search ran is not in it.
      for (const [statId, { to }] of changes) if (!ids || statUse(ids, statId) === to) changes.delete(statId)
      if (changes.size) render()
      else hide()
    },
    clear,
  }
}
