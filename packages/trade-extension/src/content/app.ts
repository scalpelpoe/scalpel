import { createStore } from 'zustand/vanilla'
import type { LearnRequest } from '../background/corrections'
import type { CopyTextRequest } from '../background/handler'
import type { ItemModsRequest } from '../background/mod-pools'
import type { AffixesRequest, StatTiersRequest } from '../background/mod-tiers'
import type { UniqueRollsRequest } from '../background/unique-rolls'
import type { Enhancer } from './enhancers'
import { queryForDeadSearch } from '../bookmarks/dead-search'
import { createBookmarksStore } from '../bookmarks/store'
import { createAllEnhancers } from '../enhancers'
import { createSearchedNumbers } from '../mod-tiers/searched-numbers'
import { excludedStatIds, filterLabelPatterns, searchedStatIds } from '../enhancers/highlight-stats'
import { showDeadGroups } from '../enhancers/regroup-similars'
import { createHistoryStore } from '../history/store'
import type { HistoryChange } from '../history/types'
import type { PagePort } from '../link/client'
import { createLiveReporter } from '../link/live'
import { isTradePath, startPageLink } from '../link/page'
import type { LiveFoundMessage } from '../live-finds/types'
import { ListingStore } from '../listings/store'
import type { Listing } from '../listings/types'
import { createPinsStore, type PinsState } from '../pins/store'
import { createSettingsStore } from '../settings/store'
import { type ThemeId, themeFor } from '../settings/theme'
import type { FromScalpelState, MountSidebar } from '../sidebar/contract'
import { scrollbarRoom } from '../sidebar/layout'
import { createLayoutState } from '../sidebar/layout-state'
import { type Game, parseTradeLocation } from '../site/location'
import { recoverDeadSlug } from '../site/open'
import { hasSearchPanel, recommendTitle, searchedMods, titleWithMods, UNTITLED_SEARCH } from '../site/search-title'
import { bundledSelectors, parseSelectorTable, type SelectorTable } from '../site/selectors'
import type { ChangeHub, KeyValueStore } from '../storage/kv'
import type { PersistedStore } from '../storage/persist'
import { askForLiveSocket, connectTap } from '../tap/connect'
import { askForLookup } from '../tap/lookup'
import { startAffixChips } from './affix-chips'
import { createCurrentSearch } from './current-search'
import { explainFailedSearch } from './failed-search'
import { featureHealth } from './health'
import { startItemMods } from './item-mods'
import { createItemModsChip } from './item-mods-chip'
import { startItemModsLearn } from './item-mods-learn'
import { takeOverItemMods } from './item-mods-takeover'
import { type MountController, startMount } from './mount'
import { startLoadPace } from './load-pace'
import { startNumberFields } from './number-fields'
import { startRollSliders } from './roll-slider'
import { createSearchLogger } from './search-log'
import { syncEnhancerSettings } from './settings-sync'
import { setTheme } from './shadow'
import { showListing, shownIds } from './show-listing'
import { removeDeadSidebar, type SidebarController, startSidebar } from './sidebar-host'
import { startSearchBar } from './search-bar'
import { askForm } from './search-form'
import { startStatPrefix } from './stat-prefix'
import { startTabTitle } from './tab-title'
import { startTierChevrons } from './tier-chevron'
import { startTierEntry } from './tier-entry'
import { createTierList } from './tier-list'

