import type { Handoff } from '@shared/trade-link/protocol'
import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import logo from '../../public/icon/32.png?url'
import { createBookmarksStore } from '../bookmarks/store'
import type { Rates } from '../background/prices'
import type { BookmarkFolder, BookmarkTrade } from '../bookmarks/types'
import type { FeatureHealthState } from '../content/health'
import { setAssetResolver } from '../asset-url'
import { adoptCss, createShadowHost, setTheme } from '../content/shadow'
import { watchSellers } from '../content/sellers-cue'
import { buildSidebarShell } from '../content/sidebar-shell'
import type { HistoryState } from '../history/store'
import type { HistoryEntry } from '../history/types'
import { createLiveFindsStore } from '../live-finds/store'
import type { LiveFind } from '../live-finds/types'
import { ListingStore } from '../listings/store'
import type { Listing } from '../listings/types'
import { createPinsStore, type PinnedItem } from '../pins/store'
import { createSettingsStore } from '../settings/store'
import { type ThemeChoice, themeFor } from '../settings/theme'
import { parseTradeLocation, type TradeLocation } from '../site/location'
import { tradeUrlFor } from '../site/open'
import type { SearchIconLookup } from '../site/search-icons-client'
import { createMemoryStorage } from '../storage/memory-kv'
import type { FromScalpelState } from './contract'
import type { SidebarEnv } from './env'
import { offsetFor } from './layout'
import { createLayoutState, type SidebarPage } from './layout-state'
import { Sidebar } from './Sidebar'
import sidebarCss from './sidebar.css?inline'
import type { BookmarksPageProps } from './pages/BookmarksPage'

// Storybook/test only: mocked stores over in-memory storage, and the sidebar in a real shadow root.

const ICON_URLS = import.meta.glob<string>('../assets/folder-icons/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
})
setAssetResolver((path) => (path === 'icon/32.png' ? logo : (ICON_URLS[`../assets/${path}`] ?? null)))

export const STORY_NOW = Date.parse('2026-12-16T12:00:00.000Z')
const ago = (mins: number) => new Date(STORY_NOW - mins * 60_000).toISOString()

export const POE1_URL =
  'https://www.pathofexile.com/trade/search/Standard/H4sIAAAAAAAACqtWKi5JLCktVrKqVsovKMnMz1OyUkrMq1Sq1QHLFCtZRVcrlVQWpILFU5R0lNIyc0pSi0ASsbWxtQADy6BQQQAAAA'

let n = 0
const id = (p: string) => `${p}-${++n}`

export function folder(title: string, icon: string | null, over: Partial<BookmarkFolder> = {}): BookmarkFolder {
  return { id: id('f'), title, game: 'poe1', icon, archivedAt: null, order: n, ...over }
}

export function trade(f: BookmarkFolder, title: string, over: Partial<BookmarkTrade> = {}): BookmarkTrade {
  return {
    id: id('t'),
    folderId: f.id,
    title,
    game: f.game,
    type: 'search',
    slug: `Ab${n}cD`,
    query: null,
    league: null,
    completedAt: null,
    order: n,
    ...over,
  }
}

export function historyEntry(title: string, minsAgo: number, mods?: string[], url = POE1_URL): HistoryEntry {
  const location = parseTradeLocation(url) as TradeLocation
  return {
    id: id('h'),
    title,
    location: { ...location, slug: `${location.slug}${n}` },
    ...(mods ? { mods } : {}),
    query: null,
    createdAt: ago(minsAgo),
  }
}

export interface StoryEnvOptions {
  folders?: BookmarkFolder[]
  trades?: BookmarkTrade[]
  history?: HistoryEntry[]
  /** The older searches still load. */
  historyLoading?: boolean
  pins?: PinnedItem[]
  finds?: LiveFind[]
  /** What the site loaded for the current search. */
  listings?: Listing[]
  rates?: Rates | null
  url?: string | null
  query?: unknown
  collapsed?: boolean
  page?: SidebarPage
  side?: 'left' | 'right'
  theme?: ThemeChoice
  readOnly?: boolean
  saveError?: string | null
  loading?: boolean
  failures?: Record<string, string>
  /** Item art for search rows (default: none, so rows show the glyph). */
  searchIcon?: SearchIconLookup
  /** A price check from Scalpel, shown as the card above the page. */
  handoff?: Handoff
  /** Whether Scalpel is connected (default: yes). */
  linked?: boolean
  /** Share storage with the caller, to inspect what was persisted. */
  storage?: ReturnType<typeof createMemoryStorage>
}

