import type { Handoff } from '@shared/trade-link/protocol'
import type { StoreApi } from 'zustand/vanilla'
import type { CurrentSearch } from '../content/current-search'
import type { FeatureHealthState } from '../content/health'
import type { HistoryState } from '../history/store'
import type { ListingStore } from '../listings/store'
import type { PinsState } from '../pins/store'
import type { SettingsState } from '../settings/store'
import type { SelectorTable } from '../site/selectors'
import type { PersistedStore } from '../storage/persist'
import type { LayoutState } from './layout-state'

// React-free on purpose: the content script imports this, the sidebar bundle implements it.

/** The price check Scalpel sent for this page's search. Lives in the content script, so it waits for a closed sidebar. */
export interface FromScalpelState {
  handoff: Handoff | null
  dismiss(): void
}

/** What the content script hands the lazily loaded sidebar bundle. */
export interface SidebarHost {
  /** The sidebar's shadow root (shell sheet adopted); the bundle adds its own sheet. */
  root: ShadowRoot
  /** The panel slot inside the plain-DOM shell, to render the React panel into. */
  container: HTMLElement
  win: Window
  settings: PersistedStore<SettingsState>
  history: PersistedStore<HistoryState>
  pins: PersistedStore<PinsState>
  layout: StoreApi<LayoutState>
  health: StoreApi<FeatureHealthState>
  search: Pick<CurrentSearch, 'get' | 'onChange'>
  listings: Pick<ListingStore, 'loaded' | 'onChange'>
  /** Scrolls the results to a listing. */
  showListing(id: string): void
  fromScalpel: StoreApi<FromScalpelState>
  onRoute(cb: () => void): () => void
  selectors(): SelectorTable
}

/** Returns an unmount function. */
export type MountSidebar = (host: SidebarHost) => () => void

/** The sidebar bundle publishes its mount function here, in the content script's isolated world. */
export const SIDEBAR_GLOBAL = '__scalpelTradeSidebar'