export interface ContentAppDeps {
  win: Window
  kv: KeyValueStore
  hub: ChangeHub
  /** Loads the sidebar bundle (React and pages) and returns its mount function. */
  loadSidebar(): Promise<MountSidebar>
  /** Asks the background for the cached or remote selector table; anything invalid keeps the bundled one. */
  requestSelectors(): Promise<unknown>
  /** Asks the background for a search that matches a bookmark's title; null when the title names nothing. */
  rebuildQuery(game: Game, title: string): Promise<unknown>
  /** Asks the background which stats an item can't have. */
  requestItemMods(m: ItemModsRequest): Promise<unknown>
  /** Asks the background which tiers a stat has on an item. */
  requestStatTiers(m: StatTiersRequest): Promise<unknown>
  /** Asks the background which mods are prefixes and which are suffixes on an item. */
  requestAffixes(m: AffixesRequest): Promise<unknown>
  /** Asks the background how far the mods of a unique roll. */
  requestUniqueRolls(m: UniqueRollsRequest): Promise<unknown>
  /** Hands the background listings from the results, to learn what the item mod filter wrongly hides. */
  learnItemMods(m: LearnRequest): Promise<unknown>
  /** Asks the background for an item's in-game copy text; null when it has none. */
  requestCopyText(m: CopyTextRequest): Promise<unknown>
  /** Hands the background a change of the search history. Answers a `HistoryReply`. */
  changeHistory(c: HistoryChange): Promise<unknown>
  /** Opens the port that tells the background a trade page is here (the link to the Scalpel app). Not on Firefox. */
  connectLink?: () => PagePort
  /** Hands the background what this page's live search found, for the sidebar's list in every tab. */
  shareFinds(m: LiveFoundMessage): void
  /** The background asks to go to a listing on this page. Returns how to stop listening. */
  onShowListing(cb: (id: string) => void): () => void
  /** The page URL (default: the window's). */
  getUrl?: () => string
  /** The row enhancers (default: all of them). */
  enhancers?: (pins: PersistedStore<PinsState>) => Enhancer[]
}

/** By then the site has drawn the rows of a new address, or taken the old ones away. */
const ROWS_SETTLE_MS = 1000

export interface ContentApp {
  stop(): void
}

/**
 * The content script's whole lifetime on a trade-site page. It runs on every page of the site
 * (R31: the SPA never re-injects scripts on a client-side route), so everything visible is gated on
 * `parseTradeLocation`: the sidebar and its page offset exist only on trade routes and are removed
 * completely when a route leaves them; the row observer mounts only on search pages.
 */
