import { createContext, useContext } from 'react'
import type { StoreApi } from 'zustand/vanilla'
import type { Rates } from '../background/prices'
import type { BookmarksState } from '../bookmarks/store'
import type { FeatureHealthState } from '../content/health'
import type { HistoryState } from '../history/store'
import type { FromScalpelState, SidebarHost } from './contract'
import type { SettingsState } from '../settings/store'
import type { Game, TradeLocation } from '../site/location'
import type { LiveFindsState } from '../live-finds/store'
import type { PinsState } from '../pins/store'
import type { OpenTarget } from '../site/open'
import type { SearchIconLookup } from '../site/search-icons-client'
import type { PersistedStore } from '../storage/persist'
import type { LayoutState } from './layout-state'

/** Everything the sidebar UI reads and does. The real one is built in mount.tsx; stories build mocks. */
export interface SidebarEnv {
  bookmarks: PersistedStore<BookmarksState>
  history: PersistedStore<HistoryState>
  pins: PersistedStore<PinsState>
  /** Read only here: `dropFinds` changes it, in the background. */
  liveFinds: PersistedStore<LiveFindsState>
  settings: PersistedStore<SettingsState>
  layout: StoreApi<LayoutState>
  health: StoreApi<FeatureHealthState>
  /** The price check Scalpel sent for this search, shown above every page until dismissed. */
  fromScalpel: StoreApi<FromScalpelState>
  /** The trade page the user is on, or null off a trade page. */
  getLocation(): TradeLocation | null
  /** The current search's query (tap or slug decode); null off a search page. */
  getQuery(): unknown | null
  /** Fires on route and search changes. */
  subscribe(cb: () => void): () => void
  recommendTitle(): string
  open(t: OpenTarget, opts?: { live?: boolean }): void
  hrefFor(t: OpenTarget, opts?: { live?: boolean }): string
  /** Art for the item a saved search is about (null: none fits), at once when it is known. */
  searchIcon: SearchIconLookup
  /** Takes one live find off the list, or all of them (null). */
  dropFinds(id: string | null): void
  /** Goes to a live find in the tab that found it. */
  showFind(id: string): void
  /** The listings the site loaded for the current search. */
  listings: SidebarHost['listings']
  /** Goes to a listing on this page. */
  showListing(id: string): void
  /** poe.ninja's rates, as the price conversion on the listings has them; null when there are none. */
  getRates(game: Game, league: string): Promise<Rates | null>
  copyText(text: string): Promise<void>
  /** Whether this browser is connected to the Scalpel app. Never starts a connection. */
  isLinked(): Promise<boolean>
  now(): number
}

export const SidebarEnvContext = createContext<SidebarEnv | null>(null)

export function useEnv(): SidebarEnv {
  const env = useContext(SidebarEnvContext)
  if (!env) throw new Error('SidebarEnvContext missing')
  return env
}
