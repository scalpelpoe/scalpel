import type { ListingStore } from '../listings/store'
import type { Settings } from '../settings/store'
import { type Game, parseTradeLocation, type TradeLocation } from '../site/location'
import type { SelectorTable } from '../site/selectors'
import type { CurrentSearch } from './current-search'
import type { Enhancer, EnhancerContext } from './enhancers'
import { featureHealth } from './health'
import { createRowObserver, type RowObserver } from './row-observer'
import { watchRoute } from './route-watch'

export const TRADE_ROOT_WARN_MS = 15000

/** Resolves with the first element matching `selector` (a selector list is fine); rejects when aborted. */
export function waitForElement(doc: Document, selector: string, signal: AbortSignal): Promise<Element> {
  return new Promise((resolve, reject) => {
    const abortErr = () => new DOMException('aborted', 'AbortError')
    if (signal.aborted) return reject(abortErr())
    const found = doc.querySelector(selector)
    if (found) return resolve(found)
    const mo = new MutationObserver(() => {
      const el = doc.querySelector(selector)
      if (!el) return
      cleanup()
      resolve(el)
    })
    const onAbort = () => {
      cleanup()
      reject(abortErr())
    }
    // Report once, but keep waiting: the SPA may still render it.
    const warn = setTimeout(() => featureHealth.getState().report('mount', 'tradeRoot not found'), TRADE_ROOT_WARN_MS)
    const cleanup = () => {
      clearTimeout(warn)
      mo.disconnect()
      signal.removeEventListener('abort', onAbort)
    }
    mo.observe(doc.documentElement, { childList: true, subtree: true })
    signal.addEventListener('abort', onAbort)
  })
}

export interface MountDeps {
  win: Window
  store: ListingStore
  enhancers: Enhancer[]
  /** Read on every route evaluation, so a remote table swapped in later is picked up. */
  selectors: () => SelectorTable
  settings: () => Settings
  search: CurrentSearch
  getUrl?: () => string
  /** Runs after every change of the page URL, whichever feed noticed it. */
  onUrlChange?: () => void
}

export interface MountController {
  /** Re-evaluates the URL and mount (primary feed: the tap's route messages). */
  routeChanged(): void
  refreshEnhancers(): void
  /** Re-runs the named enhancers' prepare, then refreshes every row. */
  rePrepare(names: readonly string[]): void
  stop(): void
}

/** Mounts the row observer on the trade SPA and keeps it alive across route changes. */
export function startMount(deps: MountDeps): MountController {
  const { win, search } = deps
  const doc = win.document
  const getUrl = deps.getUrl ?? (() => win.location.href)
  let loc: TradeLocation | null = null
  let abort: AbortController | null = null
  let observer: RowObserver | null = null
  let container: Element | null = null
  let mountedGame: Game | null = null

  const teardown = () => {
    abort?.abort()
    abort = null
    observer?.stop()
    observer = null
    container = null
    mountedGame = null
    preparedKey = null
    preparedQuery = null
  }

  const ctx = (): EnhancerContext => {
    const l = loc as TradeLocation
    return {
      location: l,
      selectors: deps.selectors().games[l.game],
      settings: deps.settings(),
      searchQuery: search.get(),
    }
  }

  let lastUrl: string | null = null
  /** The tap counter when the current route was entered: a tap after it is about this route. */
  let routeTapSeq = 0
  /** The search the enhancers were last prepared for, and the query object they saw. */
  let preparedKey: string | null = null
  let preparedQuery: unknown = null

  /**
   * Which search the page shows: game, realm, league and its slug. The slug is the newest tap's
   * server id when that tap came after the route (the site searches, then pushStates to the id),
   * else the URL's. One search therefore has one key, whichever of the tap and the route lands first.
   */
  const searchKey = (): string | null => {
    if (!loc || loc.type !== 'search') return null
    const tap = search.lastTap()
    const slug = tap.seq > routeTapSeq ? (tap.id ?? `#tap${tap.seq}`) : (loc.slug ?? '')
    return [loc.game, loc.realm ?? '', loc.league, slug].join('|')
  }

  /**
   * Re-prepares when the search or its query changed (R1). The tap's query change and the route
   * change of one search are skipped only when both the key and the query object are unchanged, so
   * a query that arrives for the search already prepared (page load, identical re-run) still counts.
   */
  const rePrepareIfNew = () => {
    if (!observer) return
    const key = searchKey()
    const query = search.get()
    if (key === preparedKey && query === preparedQuery) return
    preparedKey = key
    preparedQuery = query
    void observer.rePrepare()
  }

  const handleUrlChange = () => {
    loc = parseTradeLocation(lastUrl as string)
    routeTapSeq = search.lastTap().seq
    if (!loc || loc.type !== 'search') {
      teardown() // before the query update, so nothing re-prepares for a dead page
      void search.routeChanged(loc?.slug ?? null)
      return
    }
    if (mountedGame !== loc.game) teardown()
    void search.routeChanged(loc.slug).then(rePrepareIfNew)
  }

  const ensureMounted = () => {
    if (!loc || loc.type !== 'search') return
    if (observer && container && !container.isConnected) teardown() // tradeRoot replaced without a URL change
    const game = loc.game
    if (mountedGame === game && (observer || abort)) return
    teardown()
    mountedGame = game
    const sel = deps.selectors().games[game]
    const ac = new AbortController()
    abort = ac
    waitForElement(doc, sel.tradeRoot, ac.signal).then(
      (el) => {
        if (ac.signal.aborted) return
        abort = null
        container = el
        observer = createRowObserver(el, sel, deps.store, deps.enhancers, ctx)
        preparedKey = searchKey()
        preparedQuery = search.get()
      },
      () => {
        // aborted by a route change
      },
    )
  }

  const evaluate = () => {
    const url = getUrl()
    if (url !== lastUrl) {
      lastUrl = url
      handleUrlChange()
      ensureMounted()
      deps.onUrlChange?.()
      return
    }
    ensureMounted()
  }

  const offRoute = watchRoute(win, evaluate, ensureMounted)
  const offSearch = search.onChange(rePrepareIfNew)
  evaluate()

  return {
    routeChanged: evaluate,
    refreshEnhancers: () => observer?.refresh(),
    rePrepare: (names) => void observer?.rePrepare(names),
    stop() {
      offRoute()
      offSearch()
      teardown()
    },
  }
}