export function startContentApp(deps: ContentAppDeps): ContentApp {
  const { win, kv, hub } = deps
  removeDeadSidebar(win.document)
  const getUrl = deps.getUrl ?? (() => win.location.href)
  const store = new ListingStore()
  const search = createCurrentSearch()
  const settingsStore = createSettingsStore({ kv, hub })
  const settingsReady = settingsStore.hydrate().catch(() => {})
  const historyStore = createHistoryStore({ kv, hub, send: deps.changeHistory })
  // One pins store for the row buttons and the sidebar's Pinned page.
  const pinsStore = createPinsStore({ kv, hub })
  // Read only: the sidebar has its own, and this one follows it through the storage.
  const bookmarksStore = createBookmarksStore({ kv, hub })
  void bookmarksStore.hydrate().catch(() => {})
  void pinsStore.hydrate().catch(() => {})
  let stopped = false

  // Start from the bundled table; swap the background's verified one in when it arrives.
  let table: SelectorTable = bundledSelectors
  void deps
    .requestSelectors()
    .then((raw) => {
      const t = parseSelectorTable(raw)
      if (t && !stopped) table = t
    })
    .catch(() => {})

  // A legacy slug the site no longer has: swap in the bookmark's query, or one rebuilt from its title.
  const openedAt = getUrl()
  const here = parseTradeLocation(openedAt)
  if (here) {
    const sel = table.games[here.game]
    showDeadGroups(win.document, sel.resultRow)
    void recoverDeadSlug(win, sel, { findQuery: (loc) => queryForDeadSearch(kv, loc, deps.rebuildQuery) })
      .then((r) => (r === 'none' ? explainFailedSearch(win, sel, openedAt, () => askForLookup(win)) : undefined))
      .catch(() => {})
  }

  const routeListeners = new Set<() => void>()
  const notifyRoute = () => {
    for (const cb of [...routeListeners]) {
      try {
        cb()
      } catch {
        // a broken listener must not stop the others
      }
    }
  }

  // The card for what Scalpel price checked. Held here, so it waits while the sidebar is collapsed.
  const fromScalpel = createStore<FromScalpelState>((set) => ({
    handoff: null,
    dismiss: () => set({ handoff: null }),
  }))

  // Only trade pages link to Scalpel: the link starts when the route reaches one and stops when it leaves.
  const { connectLink } = deps
  let link: ReturnType<typeof startPageLink> | null = null
  let live: ReturnType<typeof createLiveReporter> | null = null
  if (connectLink) {
    const syncLink = () => {
      if (!isTradePath(getUrl())) {
        link?.stop()
        link = null
      } else if (link) link.routeChanged()
      else
        link = startPageLink({
          win,
          connect: connectLink,
          getUrl,
          onHandoff: (handoff) => fromScalpel.setState({ handoff }),
        })
    }
    syncLink()
    routeListeners.add(syncLink)

    const reporter = createLiveReporter({
      getUrl,
      getSearch: search.queryOf,
      getLabels: (game) => filterLabelPatterns(win.document, table.games[game].filterLabel),
      askSocket: () => askForLiveSocket(win),
      ready: settingsReady,
      isMuted: (slug) => settingsStore.getState().settings.liveMuted.includes(slug),
      send: (m) => link?.sendLive(m),
      found: (m) => deps.shareFinds({ ...m, type: 'liveFound', url: getUrl() }),
    })
    live = reporter
    routeListeners.add(reporter.onRoute)
    store.onPut((ids) => reporter.onPut(ids.map((id) => store.get(id)).filter((l): l is Listing => l !== undefined)))
  }

  const logSearch = createSearchLogger({
    log: (entry) => historyStore.getState().log(entry),
    getUrl,
    title: (game) => recommendTitle(win.document, table.games[game]),
    mods: (game, query) => searchedMods(win.document, table.games[game], query),
  })

  const tabTitle = startTabTitle({
    doc: win.document,
    on: () => settingsStore.getState().settings.tabTitle && isTradePath(getUrl()),
    getUrl,
    saved(loc) {
      // When the site starts, it takes the tab's title as its own. Ours must not be there yet.
      if (loc.slug === null || !hasSearchPanel(win.document)) return null
      const { trades } = bookmarksStore.getState().data
      return trades.find((b) => b.slug === loc.slug && b.game === loc.game && b.type === loc.type)?.title ?? null
    },
    read(loc, searched) {
      const sel = table.games[loc.game]
      const query = searched ?? (loc.slug === null ? null : search.queryOf(loc.slug))
      const title = titleWithMods(recommendTitle(win.document, sel), searchedMods(win.document, sel, query))
      return title === UNTITLED_SEARCH ? null : title
    },
  })
  routeListeners.add(tabTitle.routeChanged)
  const offTabTitle = [settingsStore.subscribe(tabTitle.refresh), bookmarksStore.subscribe(tabTitle.refresh)]

  let mount: MountController | null = null
  // The site can go from one game to the other without a page load, so this follows the route too.
  let theme: ThemeId | null = null
  const syncTheme = () => {
    const game = parseTradeLocation(getUrl())?.game
    if (!game || stopped) return
    const next = themeFor(settingsStore.getState().settings.theme, game)
    if (next === theme) return
    theme = next
    setTheme(win.document, next)
    // The mod highlights are colors on the site's own elements.
    mount?.refreshEnhancers()
  }
  routeListeners.add(syncTheme)
  const offTheme = settingsStore.subscribe(syncTheme)
  const searchBar = startSearchBar(win.document)
  const searchedNumbers = createSearchedNumbers()
  routeListeners.add(() => {
    if (parseTradeLocation(getUrl())?.type !== 'search') searchBar.clear()
  })
  const offSearchBar = settingsStore.subscribe((s) => {
    if (!s.settings.enhancers.addMods) searchBar.clear()
  })
  const loadPace = startLoadPace(win.document)
  const offTap = connectTap(
    win,
    store,
    (msg) => {
      const q = (msg.request as { query?: unknown } | null)?.query
      search.setFromTap(q ?? null, msg.response.id)
      live?.onSearch(msg.response.result)
      logSearch(msg)
      const [on, not] = [searchedStatIds(q), excludedStatIds(q)]
      const searched = on && not ? { on: [...on], not: [...not] } : null
      searchBar.searched(searched)
      askForm(win.document, { kind: 'searched', ...searched })
      tabTitle.onSearch(q ?? null)
    },
    () => mount?.routeChanged(),
    live?.onLiveSocket,
    loadPace.answered,
  )

  const goToListing = (id: string) => {
    const loc = parseTradeLocation(getUrl())
    if (loc) showListing(win.document, table.games[loc.game], id)
  }
  // The site can take rows away without a new search, as when a live search starts or a search fails. The Sellers page
  // would still count those listings.
  const dropGone = () => {
    const loc = parseTradeLocation(getUrl())
    if (!loc) return
    const shown = shownIds(win.document, table.games[loc.game])
    store.unload((id) => shown.has(id))
  }
  let dropTimer: ReturnType<typeof setTimeout> | undefined
  routeListeners.add(() => {
    clearTimeout(dropTimer)
    dropTimer = setTimeout(dropGone, ROWS_SETTLE_MS)
  })
  const offShowListing = deps.onShowListing(goToListing)

  const copy = {
    getItem: (id: string) => store.item(id),
    copyText: (item: object) => deps.requestCopyText({ type: 'copyText', item }),
    writeClipboard: (text: string) => win.navigator.clipboard.writeText(text),
  }

  // The row observer prepares on mount, so it waits for the stored settings: a feature the user
  // turned off must not prepare (and fetch) once under the defaults. Taps that land before then
  // still update `search`, which the mount reads when it starts.
  void settingsReady.then(() => {
    if (stopped) return
    syncTheme()
    mount = startMount({
      win,
      store,
      enhancers: (deps.enhancers ?? ((pins) => createAllEnhancers({ pins, copy, searchBar, searchedNumbers })))(
        pinsStore,
      ),
      selectors: () => table,
      settings: () => settingsStore.getState().settings,
      search,
      getUrl,
      // Every URL change, from any feed (tap route message, history patch, popstate, poll).
      onUrlChange: notifyRoute,
    })
  })
  // Only enhancer toggles re-run rows; sidebar layout changes must not. A feature turned on
  // re-prepares (it skipped its prepare while off); one turned off only needs its rows cleaned.
  const offSettings = syncEnhancerSettings(settingsStore, (turnedOn) =>
    turnedOn.length > 0 ? mount?.rePrepare(turnedOn) : mount?.refreshEnhancers(),
  )

  const offTakeover = takeOverItemMods(win.document, () => {
    stopItemMods()
    stopTierEntry()
    stopRollSliders()
    stopAffixChips()
  })
  const itemModsChip = createItemModsChip(win.document, { onShowAll: () => itemMods.showAll() })
  /** Not before the settings are read: for someone who turned it off, the default says otherwise. */
  const filtersMods = () => {
    const { ready, settings } = settingsStore.getState()
    return ready && settings.itemMods
  }
  const itemMods = startItemMods(win, {
    on: filtersMods,
    game: () => parseTradeLocation(getUrl())?.game ?? null,
    request: deps.requestItemMods,
    render: itemModsChip.render,
  })
  routeListeners.add(itemMods.routeChanged)
  const offItemMods = settingsStore.subscribe(itemMods.settingsChanged)
  const offItemModsLearn = startItemModsLearn(win, {
    active: () => filtersMods() || itemMods.used(),
    where: () => parseTradeLocation(getUrl()),
    send: deps.learnItemMods,
    learned: itemMods.refresh,
  })

  const offStatPrefix = startStatPrefix(win.document, {
    fuzzy: () => settingsStore.getState().settings.fuzzyStats && isTradePath(getUrl()),
    backtick: () => isTradePath(getUrl()),
    onBacktick: itemMods.flip,
  })

  let itemModsStopped = false
  /** Once only: a second time, it would take the list of the copy that took over off the box. */
  const stopItemMods = () => {
    if (itemModsStopped) return
    itemModsStopped = true
    offTakeover()
    offItemMods()
    offItemModsLearn()
    itemMods.stop()
    itemModsChip.remove()
    offStatPrefix()
  }

  const pageOption =
    (key: 'tierEntry' | 'rollSliders' | 'affixChips' | 'wheelNumbers' | 'scrubNumbers' | 'compactHeader') => () =>
      settingsStore.getState().settings[key] && isTradePath(getUrl())
  const numberFields = startNumberFields(win.document, {
    wheel: pageOption('wheelNumbers'),
    scrub: pageOption('scrubNumbers'),
  })
  routeListeners.add(numberFields.sync)
  const offNumberFields = settingsStore.subscribe(numberFields.sync)

  const tierEntry = startTierEntry(win, {
    on: pageOption('tierEntry'),
    game: () => parseTradeLocation(getUrl())?.game ?? null,
    request: deps.requestStatTiers,
    onPick: searchedNumbers.picked,
    list: createTierList(win.document, { onPick: (row) => tierEntry.pick(row) }),
  })
  routeListeners.add(tierEntry.routeChanged)
  const offTierEntry = settingsStore.subscribe(tierEntry.settingsChanged)
  const tierChevrons = startTierChevrons(win, {
    on: pageOption('tierEntry'),
    has: tierEntry.has,
    press: tierEntry.press,
  })
  routeListeners.add(tierChevrons.sync)
  const offTierChevrons = settingsStore.subscribe(tierChevrons.sync)
  const stopTierEntry = () => {
    offTierChevrons()
    tierChevrons.stop()
    offTierEntry()
    tierEntry.stop()
  }

  const rollSliders = startRollSliders(win, {
    on: pageOption('rollSliders'),
    game: () => parseTradeLocation(getUrl())?.game ?? null,
    request: deps.requestUniqueRolls,
  })
  routeListeners.add(rollSliders.sync)
  const offRollSliders = settingsStore.subscribe(rollSliders.sync)
  const stopRollSliders = () => {
    offRollSliders()
    rollSliders.stop()
  }

  const affixChips = startAffixChips(win, {
    on: pageOption('affixChips'),
    game: () => parseTradeLocation(getUrl())?.game ?? null,
    request: deps.requestAffixes,
  })
  routeListeners.add(affixChips.sync)
  const offAffixChips = settingsStore.subscribe(affixChips.sync)
  const stopAffixChips = () => {
    offAffixChips()
    affixChips.stop()
  }

  // The look is in compact-header.css.
  const compactHeaderOn = pageOption('compactHeader')
  const syncHeader = () =>
    void win.document.documentElement.toggleAttribute('data-st-compact-header', compactHeaderOn())
  routeListeners.add(syncHeader)
  const offHeader = settingsStore.subscribe(syncHeader)

  // Per tab (R32): the open/closed state lives here, so it survives leaving and re-entering /trade.
  // Session storage carries it over page loads; merely touching it can throw when it is blocked.
  let session: Storage | undefined
  try {
    session = win.sessionStorage
  } catch {}
  const layout = createLayoutState(settingsStore, session)
  let sidebar: SidebarController | null = null
  let settingsLoaded = false
  const syncSidebar = () => {
    if (stopped || !settingsLoaded) return
    const onTrade = parseTradeLocation(getUrl()) !== null
    if (onTrade && !sidebar) {
      sidebar = startSidebar({
        win,
        settings: settingsStore,
        history: historyStore,
        pins: pinsStore,
        layout,
        health: featureHealth,
        search,
        listings: store,
        showListing: (id) => {
          dropGone()
          goToListing(id)
        },
        fromScalpel,
        onRoute(cb) {
          routeListeners.add(cb)
          return () => void routeListeners.delete(cb)
        },
        selectors: () => table,
        load: deps.loadSidebar,
        scrollbarRoom: import.meta.env.FIREFOX ? scrollbarRoom(win.document) : 0,
      })
    } else if (!onTrade && sidebar) {
      sidebar.stop()
      sidebar = null
    }
  }
  routeListeners.add(syncSidebar)
  // The sidebar waits for settings so it opens in the saved layout, not the defaults.
  void settingsReady.then(() => {
    settingsLoaded = true
    syncSidebar()
  })

  return {
    stop() {
      stopped = true
      link?.stop()
      link = null
      offTap()
      loadPace.stop()
      offShowListing()
      clearTimeout(dropTimer)
      offSettings()
      offTheme()
      offSearchBar()
      searchBar.clear()
      stopItemMods()
      stopTierEntry()
      stopRollSliders()
      for (const off of offTabTitle) off()
      tabTitle.stop()
      offNumberFields()
      numberFields.stop()
      offHeader()
      win.document.documentElement.removeAttribute('data-st-compact-header')
      mount?.stop()
      mount = null
      sidebar?.stop()
      sidebar = null
      routeListeners.clear()
      for (const s of [settingsStore, pinsStore, bookmarksStore]) s.dispose()
    },
  }
}