/** A SidebarEnv over in-memory stores, ready (or deliberately not) without async hydrate. */
export function makeStoryEnv(o: StoryEnvOptions = {}): SidebarEnv {
  const mem = o.storage ?? createMemoryStorage()
  const bookmarks = createBookmarksStore({ kv: mem.kv, hub: mem.hub })
  const pins = createPinsStore({ kv: mem.kv, hub: mem.hub })
  const liveFinds = createLiveFindsStore({ kv: mem.kv, hub: mem.hub })
  const settings = createSettingsStore({ kv: mem.kv, hub: mem.hub })
  const base = { ready: !o.loading, readOnly: !!o.readOnly, saveError: o.saveError ?? null }
  bookmarks.setState({ ...base, data: { folders: o.folders ?? [], trades: o.trades ?? [] } })
  // No background here, so this one makes its own changes.
  const history = Object.assign(
    createStore<HistoryState>((set) => ({
      ...base,
      entries: o.history ?? [],
      complete: !o.historyLoading,
      missing: false,
      log: (entry) => set((s) => ({ entries: [entry, ...s.entries] })),
      remove: (ids) => set((s) => ({ entries: s.entries.filter((e) => !ids.includes(e.id)) })),
      clear: () => set({ entries: [] }),
    })),
    { open: () => () => {} },
  )
  pins.setState({ ...base, pins: o.pins ?? [] })
  liveFinds.setState({ ...base, finds: o.finds ?? [] })
  settings.setState({
    ready: true,
    settings: {
      ...settings.getState().settings,
      sidebarSide: o.side ?? 'right',
      ...(o.theme ? { theme: o.theme } : {}),
    },
  })
  const health = createStore<FeatureHealthState>((set) => ({
    failures: o.failures ?? {},
    report: (name, err) => set((s) => ({ failures: { ...s.failures, [name]: String(err) } })),
    clear: (name) =>
      set((s) => {
        const { [name]: _gone, ...rest } = s.failures
        return { failures: rest }
      }),
  }))
  const fromScalpel = createStore<FromScalpelState>((set) => ({
    handoff: o.handoff ?? null,
    dismiss: () => set({ handoff: null }),
  }))
  const listings = new ListingStore()
  listings.put(o.listings ?? [])
  const url = o.url === undefined ? POE1_URL : o.url
  const getLocation = () => (url ? parseTradeLocation(url) : null)
  const layout = createLayoutState(settings)
  layout.getState().set({ collapsed: !!o.collapsed })
  if (o.page) layout.getState().set({ page: o.page })
  return {
    bookmarks,
    history,
    pins,
    liveFinds,
    settings,
    layout,
    health,
    fromScalpel,
    getLocation,
    getQuery: () => o.query ?? null,
    subscribe: () => () => {},
    recommendTitle: () => 'Ring (Rare)',
    open: () => {},
    hrefFor: (t, opts) => tradeUrlFor(getLocation(), t, 'Standard', opts),
    searchIcon: o.searchIcon ?? (() => null),
    dropFinds: (dropped) =>
      liveFinds.setState((s) => ({ finds: dropped === null ? [] : s.finds.filter((f) => f.id !== dropped) })),
    showFind: () => {},
    listings,
    showListing: () => {},
    getRates: async () => o.rates ?? null,
    copyText: async () => {},
    isLinked: async () => o.linked ?? true,
    now: () => STORY_NOW,
  }
}

/**
 * The sidebar docked beside a stand-in page, built like on the trade site: a shadow root with
 * the shell sheet, the plain-DOM rail, and the React panel (with its Tailwind sheet) in the slot.
 */
