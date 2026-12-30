import { createStore, type StoreApi } from 'zustand/vanilla'
import type { SettingsState } from '../settings/store'
import type { PersistedStore } from '../storage/persist'
import { clampSidebarWidth, type SidebarSide } from './layout'

export type SidebarPage = 'bookmarks' | 'history' | 'live' | 'pinned' | 'settings' | 'about'

export const SIDEBAR_PAGES: readonly SidebarPage[] = ['bookmarks', 'history', 'live', 'pinned', 'settings', 'about']

export interface LayoutState {
  side: SidebarSide
  width: number
  /** Per tab (R32): a new tab starts collapsed, and opening one never opens (and loads React in) the others. */
  collapsed: boolean
  /** The open page. Shared by the plain-DOM rail and the React panel. Per tab. */
  page: SidebarPage
  /** Ids of the expanded bookmark folders. Per tab. */
  openFolders: readonly string[]
  /** Ids of the expanded sections on the Settings page. Per tab. */
  openSections: readonly string[]
  /**
   * Updates the layout now. Side and width persist to settings (and so reach every tab) unless
   * `persist: false` (a resize drag in progress). The per-tab fields go to session storage instead.
   */
  set(
    patch: Partial<Pick<LayoutState, 'side' | 'width' | 'collapsed' | 'page' | 'openFolders' | 'openSections'>>,
    opts?: { persist?: boolean },
  ): void
}

export const LAYOUT_SESSION_KEY = 'scalpel-trade:sidebar'

type TabState = Pick<LayoutState, 'collapsed' | 'page' | 'openFolders' | 'openSections'>

/** What this tab's last page left behind. The trade site can write here too, so check every field. */
function readTab(session: Storage | undefined): Partial<TabState> {
  try {
    const v = JSON.parse(session?.getItem(LAYOUT_SESSION_KEY) ?? 'null') as Record<string, unknown> | null
    if (!v || typeof v !== 'object') return {}
    const out: Partial<TabState> = {}
    if (typeof v.collapsed === 'boolean') out.collapsed = v.collapsed
    if (SIDEBAR_PAGES.includes(v.page as SidebarPage)) out.page = v.page as SidebarPage
    if (Array.isArray(v.openFolders)) out.openFolders = v.openFolders.filter((id) => typeof id === 'string')
    if (Array.isArray(v.openSections)) out.openSections = v.openSections.filter((id) => typeof id === 'string')
    return out
  } catch {
    return {}
  }
}

/**
 * The sidebar's live layout. Side and width mirror Settings, but stay usable when the settings
 * store can't write (not hydrated, read-only, failing storage): the change applies locally and
 * persisting is best effort.
 *
 * Opening a bookmark loads a new page, so the per-tab fields are kept in `session` (the tab's session
 * storage) for the next page to pick up.
 */
export function createLayoutState(settings: PersistedStore<SettingsState>, session?: Storage): StoreApi<LayoutState> {
  const from = (s: SettingsState) => ({
    side: s.settings.sidebarSide,
    width: clampSidebarWidth(s.settings.sidebarWidth),
  })
  const store = createStore<LayoutState>((set, get) => ({
    ...from(settings.getState()),
    collapsed: true,
    page: 'bookmarks',
    openFolders: [],
    openSections: [],
    ...readTab(session),
    set(patch, opts = {}) {
      const next = { ...patch, ...(patch.width !== undefined ? { width: clampSidebarWidth(patch.width) } : {}) }
      set(next)
      const persisted = patch.side !== undefined || patch.width !== undefined
      if (opts.persist === false || !persisted) return
      const { side, width } = get()
      try {
        settings.getState().update({ sidebarSide: side, sidebarWidth: width })
      } catch {
        // not ready or read-only: keep the local layout for this page
      }
    },
  }))
  store.subscribe((s, prev) => {
    if (
      s.collapsed === prev.collapsed &&
      s.page === prev.page &&
      s.openFolders === prev.openFolders &&
      s.openSections === prev.openSections
    )
      return
    const { collapsed, page, openFolders, openSections } = s
    try {
      session?.setItem(LAYOUT_SESSION_KEY, JSON.stringify({ collapsed, page, openFolders, openSections }))
    } catch {
      // storage full or blocked: the next page starts collapsed
    }
  })
  let last = settings.getState().settings
  settings.subscribe((s) => {
    if (s.settings === last) return
    last = s.settings
    const next = from(s)
    const cur = store.getState()
    if (cur.side !== next.side || cur.width !== next.width) store.setState(next)
  })
  return store
}
