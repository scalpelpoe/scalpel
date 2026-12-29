import { parseTradeLocation, sameSearch, type TradeLocation } from '../site/location'

export interface TabTitleDeps {
  doc: Document
  /** The setting is on, and the address is a trade page. */
  on(): boolean
  getUrl(): string
  /** The name of the saved search at this address, or null. */
  saved(loc: TradeLocation): string | null
  /** A name for the search on screen, or null when it says nothing. `query` is the search's own, when it just ran. */
  read(loc: TradeLocation, query: unknown): string | null
}

export interface TabTitle {
  /** A search ran: the panel shows what it asked for. */
  onSearch(query: unknown): void
  /** The address changed (called for every change, and once by startTabTitle itself). */
  routeChanged(): void
  /** The setting or the bookmarks changed. */
  refresh(): void
  /** Stops and puts the site's title back. */
  stop(): void
}

// The site searches first, then changes the address.
const SEARCH_WINDOW_MS = 5000
// The search panel renders some time after a route change.
const READ_DELAYS_MS = [500, 1500, 4000]
const FIGHT_WRITES = 5
const FIGHT_WINDOW_MS = 10_000
// The site's live search writes "(3) " before its title.
const COUNT = /^\(\d+\) /
const LIVE = '⚡ '

// document.title collapses whitespace on read.
const clean = (s: string | null): string => (s ?? '').replace(/\s+/g, ' ').trim()

function attempt<T>(fn: () => T): T | null {
  try {
    return fn()
  } catch {
    return null
  }
}

export function startTabTitle(deps: TabTitleDeps): TabTitle {
  const { doc } = deps
  /** The title as last written or seen. Anything else was written by somebody else. */
  let seen = clean(doc.title)
  let count = COUNT.exec(seen)?.[0] ?? ''
  let siteTitle = seen.slice(count.length)
  let changed = false
  let lastName: string | null = null
  let loc: TradeLocation | null = null
  let readName: string | null = null
  /** When the last search ran, until an address change is put down to it. */
  let searchedAt = Number.NEGATIVE_INFINITY
  let timers: ReturnType<typeof setTimeout>[] = []
  let fight = { text: '', writes: 0, since: 0 }
  let gaveUp = false
  let stopped = false

  const wantedName = (): string | null => {
    const at = loc
    if (!at || !attempt(() => deps.on())) return null
    return clean(attempt(() => deps.saved(at))) || readName
  }

  const put = (title: string) => {
    seen = clean(title)
    if (clean(doc.title) !== seen) doc.title = seen
  }

  const restore = () => {
    if (changed) put(count + siteTitle)
    changed = false
  }

  const resetFight = () => {
    fight = { text: '', writes: 0, since: 0 }
    gaveUp = false
  }

  /** Takes in a title somebody else wrote. */
  const absorb = () => {
    const text = clean(doc.title)
    if (text === seen) return false
    seen = text
    count = COUNT.exec(text)?.[0] ?? ''
    const rest = text.slice(count.length)
    const bare = rest.startsWith(LIVE) ? rest.slice(LIVE.length) : rest
    const ours = bare === lastName || bare === wantedName()
    if (!ours) siteTitle = rest
    // Another extension may answer every write of ours with its own, which would freeze the tab.
    if (changed) {
      const now = Date.now()
      if (text !== fight.text || now - fight.since > FIGHT_WINDOW_MS) fight = { text, writes: 0, since: now }
      if (++fight.writes >= FIGHT_WRITES) gaveUp = true
    }
    changed = ours
    return true
  }

  const apply = () => {
    const name = wantedName()
    if (!name) return restore()
    if (gaveUp) return
    lastName = name
    changed = true
    put(count + (loc?.live ? LIVE : '') + name)
  }

  /** A write may still be waiting for the observer, so take it in before ours replaces it. */
  const update = () => {
    absorb()
    apply()
  }

  const clearTimers = () => {
    for (const timer of timers) clearTimeout(timer)
    timers = []
  }

  const readPanel = (query: unknown = null) => {
    const at = loc
    readName = (at && clean(attempt(() => deps.read(at, query)))) || null
  }

  const routeChanged = () => {
    if (stopped) return
    const prev = loc
    loc = attempt(() => parseTradeLocation(deps.getUrl()))
    if (!prev || !loc || !sameSearch(prev, loc)) {
      clearTimers()
      resetFight()
      const fromSearch = loc?.slug != null && Date.now() - searchedAt < SEARCH_WINDOW_MS
      searchedAt = Number.NEGATIVE_INFINITY
      if (!fromSearch) {
        readName = null
        if (loc?.slug) {
          timers = READ_DELAYS_MS.map((delay) =>
            setTimeout(() => {
              readPanel()
              if (readName) clearTimers()
              update()
            }, delay),
          )
        }
      }
    }
    update()
  }

  const observer = new MutationObserver(() => {
    if (absorb()) apply()
  })
  // The head, not the <title>: the element itself may be replaced.
  observer.observe(doc.head ?? doc.documentElement, { childList: true, subtree: true, characterData: true })
  routeChanged()

  return {
    onSearch(query) {
      if (stopped) return
      clearTimers()
      searchedAt = Date.now()
      absorb()
      resetFight()
      readPanel(query)
      apply()
    },
    routeChanged,
    refresh() {
      if (stopped) return
      absorb()
      resetFight()
      apply()
    },
    stop() {
      if (stopped) return
      stopped = true
      observer.disconnect()
      clearTimers()
      absorb()
      restore()
    },
  }
}