export function SidebarFrame({
  env,
  bookmarks,
  height = 640,
}: {
  env: SidebarEnv
  bookmarks?: BookmarksPageProps
  height?: number
}): JSX.Element {
  const slot = useRef<HTMLDivElement>(null)
  const width = useStore(env.layout, (s) => offsetFor(s.width, s.collapsed))
  const side = useStore(env.layout, (s) => s.side)
  useEffect(() => {
    const el = slot.current
    if (!el) return
    const { host, root } = createShadowHost(document, `st-story-${Math.random().toString(36).slice(2)}`, 'shell')
    host.style.cssText = 'display:block;height:100%;width:100%;'
    el.appendChild(host)
    const syncTheme = () =>
      setTheme(document, themeFor(env.settings.getState().settings.theme, env.getLocation()?.game ?? null))
    syncTheme()
    const offTheme = env.settings.subscribe(syncTheme)
    adoptCss(root, sidebarCss, { first: true })
    const shell = buildSidebarShell(document, root, env.layout)
    const offSellers = watchSellers(env.listings, env.layout, shell.setSellersCue)
    const container = document.createElement('div')
    container.className = 'st-sidebar-root'
    shell.panel.appendChild(container)
    const r = createRoot(container)
    r.render(<Sidebar env={env} bookmarks={bookmarks} />)
    return () => {
      offTheme()
      offSellers()
      r.unmount()
      shell.dispose()
      host.remove()
    }
  }, [])
  return (
    <div style={{ display: 'flex', flexDirection: side === 'right' ? 'row' : 'row-reverse', height }}>
      <div style={{ flex: 1, background: '#0c0c0f', color: '#5d5a52', padding: 16, fontSize: 12 }}>trade page</div>
      <div ref={slot} style={{ width, height: '100%', transition: 'width 150ms' }} />
    </div>
  )
}

export function pinnedItem(name: string, typeLine: string, over: Partial<PinnedItem> = {}, minsAgo = 5): PinnedItem {
  const listingId = id('p')
  return {
    listingId,
    game: 'poe1',
    pinnedAt: ago(minsAgo),
    searchSlug: 'Ab1cD',
    league: 'Standard',
    listing: {
      id: listingId,
      seller: { account: 'SellerOne', character: 'Charname' },
      price: { amount: 12, currency: 'chaos' },
      icon: null,
      indexed: null,
      instant: false,
      item: {
        name,
        typeLine,
        ilvl: 84,
        socketCount: 0,
        category: null,
        rarity: 'Rare',
        mods: [
          { text: '+92 to maximum Life', kind: 'explicit', statIds: [], affixName: 'Stalwart', tier: 'P1' },
          { text: '+41% to Fire Resistance', kind: 'explicit', statIds: [], affixName: null, tier: 'S2' },
          { text: '+38% to Cold Resistance', kind: 'explicit', statIds: [], affixName: null, tier: 'S3' },
          { text: '12% increased Movement Speed', kind: 'explicit', statIds: [], affixName: null, tier: 'P2' },
          { text: '+30 to Intelligence', kind: 'explicit', statIds: [], affixName: null, tier: 'S4' },
          {
            text: '+20% to Global Critical Strike Multiplier',
            kind: 'implicit',
            statIds: [],
            affixName: null,
            tier: null,
          },
        ],
      },
    },
    ...over,
  }
}

export function liveFind(name: string, baseType: string, over: Partial<LiveFind> = {}, minsAgo = 0): LiveFind {
  return {
    id: id('l'),
    game: 'poe1',
    url: 'https://www.pathofexile.com/trade/search/Standard/Ab1cD',
    tabId: 1,
    foundAt: ago(minsAgo),
    name,
    baseType,
    rarity: 'Rare',
    art: null,
    corrupted: false,
    matched: [
      { text: '+92 to maximum Life', kind: 'explicit' },
      { text: '+41% to Fire Resistance', kind: 'explicit' },
    ],
    price: { amount: 12, currency: 'chaos' },
    ...over,
  }
}

/** The same divine price in every story: 200 chaos in PoE1. */
export const STORY_RATES: Rates = {
  game: 'poe1',
  league: 'Standard',
  chaosPerDivine: 200,
  chaosValue: { chaos: 1, divine: 200, exalted: 10 },
  fetchedAt: STORY_NOW,
}

export function sellerListing(
  account: string,
  name: string,
  typeLine: string,
  price: Listing['price'],
  rarity = 'Rare',
): Listing {
  const { listing } = pinnedItem(name, typeLine)
  return { ...listing, seller: { account, character: null }, price, item: { ...listing.item, rarity } }
}
