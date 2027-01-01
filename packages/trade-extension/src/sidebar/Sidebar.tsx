import { type CSSProperties, type PointerEvent as ReactPointerEvent, useRef } from 'react'
import { useStore } from 'zustand'
import { type MessageKey, t } from '../messages'
import { type SidebarEnv, SidebarEnvContext, useEnv } from './env'
import { attempt, usePage, useStoreStatus } from './hooks'
import { clampSidebarWidth } from './layout'
import type { SidebarPage } from './layout-state'
import { BookmarksPage, type BookmarksPageProps } from './pages/BookmarksPage'
import { AboutPage } from './pages/AboutPage'
import { HistoryPage } from './pages/HistoryPage'
import { LivePage } from './pages/LivePage'
import { PinnedPage } from './pages/PinnedPage'
import { SellersPage } from './pages/SellersPage'
import { SettingsPage } from './pages/SettingsPage'
import { Banner } from './ui/Banner'
import { FromScalpelCard } from './ui/FromScalpelCard'
import { LiveSearchBanner } from './ui/LiveSearchBanner'
import { PageErrorBoundary } from './ui/PageErrorBoundary'

const PAGE_TITLES: Record<SidebarPage, MessageKey> = {
  bookmarks: 'nav_bookmarks',
  history: 'nav_history',
  live: 'nav_live',
  sellers: 'nav_sellers',
  pinned: 'nav_pinned',
  settings: 'nav_settings',
  about: 'nav_about',
}

/** Human names for featureHealth keys, for the banner. */
const FEATURE_NAMES: Record<string, MessageKey> = {
  sidebar: 'feature_sidebar',
  mount: 'feature_mount',
  equivalentPricing: 'feature_equivalent_pricing',
  highlightStats: 'feature_highlight_stats',
  maxSockets: 'feature_max_sockets',
  pinnable: 'feature_pinnable',
  regroupSimilars: 'feature_regroup_similars',
  tierBadges: 'feature_tier_badges',
  magebloodLegacies: 'feature_mageblood_legacies',
  addMods: 'feature_add_mods',
  oneLine: 'feature_one_line',
  itemLinks: 'feature_item_links',
  copyItem: 'feature_copy_item',
  itemMods: 'feature_item_mods',
}

export const featureName = (key: string): string => (key in FEATURE_NAMES ? t(FEATURE_NAMES[key]) : key)

function PageBody({ page, bookmarks }: { page: SidebarPage; bookmarks?: BookmarksPageProps }): JSX.Element {
  const env = useEnv()
  // History, pins and live finds are disposable; bookmarks and settings are the user's and never reset from here.
  const reset =
    page === 'history'
      ? () => env.history.getState().clear()
      : page === 'pinned'
        ? () => env.pins.getState().clear()
        : page === 'live'
          ? () => env.dropFinds(null)
          : undefined
  return (
    <PageErrorBoundary key={page} onReset={reset}>
      <PageContent page={page} bookmarks={bookmarks} />
    </PageErrorBoundary>
  )
}

function PageContent({ page, bookmarks }: { page: SidebarPage; bookmarks?: BookmarksPageProps }): JSX.Element {
  switch (page) {
    case 'bookmarks':
      return <BookmarksPage {...bookmarks} />
    case 'history':
      return <HistoryPage />
    case 'live':
      return <LivePage />
    case 'sellers':
      return <SellersPage />
    case 'pinned':
      return <PinnedPage />
    case 'settings':
      return <SettingsPage />
    case 'about':
      return <AboutPage />
  }
}

/**
 * The React panel. The rail beside it is plain DOM in the content script
 * (content/sidebar-shell.ts); both follow `env.layout` (side, collapsed, page).
 */
export function Sidebar({
  env,
  bookmarks,
}: {
  env: SidebarEnv
  /** Initial Bookmarks view (stories). */
  bookmarks?: BookmarksPageProps
}): JSX.Element {
  return (
    <SidebarEnvContext.Provider value={env}>
      <PanelFrame bookmarks={bookmarks} />
    </SidebarEnvContext.Provider>
  )
}

function PanelFrame({ bookmarks }: { bookmarks?: BookmarksPageProps }): JSX.Element {
  const env = useEnv()
  const page = useStore(env.layout, (s) => s.page)
  const fontScale = useStore(env.settings, (s) => s.settings.fontScale)
  return (
    <div
      className="st-sidebar flex h-full w-full text-text bg-bg-solid"
      style={{ '--font-scale': String(fontScale) } as CSSProperties}
    >
      <Panel page={page} bookmarks={bookmarks} />
    </div>
  )
}

function Panel({ page, bookmarks }: { page: SidebarPage; bookmarks?: BookmarksPageProps }): JSX.Element {
  const env = useEnv()
  const failures = useStore(env.health, (s) => s.failures)
  const failing = Object.keys(failures)
  const title = t(PAGE_TITLES[page])
  return (
    <section className="relative flex-1 min-w-0 flex flex-col">
      <header className="flex items-center h-[44px] shrink-0 px-4 border-b border-border">
        <h1 id="st-panel-title" className="flex-1 min-w-0 truncate text-[13px] font-semibold text-text">
          {title}
        </h1>
      </header>
      {/* Firefox has no link to Scalpel. */}
      <LiveSearchMute />
      {failing.length > 0 && (
        <div className="px-4 pt-[8px]">
          <Banner tone="warn">{t('health_banner', { features: failing.map(featureName).join(', ') })}</Banner>
        </div>
      )}
      <div className="st-scroll flex-1 min-h-0 overflow-y-auto px-4 py-[10px]">
        <FromScalpelCard />
        <PageBody page={page} bookmarks={bookmarks} />
      </div>
      <ResizeHandle />
    </section>
  )
}

/** The mute switch of the live search on screen. Nothing on any other page. */
function LiveSearchMute(): JSX.Element | null {
  const env = useEnv()
  const { location } = usePage(env)
  const liveMuted = useStore(env.settings, (s) => s.settings.liveMuted)
  const { writable } = useStoreStatus(env.settings)
  if (!location?.live || !location.slug) return null
  const slug = location.slug
  const muted = liveMuted.includes(slug)
  return (
    <div className="px-4 pt-[8px]">
      <LiveSearchBanner
        muted={muted}
        disabled={!writable}
        onToggle={() =>
          attempt(() =>
            env.settings.getState().update({
              liveMuted: muted ? liveMuted.filter((s) => s !== slug) : [...liveMuted, slug],
            }),
          )
        }
      />
    </div>
  )
}

/** Drag the panel's inner edge to resize. Live while dragging, persisted on release. */
function ResizeHandle(): JSX.Element {
  const env = useEnv()
  const side = useStore(env.layout, (s) => s.side)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, width: env.layout.getState().width }
  }
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const delta = side === 'right' ? d.x - e.clientX : e.clientX - d.x
    env.layout.getState().set({ width: clampSidebarWidth(d.width + delta) }, { persist: false })
  }
  const onUp = () => {
    if (!drag.current) return
    drag.current = null
    env.layout.getState().set({ width: env.layout.getState().width })
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title={t('sidebar_resize')}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      className={`absolute top-0 bottom-0 w-[6px] cursor-col-resize z-10 hover:bg-[var(--accent-dim)] transition-colors ${
        side === 'right' ? 'left-[-3px]' : 'right-[-3px]'
      }`}
    />
  )
}
