import { createRoot } from 'react-dom/client'
import { createBookmarksStore } from '../bookmarks/store'
import { adoptCss } from '../content/shadow'
import { defaultGetRates } from '../enhancers/equivalent-pricing'
import { createLiveFindsStore } from '../live-finds/store'
import type { DropFindsMessage, ShowFindMessage } from '../live-finds/types'
import { parseTradeLocation } from '../site/location'
import { openTrade, tradeUrlFor } from '../site/open'
import { createSearchIconLookup } from '../site/search-icons-client'
import { recommendTitle, searchedMods, titleWithMods } from '../site/search-title'
import { createChromeHub, createKv } from '../storage/kv'
import type { MountSidebar } from './contract'
import type { SidebarEnv } from './env'
import { Sidebar } from './Sidebar'
import sidebarCss from './sidebar.css?inline'

// Module level, so closing and reopening the sidebar keeps what it knows.
const searchIcon = createSearchIconLookup((m) => chrome.runtime.sendMessage(m))

/** Mounts the React sidebar into the host's shadow root. Runs inside the lazily loaded sidebar bundle. */
export const mountSidebar: MountSidebar = (host) => {
  const { win } = host
  const storage = { kv: createKv(chrome.storage.local), hub: createChromeHub('local') }
  const bookmarks = createBookmarksStore(storage)
  void bookmarks.hydrate().catch(() => {})
  const liveFinds = createLiveFindsStore(storage)
  void liveFinds.hydrate().catch(() => {})
  // Throws when the extension was updated under this page: the page needs a reload then.
  const tell = (m: DropFindsMessage | ShowFindMessage) =>
    void Promise.resolve()
      .then(() => chrome.runtime.sendMessage(m))
      .catch(() => {})

  const getLocation = () => parseTradeLocation(win.location.href)
  const leagueFor = (game: 'poe1' | 'poe2') => {
    const loc = getLocation()
    return loc && loc.game === game && loc.league ? loc.league : 'Standard'
  }

  const env: SidebarEnv = {
    bookmarks,
    history: host.history,
    pins: host.pins,
    liveFinds,
    settings: host.settings,
    layout: host.layout,
    health: host.health,
    fromScalpel: host.fromScalpel,
    getLocation,
    // Only a search page has a query; the last search's would be stale on an exchange page.
    getQuery: () => (getLocation()?.type === 'search' ? host.search.get() : null),
    subscribe(cb) {
      const offs = [host.search.onChange(cb), host.onRoute(cb)]
      return () => {
        for (const off of offs) off()
      }
    },
    recommendTitle() {
      const loc = getLocation()
      const sel = host.selectors().games[loc?.game ?? 'poe1']
      const mods = loc?.type === 'search' ? searchedMods(win.document, sel, host.search.get()) : []
      return titleWithMods(recommendTitle(win.document, sel), mods)
    },
    open: (t, opts) => void openTrade(win, t, leagueFor(t.game), opts),
    hrefFor: (t, opts) => tradeUrlFor(getLocation(), t, leagueFor(t.game), opts),
    searchIcon,
    dropFinds: (id) => tell({ type: 'liveDrop', id }),
    showFind: (id) => tell({ type: 'liveShow', id }),
    listings: host.listings,
    showListing: host.showListing,
    getRates: defaultGetRates,
    copyText: (text) => win.navigator.clipboard.writeText(text),
    isLinked: async () => (await chrome.runtime.sendMessage<unknown, unknown>({ type: 'linkStatus' })) === true,
    now: () => Date.now(),
  }

  // Tailwind for the panel only (R24), ahead of the shell sheet so the host tokens win ties.
  adoptCss(host.root, sidebarCss, { first: true })
  const container = win.document.createElement('div')
  container.className = 'st-sidebar-root'
  host.container.appendChild(container)
  const root = createRoot(container)
  root.render(<Sidebar env={env} />)
  return () => {
    root.unmount()
    container.remove()
    bookmarks.dispose()
    liveFinds.dispose()
  }
}
