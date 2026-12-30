import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PluginHost } from '../plugins/PluginHost'
import { PluginTabHost } from '../plugins/PluginTabHost'
import type { RegisteredTab } from '../plugins/PluginHost'
import type { AppSettings, RuntimeSettings, OverlayData, PoeItem, PriceInfo } from '@shared/types'
import { isHideableTabKey } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'
import type { ExternalLinkTarget } from '@shared/external-link'
import { externalLinkUrl, ninjaLinkUrl } from '@shared/external-link'
import { getGameFeatures } from '@shared/game-features'
import type { OverlayGameBounds } from '@shared/contracts/overlay'
import { PoeVersionProvider } from '../shared/poe-version-context'
import { useCurrentLocale } from '../shared/locale'
import { CurrencyLabelsProvider } from '../shared/currency-labels-context'
import { useReportInputFocus } from '../shared/use-report-input-focus'
import { useCurrentZone } from '../shared/use-current-zone'
import { FilterPanel } from '../features/filter/FilterPanel'
import { SettingsPanel } from '../features/settings/SettingsPanel'
import { SocketRecolor } from '../features/socket-recolor'
import { DustExplorer } from '../features/dust-explorer'
import { DivCardExplorer } from '../features/div-card-explorer'
import { RegexTool } from '../features/regex'
import { LiveHitsPanel, useLiveHitsState } from '../features/live-hits/LiveHitsPanel'
import { ExtraFeaturesPanel } from '../components/extra-features/ExtraFeaturesPanel'
import { PriceCheck } from '../features/price-check'
import { PriceCheckSkeleton } from '../features/price-check/PriceCheckSkeleton'
import { SnapGhosts } from './SnapGhosts'
import { PanelResize } from './PanelResize'
import { usePanelZoom } from './usePanelZoom'
import { useReadingAnchor } from './useReadingAnchor'
import { panelLayout, PANEL_TOP, SISTER_WIDTH, type PanelSize } from './size'
import { portalRects, type Rect, viewportFor } from './portal-rects'
import { TitleBar } from './TitleBar'
import { ErrorBanner } from '../components/ErrorBanner'
import { UpdateBanner } from './UpdateBanner'
import { FilterInfoBanner } from './FilterInfoBanner'
import { useFilterSync } from './useFilterSync'
import { AuditView } from './AuditView'
import { Notice } from './Notice'
import { SisterOverlay } from './SisterOverlay'
import { TierItemsSister } from './TierItemsSister'
import { getActiveMatch } from '../shared/activeMatch'
import { ItemSearchCombobox } from '../components/ItemSearchCombobox'
import { Search } from '@icon-park/react'
import {
  IP,
  iconMap,
  divCardArtMap,
  initIconMap,
  initItemClassMaps,
  initPoeVersion,
  initUniquesByBase,
  mergeIconCache,
} from '../shared/constants'
import { initManifest, getManifest } from '../shared/manifest'
import { createTryHotkey } from '../components/primitives/hotkey-collisions'
import { PluginErrorBanner } from '../plugins/PluginErrorBanner'
import { usePluginAutoUpdate } from '../plugins/use-plugin-auto-update'
import type { BrokenPlugin } from '../plugins/PluginErrorBanner'
import { restorableView, type View } from './view'
import { usePanelView } from './usePanelView'

/** Shape published to globalThis.__scalpel so the plugin SDK can read live
 *  icon maps without importing renderer-internal modules directly. */
interface ScalpelGlobal {
  iconMap: Record<string, string>
  divCardArtMap: Map<string, string>
}

/** Slack added around the measured rects when sizing the overlay window, set by
 *  the two things a bounding rect does not account for: the panel's drop shadow
 *  (0 8px 32px, so 40px), and the slide-in animation, measured at its 30px start
 *  offset and travelling to 0 -- 45px once overlayScale 1.5 is applied. */
const VIEWPORT_MARGIN = 48

export default function App(): JSX.Element {
  const { view, setView, openView, closeView, closing } = usePanelView()
  // External requests to focus a specific settings tab (e.g. cheat-sheets
  // overlay's "Open Sheet Settings" button). Counter bumps each time so
  // SettingsPanel can detect re-requests for the same tab. Cleared whenever
  // the user leaves settings so a later gear-icon open doesn't inherit a
  // stale request from a previous cheat-sheet-driven open.
  const [settingsTabRequest, setSettingsTabRequest] = useState<{ tab: string; n: number } | null>(null)
  useEffect(() => {
    if (view !== 'setup') setSettingsTabRequest(null)
  }, [view])
  const showCountRef = useRef(0)
  const wasHiddenRef = useRef(true)
  const showAnimDone = useRef(false)
  const [overlayData, setOverlayData] = useState<OverlayData | null>(null)
  const [searchId, setSearchId] = useState(0)
  const [settings, setSettings] = useState<RuntimeSettings | null>(null)
  const [gameBounds, setGameBounds] = useState<OverlayGameBounds | null>(null)
  // Read from inside the 100 ms reporting tick, whose effect must not be torn
  // down and rebuilt every time the game is resized.
  const gameBoundsRef = useRef<OverlayGameBounds | null>(null)
  gameBoundsRef.current = gameBounds
  const [resizePreview, setResizePreview] = useState<PanelSize | null>(null)
  const [cursorSide, setCursorSide] = useState<'left' | 'right'>('right')
  const [savedOffset, setDragOffset] = useState({ x: 0, y: 0 })
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const dragging = useRef<{ startX: number; startY: number; origOffsetX: number; origOffsetY: number } | null>(null)
  // Set while a titlebar drag is in flight; called to tear it down if the overlay
  // hides (ESC/hotkey) before the user releases the mouse — otherwise the snap
  // ghost stays painted at the mount point after the panel disappears.
  const cancelDragRef = useRef<(() => void) | null>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  // Price and tier siblings are mutually exclusive and can render nothing.
  // Only reserve width when an actual companion panel is mounted.
  const sisterRef = useRef<HTMLDivElement | null>(null)
  const [hasSister, setHasSister] = useState(false)
  const attachSister = useCallback((node: HTMLDivElement | null) => {
    sisterRef.current = node
    setHasSister(!!node)
  }, [])
  const [tierSisterOpen, setTierSisterOpen] = useState(false)

  // Lifted breakpoint selection -- persists across tier-move refreshes
  const [selectedBpIndex, setSelectedBpIndex] = useState<number | null>(null)
  const [selectedQualityBpIndex, setSelectedQualityBpIndex] = useState<number | null>(null)
  const [selectedStrandBpIndex, setSelectedStrandBpIndex] = useState<number | null>(null)
  const prevItemKey = useRef<string>('')
  // Set when a click inside the tier sister fires lookup-base-type. Consumed by
  // the next overlay-data arrival so that drill-down synth items don't invalidate
  // the tier sister freeze (real hotkey arrivals will, since they leave it false).
  const drillDownPendingRef = useRef(false)
  const [auditBlockIndex, setAuditBlockIndex] = useState<number | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  // PoE version detection. `features` is the single source of truth for UI
  // divergence between PoE1 and PoE2 -- prefer it over branching on poeVersion.
  const [poeVersion, setPoeVersion] = useState<1 | 2 | null>(null)
  const locale = useCurrentLocale()
  const features = getGameFeatures(poeVersion)
  const liveHits = useLiveHitsState()
  // Without the link nothing comes in either.
  const liveNotify = (settings?.tradeLinkEnabled ?? true) && (settings?.liveNotifyEnabled ?? true)

  // Swap the per-version icon CDN sheet into the shared iconMap whenever the
  // version changes. In practice this fires once per process (we relaunch on
  // game switch), but gating on the effect keeps it robust to null -> version.
  // After the bundled sheet loads, merge in any runtime-harvested entries from
  // disk so icons for items we didn't ship art for show up immediately instead
  // of waiting for the next trade fetch to re-populate them.
  useEffect(() => {
    if (!poeVersion) return
    initPoeVersion(poeVersion)
    initIconMap(poeVersion)
    initUniquesByBase(poeVersion)
    initItemClassMaps(poeVersion)
    window.api.getIconCache().then(mergeIconCache)
    window.api.getManifest().then(initManifest)
    // Publish iconMap and divCardArtMap to globalThis so the plugin SDK's
    // forked ItemChip and getItemIcon can read the same live maps without
    // importing renderer-internal modules. The maps are mutated in place by
    // mergeIconCache, so this reference stays valid across cache updates.
    ;(globalThis as unknown as { __scalpel?: ScalpelGlobal }).__scalpel = {
      iconMap,
      divCardArtMap,
    }
  }, [poeVersion])

  // Live-merge newly-harvested icons as trade-fetch responses arrive so the
  // filter hero, price-check hero, and other iconMap consumers reflect new
  // base-type art without waiting for a restart.
  useEffect(() => {
    return window.api.onIconCacheUpdated(mergeIconCache)
  }, [])

  useReportInputFocus()

  // Auto-update state
  const [updateVersion, setUpdateVersion] = useState<string | null>(null)
  const [updateProgress, setUpdateProgress] = useState<number | null>(null)
  const [updateReady, setUpdateReady] = useState(false)
  const [justUpdated, setJustUpdated] = useState<string | null>(null)
  const [brickedRelease, setBrickedRelease] = useState<{ version: string; message: string | null } | null>(null)

  // Price check state
  const [priceCheckData, setPriceCheckData] = useState<{
    item: PoeItem
    priceInfo?: PriceInfo
    statFilters: Array<{
      id: string
      text: string
      value: number | null
      min: number | null
      max: number | null
      enabled: boolean
      type: string
      learned?: boolean
    }>
    league: string
    chaosPerDivine?: number
    poe2ChaosPerDivine?: number
    divineGraph?: (number | null)[]
    unidCandidates?: Array<{ name: string; chaosValue: number }>
    sessionId: number
    learnedDecisions: Record<string, boolean>
  } | null>(null)

  // Transient settings banner (hotkey collisions -> red, protected PoE hotkeys -> orange)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [settingsErrorTone, setSettingsErrorTone] = useState<'error' | 'warn'>('error')
  const settingsErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showSettingsError = (msg: string, tone: 'error' | 'warn' = 'error'): void => {
    setSettingsError(msg)
    setSettingsErrorTone(tone)
    if (settingsErrorTimer.current) clearTimeout(settingsErrorTimer.current)
    const ms = tone === 'warn' ? 5000 : 3000
    settingsErrorTimer.current = setTimeout(() => setSettingsError(null), ms)
  }

  usePluginAutoUpdate({
    enabled: settings?.pluginAutoUpdate ?? false,
    registryUrl: settings?.pluginRegistryUrl,
    onApplied: (applied) => {
      showSettingsError(
        applied.map((a) => m.settings_plg_auto_updated({ name: a.name, version: a.version })).join(' · '),
        'warn',
      )
    },
  })

  const updateSetting = useCallback(<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void => {
    window.api.setSetting(key, value)
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev))
  }, [])
  const regexTryHotkey = createTryHotkey(() => settings as RuntimeSettings, poeVersion ?? 1, showSettingsError)

  // Elevation warning
  const [needsElevation, setNeedsElevation] = useState(false)

  const filterSync = useFilterSync(settings?.activeProfile?.filterPath)

  const currentZone = useCurrentZone()

  const [pluginTabs, setPluginTabs] = useState<RegisteredTab[]>([])

  const onSubscribeCurrentItem = useCallback(
    (h: (i: PoeItem) => void): (() => void) => window.api.onOverlayData((d) => h(d.item)),
    [],
  )
  const onSubscribeCurrentZone = useCallback(
    (h: (z: import('@shared/types').Zone) => void): (() => void) =>
      window.api.onZoneChanged((z) => {
        if (z !== null) h(z)
      }),
    [],
  )
  const onSubscribeLeagueChange = useCallback(
    (h: (l: string) => void): (() => void) => window.api.onLeagueUpdated((league) => h(league)),
    [],
  )

  const [brokenPlugins, setBrokenPlugins] = useState<BrokenPlugin[]>([])

  const handlePluginError = useCallback((id: string, err: Error): void => {
    setBrokenPlugins((prev) => {
      if (prev.find((p) => p.id === id)) return prev
      return [...prev, { id, message: err.message }]
    })
    if (window.__SCALPEL_DEBUG_LOG) {
      console.warn('[plugin error]', id, err)
    }
  }, [])

  const dismissBrokenPlugin = useCallback((id: string): void => {
    setBrokenPlugins((prev) => prev.filter((p) => p.id !== id))
  }, [])

  const handleToggleZoneAreaLevel = useCallback((next: boolean) => {
    setSettings((prev) => (prev ? { ...prev, useCurrentZoneAreaLevel: next } : prev))
    window.api.setSetting('useCurrentZoneAreaLevel', next)
  }, [])

  useEffect(() => {
    window.api.getSettings().then(setSettings)
    // Pull initial overlay state that may have been set before renderer loaded
    window.api.getOverlayState().then((state) => {
      if (state.poeVersion) setPoeVersion(state.poeVersion)
      if (state.gameBounds) setGameBounds(state.gameBounds)
    })
    // Pull cached updater state so a late-mount overlay sees anything that already fired.
    window.api.getUpdateState().then((s) => {
      if (s.updateVersion) setUpdateVersion(s.updateVersion)
      if (s.updateReady) setUpdateReady(true)
      if (s.brickedRelease) setBrickedRelease(s.brickedRelease)
    })
    const unsubElevation = window.api.onElevationHint(() => setNeedsElevation(true))

    const unsubs = [
      window.api.onPoeVersion((v) => setPoeVersion(v)),
      window.api.onUpdateAvailable((version) => setUpdateVersion(version)),
      window.api.onBrickedRelease((info) => setBrickedRelease(info)),
      window.api.onUpdateDownloadProgress((percent) => setUpdateProgress(percent)),
      window.api.onUpdateDownloaded(() => {
        setUpdateProgress(null)
        setUpdateReady(true)
      }),
      window.api.onUpdateRescinded(() => {
        setUpdateVersion(null)
        setUpdateProgress(null)
        setUpdateReady(false)
      }),
      window.api.onUpdateApplied((version, savedState) => {
        setJustUpdated(version)
        setTimeout(() => setJustUpdated(null), 4000)
        if (savedState) {
          // Restore overlay data and price check data
          if (savedState.overlayData) setOverlayData(savedState.overlayData as OverlayData)
          if (savedState.priceCheckData) setPriceCheckData(savedState.priceCheckData as typeof priceCheckData)
          // Restore the view
          const restored = restorableView(savedState.view)
          if (restored) setView(restored)
        }
      }),
      window.api.onCursorSide((side) => {
        // While the panel is dragged away from either edge, ignore cursor-side flips
        // (basePanelLeft follows cursorSide, so flipping would yank the floating panel
        // between the two mount X positions when hotkeying between stash and inventory).
        if (dragOffsetRef.current.x !== 0 || dragOffsetRef.current.y !== 0) return
        setCursorSide(side)
      }),
      window.api.onOverlayData((data, requested) => {
        // Tier-sister freeze: a drill-down click set the flag, so leave the freeze
        // alone (the synth item often has empty baseTypes). Anything else (real
        // hotkey, search combobox, etc.) is a genuine new arrival -- drop the
        // freeze so the next render re-captures from the new tier's live data.
        const wasDrillDown = drillDownPendingRef.current
        drillDownPendingRef.current = false
        if (!wasDrillDown) frozenTierSisterDataRef.current = null

        setOverlayData(data)
        setSearchId((id) => id + 1)
        setNeedsElevation(false)

        // Only reset breakpoint selection when a genuinely different item arrives
        const itemKey = `${data.item.name}|${data.item.baseType}`
        const isNewItem = itemKey !== prevItemKey.current
        if (isNewItem) {
          setSelectedBpIndex(null)
          setSelectedQualityBpIndex(null)
          setSelectedStrandBpIndex(null)
          setAuditBlockIndex(null)
          prevItemKey.current = itemKey
        }

        // A refresh (an edit, a filter reload) asks for no view: it must not change
        // tabs, or open a panel the user closed. The one exception is the no-filter
        // notice, which is out of date once an item has been evaluated.
        if (requested) openView(requested)
        else setView((prev) => (prev === 'no-filter' ? 'item' : prev))
      }),
      window.api.onPriceCheck((data) => {
        setPriceCheckData({ ...data, _key: Date.now() } as typeof data & { _key: number })
      }),
      window.api.onPriceCheckOpen(() => {
        // Keep the previous priceCheckData mounted until the new data arrives -- nulling
        // here unmounts the sister mid-drill-down, which re-plays its slide animation and
        // loses its internal entry state. Showing one frame of stale data is cheaper than
        // losing the "stay open across clicks" behavior users expect.
        openView('pricecheck')
      }),
      window.api.onNoFilterLoaded(() => openView('no-filter')),
      window.api.onNoItemInClipboard(() => openView('no-item')),
      window.api.onOverlayHide(() => {
        window.api.reportOverlayHide('received')
        cancelDragRef.current?.()
        closeView(() => {
          // The second frame only starts once the one without the panel is out, so a
          // late report means painting is stuck even though this code is running.
          // A covered window gets no frames at all, which is not a stall.
          if (document.hidden) window.api.reportOverlayHide('painted')
          else requestAnimationFrame(() => requestAnimationFrame(() => window.api.reportOverlayHide('painted')))
        })
      }),
      window.api.onOpenSettings(() => openView('setup')),
      window.api.onOpenView((v, tab) => {
        const valid = ['setup', 'dust', 'divcards', 'regex', 'livehits'] as const
        if (!valid.includes(v as (typeof valid)[number])) return
        // Don't reopen tabs that the active game has disabled (e.g. regex on PoE2).
        const active = getGameFeatures(settings?.poeVersion ?? 1)
        if (v === 'dust' && !active.dustExplorer) return
        if (v === 'divcards' && !active.divCards) return
        if (v === 'regex' && !active.regexTool) return
        openView(v as View)
        // Optional second arg: the settings sub-tab to focus. Bump a
        // counter alongside so re-opens to the same tab still re-trigger
        // the switch in SettingsPanel.
        if (v === 'setup' && tab) setSettingsTabRequest((prev) => ({ tab, n: (prev?.n ?? 0) + 1 }))
      }),
      window.api.onGameBounds((bounds) => setGameBounds(bounds)),
      window.api.onSkipAnimation(() => {
        if (panelRef.current) panelRef.current.style.animation = 'none'
      }),
      window.api.onSettingUpdated((key, value) => {
        setSettings((prev) => (prev ? { ...prev, [key]: value } : prev))
      }),
    ]

    return () => {
      for (const unsub of unsubs) unsub()
      unsubElevation()
    }
  }, [])

  // Scroll content to top when switching to item view
  useEffect(() => {
    if (view === 'item' && contentRef.current) {
      contentRef.current.scrollTop = 0
    }
  }, [view])

  // Lock interactive mode while native <select> dropdowns are open so click-through
  // doesn't activate when the dropdown extends past the panel bounds
  useEffect(() => {
    const onFocus = (e: FocusEvent): void => {
      if (e.target instanceof HTMLSelectElement) window.api.lockInteractive()
    }
    const onBlur = (e: FocusEvent): void => {
      if (e.target instanceof HTMLSelectElement) window.api.unlockInteractive()
    }
    document.addEventListener('focus', onFocus, true)
    document.addEventListener('blur', onBlur, true)
    return () => {
      document.removeEventListener('focus', onFocus, true)
      document.removeEventListener('blur', onBlur, true)
    }
  }, [])

  // No-op: onboarding is handled by the app window, not the overlay

  const close = (): void => {
    cancelDragRef.current?.()
    closeView()
    window.api.closeOverlay()
  }

  const bounds = gameBounds ?? { gameWidth: window.innerWidth, gameHeight: window.innerHeight, sidebarWidth: 0 }
  const layout = panelLayout(
    bounds,
    cursorSide,
    resizePreview ?? settings?.overlaySize ?? {},
    settings?.overlayScale ?? 1,
    settings?.fontScale ?? 1,
    savedOffset,
    hasSister,
  )
  const { leftMountX, rightMountX, basePanelLeft, offset: dragOffset, zoom: frameScale, sisterLeft } = layout
  // Keep saved dimensions in the original frame units, including automatic
  // sizing on high-resolution displays. Zoom only changes the content area.
  // It comes with the resizable overlay, so a saved zoom waits while that's off.
  const zoomEnabled = settings?.overlayResizable ?? false
  const zoom = (zoomEnabled ? settings?.overlayZoom : null) ?? frameScale
  const contentWidth = layout.visualWidth / zoom
  const contentMaxHeight = (layout.maxHeight * frameScale) / zoom

  const skipAnimRef = useRef(false)
  const isMounted = dragOffset.x === 0 && dragOffset.y === 0

  // Snap target during drag
  const [snapTarget, setSnapTarget] = useState<'left' | 'right' | null>(null)
  const snapTargetRef = useRef<'left' | 'right' | null>(null)
  snapTargetRef.current = snapTarget
  const isHidden = view === 'idle' && !closing && !justUpdated

  const rememberRow = useReadingAnchor(contentRef, zoom, resizePreview, settings?.overlaySize)
  const changeZoom = useCallback(
    (value: number | null, event: WheelEvent | KeyboardEvent) => {
      rememberRow(event)
      updateSetting('overlayZoom', value)
    },
    [rememberRow, updateSetting],
  )
  const showZoom = usePanelZoom(
    wrapperRef,
    zoomEnabled && !isHidden && !closing,
    settings?.overlayZoom,
    frameScale,
    layout.maxHeight * frameScale,
    changeZoom,
  )

  // Increment showCount only on hidden -> visible transition
  if (wasHiddenRef.current && !isHidden) {
    showCountRef.current++
    showAnimDone.current = false
  }
  wasHiddenRef.current = isHidden

  const panelRef = useRef<HTMLDivElement>(null)

  // The overlay window is only as large as what it draws, so shift the document
  // root back by that offset and give it the game's size. Everything below keeps
  // positioning in game coordinates and the window simply crops. Without an
  // origin the window matches the game, and the page keeps its normal layout.
  useLayoutEffect(() => {
    const root = document.getElementById('root')
    if (!root || gameBounds?.originX === undefined || gameBounds.originY === undefined) return
    root.style.position = 'fixed'
    root.style.left = `${-gameBounds.originX}px`
    root.style.top = `${-gameBounds.originY}px`
    root.style.width = `${gameBounds.gameWidth}px`
    root.style.height = `${gameBounds.gameHeight}px`
  }, [gameBounds])

  // Both drags, panel and resize handles, work in game coordinates while the
  // window under them changes.
  const resizingRef = useRef(false)
  resizingRef.current = resizePreview !== null
  const windowOrigin = useCallback(
    () => ({ x: gameBoundsRef.current?.originX ?? 0, y: gameBoundsRef.current?.originY ?? 0 }),
    [],
  )

  // Ask the main process to size the window to the union of what was just
  // measured. Reported in game coordinates, not window coordinates, so the
  // answer is a fixed point rather than drifting with each resize.
  const reportViewport = useCallback((panels: Rect[], floating: Rect[]): void => {
    const gb = gameBoundsRef.current
    if (gb?.originX === undefined || gb.originY === undefined) return
    if (dragging.current || snapTargetRef.current || resizingRef.current) {
      // The panel can be dragged anywhere and the snap ghosts sit at both
      // mount points: cover the game for the length of the drag, and shrink
      // back on drop. Two resizes instead of one per frame.
      window.api.reportOverlayViewport({ x: 0, y: 0, width: gb.gameWidth, height: gb.gameHeight })
      return
    }
    const { gameWidth, gameHeight, originX, originY } = gb
    window.api.reportOverlayViewport(
      viewportFor({ gameWidth, gameHeight, originX, originY }, panels, floating, VIEWPORT_MARGIN),
    )
  }, [])

  // Report the panel's actual visual bounding rect to the main process for click-through
  // hit testing. Using getBoundingClientRect on the wrapper (which has the CSS transform)
  // gives us the true visual position, accounting for scale, drag offset, and side.
  //
  // Polled on a short interval rather than one-shot useEffect because:
  // - CSS animations (slide-in) change the rect over time
  // - getBoundingClientRect during animation returns the mid-animation position
  // - One-shot after state change would capture the animation start, not end
  useEffect(() => {
    if (isHidden) {
      window.api.reportPanelRect([])
      // Nothing is drawn, so the window has nothing to cover: hand every pixel
      // back to the game until a panel opens again.
      window.api.reportOverlayViewport(null)
      // Dock ghost is a sibling of the panel, so it survives panel hide. Clear it
      // so a stuck snapTarget can't leave a faded dashed box over the game.
      setSnapTarget(null)
      return
    }
    const tick = (): void => {
      if (!wrapperRef.current) return
      const rects: Array<{ left: number; top: number; width: number; height: number }> = []
      const main = wrapperRef.current.getBoundingClientRect()
      rects.push({ left: main.left, top: main.top, width: main.width, height: main.height })
      // Report the sister rect separately (not as a union) so the empty space under a
      // shorter sister stays click-through to PoE.
      const sister = sisterRef.current?.getBoundingClientRect()
      if (sister && sister.width > 0 && sister.height > 0) {
        rects.push({ left: sister.left, top: sister.top, width: sister.width, height: sister.height })
      }
      const panels = [...rects]
      // Context menus portal to document.body to escape the wrapper's transform,
      // which also removes them from the rects above - collect them so an open
      // menu stays clickable even where it juts past the panel edge.
      for (const el of document.querySelectorAll('[data-context-menu]')) {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
          rects.push({ left: r.left, top: r.top, width: r.width, height: r.height })
        }
      }
      window.api.reportPanelRect(rects)
      // Dropdowns and pickers portal to the body too, and can hang well below a
      // short panel: the window has to be big enough to show them.
      reportViewport(panels, portalRects(document.getElementById('root')))
    }
    tick()
    const observer = new ResizeObserver(tick)
    if (wrapperRef.current) observer.observe(wrapperRef.current)
    // Portalled menus are added to the body: measure them as they appear, or the
    // window clips them until the next interval.
    const portals = new MutationObserver(tick)
    portals.observe(document.body, { childList: true })
    const interval = setInterval(tick, 100)
    return () => {
      observer.disconnect()
      portals.disconnect()
      clearInterval(interval)
    }
  }, [isHidden, reportViewport])

  // Suppress slide-in animation when cursorSide changes due to a snap
  useLayoutEffect(() => {
    if (skipAnimRef.current && panelRef.current) {
      panelRef.current.style.animation = 'none'
      skipAnimRef.current = false
    }
  }, [cursorSide, savedOffset])

  const handleTitleBarMouseDown = (e: React.MouseEvent): void => {
    if ((e.target as HTMLElement).closest('button')) return
    dragging.current = {
      // Stored in game coordinates, not client coordinates. The overlay window
      // is resized to cover the game as soon as the drag starts, and clientX/Y
      // are relative to that window: without folding the origin in, the pointer
      // frame shifts by the old origin on the first move and the panel jumps by
      // that much -- 3066 px on a 5120-wide game, straight off the right edge.
      startX: e.clientX + (gameBoundsRef.current?.originX ?? 0),
      startY: e.clientY + (gameBoundsRef.current?.originY ?? 0),
      origOffsetX: dragOffset.x,
      origOffsetY: dragOffset.y,
    }
    document.body.classList.add('dragging')
    const SNAP_RANGE = 60
    const scaleStr = frameScale === 1 ? '' : ` scale(${frameScale})`
    const setTranslate = (el: HTMLElement | null, x: number, y: number): void => {
      if (!el) return
      // Zoom already sizes the main panel. The sister panels still need their scale transform during drag and snap.
      el.style.transform = `translate(${x}px, ${y}px)${el === wrapperRef.current ? '' : scaleStr}`
    }
    const resetToIdentity = (el: HTMLElement | null): void => {
      if (!el) return
      el.style.transition = ''
      setTranslate(el, 0, 0)
    }
    let dragStarted = false
    const onMove = (ev: MouseEvent): void => {
      if (!dragStarted) {
        dragStarted = true
        panelRef.current?.classList.add('panel-unmounted')
      }
      if (!dragging.current || !gameBounds) return
      // Read the origin live: it changes the instant the drag widens the window,
      // and the closed-over gameBounds is the one captured at mousedown.
      const originX = gameBoundsRef.current?.originX ?? 0
      const originY = gameBoundsRef.current?.originY ?? 0
      const nx = Math.min(
        layout.maxOffsetX,
        Math.max(layout.minOffsetX, dragging.current.origOffsetX + ev.clientX + originX - dragging.current.startX),
      )
      const ny = Math.max(
        0,
        Math.min(layout.maxOffsetY, dragging.current.origOffsetY + ev.clientY + originY - dragging.current.startY),
      )
      dragOffsetRef.current = { x: nx, y: ny }
      setTranslate(wrapperRef.current, nx, ny)
      // Follow the drag live so the sister overlay stays glued to the main panel.
      setTranslate(sisterRef.current, nx, ny)
      // Check snap proximity to mount points
      const currentLeft = basePanelLeft + nx
      const currentTop = PANEL_TOP + ny
      const leftDist = Math.hypot(currentLeft - leftMountX, currentTop - PANEL_TOP)
      const rightDist = Math.hypot(currentLeft - rightMountX, currentTop - PANEL_TOP)
      if (leftDist < SNAP_RANGE) setSnapTarget('left')
      else if (rightDist < SNAP_RANGE) setSnapTarget('right')
      else setSnapTarget(null)
    }
    const cancel = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      dragging.current = null
      document.body.classList.remove('dragging')
      panelRef.current?.classList.remove('panel-unmounted')
      setSnapTarget(null)
      resetToIdentity(wrapperRef.current)
      resetToIdentity(sisterRef.current)
      dragOffsetRef.current = { x: 0, y: 0 }
      setDragOffset({ x: 0, y: 0 })
      cancelDragRef.current = null
    }
    cancelDragRef.current = cancel
    const onUp = (): void => {
      dragging.current = null
      document.body.classList.remove('dragging')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      cancelDragRef.current = null
      // Snap to target if in range
      const snap = snapTargetRef.current
      if (snap && wrapperRef.current) {
        const targetMountX = snap === 'left' ? leftMountX : rightMountX
        const targetDx = targetMountX - basePanelLeft
        const el = wrapperRef.current
        // Whichever sister is currently mounted (price-check or tier) rides the
        // same transition so it stays glued to the main panel during snap.
        const sister = sisterRef.current
        el.style.transition = 'transform 0.2s ease-out'
        setTranslate(el, targetDx, 0)
        if (sister) {
          sister.style.transition = 'transform 0.2s ease-out'
          setTranslate(sister, targetDx, 0)
        }
        let settled = false
        const settle = (): void => {
          if (settled) return
          settled = true
          el.removeEventListener('transitionend', onEnd)
          window.clearTimeout(settleTimer)
          // Set final position directly on the DOM - React may skip the
          // transform update if the value matches what it last rendered
          el.style.left = `${targetMountX}px`
          resetToIdentity(el)
          resetToIdentity(sister)
          dragOffsetRef.current = { x: 0, y: 0 }
          setDragOffset({ x: 0, y: 0 })
          panelRef.current?.classList.remove('panel-unmounted')
          if (snap !== cursorSide) {
            setCursorSide(snap)
          }
          // Always clear the dock ghost — transitionend can miss when the view
          // remounts mid-snap (e.g. price-check opening), which left a faded
          // dashed box stuck over the game.
          setSnapTarget(null)
          skipAnimRef.current = true
        }
        const onEnd = (ev: TransitionEvent): void => {
          // Only the wrapper's own transform settles the snap. transitionend
          // bubbles, so any transition-* inside the panel (hover colors flip as
          // the panel slides under a stationary cursor) would otherwise settle
          // us mid-slide and cut the animation short.
          if (ev.target !== el || ev.propertyName !== 'transform') return
          settle()
        }
        el.addEventListener('transitionend', onEnd)
        // Fallback if transitionend never fires (0-distance snap, remount, etc.).
        // Comfortably longer than the 200ms transition: firing this early would
        // clear the transition mid-slide and visibly jump the panel, and being
        // late costs nothing since it only runs when the event was already lost.
        const settleTimer = window.setTimeout(settle, 400)
      } else {
        panelRef.current?.classList.remove('panel-unmounted')
        setDragOffset({ ...dragOffsetRef.current })
        // Clear even when not snapping / wrapper missing — otherwise a prior
        // in-range hover leaves the ghost visible after mouseup.
        setSnapTarget(null)
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const isFullHeightView =
    view === 'dust' ||
    view === 'divcards' ||
    view === 'pricecheck' ||
    view === 'item' ||
    view === 'regex' ||
    view === 'audit' ||
    view === 'livehits' ||
    view.startsWith('plugin:')

  const [navHeight, setNavHeight] = useState(51)
  useLayoutEffect(() => {
    const title = panelRef.current?.firstElementChild
    if (!hasSister || !(title instanceof HTMLElement)) return
    const measure = () => setNavHeight(title.offsetHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(title)
    return () => observer.disconnect()
  }, [hasSister])
  const sisterMaxHeight = Math.max(0, layout.fitHeight - navHeight)
  // Short panels scroll their header controls together with the list.
  const compactBelow = view === 'pricecheck' ? 460 : view === 'regex' ? 645 : 0
  const compactClass = view === 'pricecheck' ? ' compact-price' : ' compact-regex'
  const compact = contentMaxHeight < compactBelow * (settings?.fontScale ?? 1)

  // Compute baseTypes for the tier sister on the filter page. Uses the shared
  // getActiveMatch so the sister's items match whatever tier FilterPanel is showing.
  const liveTierSisterData = ((): {
    baseTypes: string[]
    itemClass: string
    tier: string
    uniqueTier: boolean
  } | null => {
    if (!overlayData) return null
    const { match } = getActiveMatch(overlayData, selectedBpIndex, selectedQualityBpIndex, selectedStrandBpIndex)
    if (!match) return null
    const baseTypes = match.block.conditions.filter((c) => c.type === 'BaseType').flatMap((c) => c.values)
    const uniqueTier = match.block.conditions.some((c) => c.type === 'Rarity' && c.values.some((v) => v === 'Unique'))
    return {
      baseTypes,
      itemClass: overlayData.item.itemClass,
      tier: match.block.tierTag?.tier ?? '',
      uniqueTier,
    }
  })()

  // Freeze the tier sister's data so drill-down clicks don't visually drop the
  // sister. Clicking a row fires lookup-base-type, which builds a synthesised
  // item that can fail conditions on the original tier block (especially in
  // PoE2 -- the synth lacks itemLevel/areaLevel/sockets context), and re-
  // deriving from the live overlay would briefly land in a fallthrough block
  // with empty baseTypes. The drill-down click sets drillDownPendingRef so the
  // next overlay-data arrival keeps the freeze; real arrivals (hotkey, search
  // combobox, etc.) drop the freeze and let the next render re-capture from
  // the new tier's live data.
  const frozenTierSisterDataRef = useRef<typeof liveTierSisterData>(null)
  if (tierSisterOpen && !frozenTierSisterDataRef.current && liveTierSisterData) {
    frozenTierSisterDataRef.current = liveTierSisterData
  }
  if (!tierSisterOpen) {
    frozenTierSisterDataRef.current = null
  }
  const tierSisterData = frozenTierSisterDataRef.current ?? liveTierSisterData

  // Build the click handler for a Wiki/PoEDB button. Returns undefined when
  // there's no item context or no known game version so the parent component
  // hides the button. Wiki and PoEDB both have PoE1 and PoE2 sites.
  const externalLinkHandler = (target: ExternalLinkTarget, item: PoeItem | undefined): (() => void) | undefined => {
    if (!item || !poeVersion) return undefined
    return () => window.api.openExternal(externalLinkUrl(target, item, poeVersion, locale))
  }

  // poe.ninja deep-link handler. Returns undefined when there's no item, no league
  // resolved, the item type isn't priced on ninja (covered by ninjaLinkUrl), or we
  // don't have a ninja price entry for this item -- ninja's PoE2 catalogue is
  // incomplete and items absent from it 404 on the deep link.
  const ninjaLinkHandler = (item: PoeItem | undefined, priceInfo: PriceInfo | undefined): (() => void) | undefined => {
    if (!item || !poeVersion || !settings?.activeProfile?.league || !priceInfo) return undefined
    const leagueSlugMap = getManifest().ninjaLeagues[poeVersion === 1 ? 'poe1' : 'poe2']
    const url = ninjaLinkUrl(item, poeVersion, settings.activeProfile.league, leagueSlugMap, priceInfo)
    if (!url) return undefined
    // PoE1 uniques and Viscera: ninja splits many into variant pages (Foulborn
    // mutations, "4 Flasks", links, Viscera implicits) the derived slug can't
    // name, so ask main for the line's own detailsId and keep the derived URL
    // as the fallback.
    if (poeVersion === 1 && ((item.rarity === 'Unique' && item.identified) || item.itemClass === 'Viscera')) {
      return () => {
        const query = {
          name: item.name,
          baseType: item.baseType,
          modText: [...item.implicits, ...item.explicits],
          linkedSockets: item.linkedSockets,
        }
        window.api
          .ninjaUniqueUrl(query)
          .catch(() => null)
          .then((exact) => window.api.openExternal(exact ?? url))
      }
    }
    return () => window.api.openExternal(url)
  }

  return (
    <PoeVersionProvider version={poeVersion}>
      <CurrencyLabelsProvider value={settings?.currencyLabelsAsText ?? false}>
        {view === 'item' && tierSisterOpen && overlayData && !isHidden && (
          <TierItemsSister
            ref={attachSister}
            baseTypes={tierSisterData?.baseTypes ?? []}
            itemClass={tierSisterData?.itemClass ?? overlayData.item.itemClass}
            currentBaseType={overlayData.item.baseType}
            currentRarity={overlayData.item.rarity}
            league={settings?.activeProfile?.league ?? ''}
            uniqueTier={tierSisterData?.uniqueTier}
            left={sisterLeft}
            top={PANEL_TOP + navHeight * frameScale}
            width={SISTER_WIDTH}
            dragOffset={dragOffset}
            scale={frameScale}
            scaleOrigin={cursorSide === 'left' ? 'top right' : 'top left'}
            maxHeight={sisterMaxHeight}
            onDrillDown={() => {
              drillDownPendingRef.current = true
            }}
          />
        )}
        {view === 'pricecheck' && priceCheckData && !isHidden && (
          <SisterOverlay
            ref={attachSister}
            itemName={priceCheckData.item.name}
            poeVersion={poeVersion ?? 1}
            league={priceCheckData.league}
            chaosPerDivine={priceCheckData.chaosPerDivine}
            left={sisterLeft}
            top={PANEL_TOP + navHeight * frameScale}
            width={SISTER_WIDTH}
            dragOffset={dragOffset}
            scale={frameScale}
            scaleOrigin={cursorSide === 'left' ? 'top right' : 'top left'}
            maxHeight={sisterMaxHeight}
          />
        )}
        <SnapGhosts
          leftMountX={leftMountX}
          rightMountX={rightMountX}
          panelTop={PANEL_TOP}
          panelWidth={layout.mountWidth}
          panelHeight={isHidden ? 0 : (wrapperRef.current?.offsetHeight ?? 0)}
          snapTarget={isHidden ? null : snapTarget}
        />
        <div
          ref={wrapperRef}
          className="absolute readable-ui"
          data-testid="overlay-panel"
          style={{
            top: PANEL_TOP,
            left: basePanelLeft,
            width: layout.visualWidth,
            display: isHidden ? 'none' : 'block',
            transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)`,
          }}
        >
          {/* Size content at its final scale before Chromium animates the panel (#337). */}
          <div style={{ zoom, width: contentWidth }}>
            <div
              ref={panelRef}
              key={isHidden ? 'hidden' : `show-${showCountRef.current}`}
              className="bg-bg flex flex-col overflow-hidden border-t border-b border-border"
              onMouseEnter={() => {
                showAnimDone.current = true
                if (panelRef.current) panelRef.current.style.animation = 'none'
              }}
              style={{
                animation:
                  isHidden || showAnimDone.current || skipAnimRef.current
                    ? 'none'
                    : closing
                      ? isMounted
                        ? cursorSide === 'left'
                          ? 'panel-slide-out-left 0.15s ease-in both'
                          : 'panel-slide-out 0.15s ease-in both'
                        : 'panel-fade-out 0.15s ease-in both'
                      : isMounted
                        ? cursorSide === 'left'
                          ? 'panel-slide-in-left 0.2s ease-out'
                          : 'panel-slide-in 0.2s ease-out'
                        : 'panel-fade-in 0.15s ease-out',
                maxHeight: contentMaxHeight,
                // Room for the resize grips.
                paddingBottom: settings?.overlayResizable ? 6 : 0,
                paddingRight: settings?.overlayResizable && cursorSide === 'left' ? 5 : 0,
                borderRadius: isMounted ? (cursorSide === 'left' ? '0 10px 10px 0' : '10px 0 0 10px') : '10px',
                borderLeft: isMounted && cursorSide === 'left' ? 'none' : '1px solid var(--border)',
                borderRight: isMounted && cursorSide === 'right' ? 'none' : '1px solid var(--border)',
                boxShadow: '0 8px 32px rgba(0,0,0,0.7)',
              }}
            >
              <TitleBar
                panelWidth={layout.width}
                maxHeight={Math.max(44, layout.maxHeight * 0.4)}
                scale={frameScale / zoom}
                zoomPercent={showZoom ? Math.round(zoom * 100) : undefined}
                fontScale={settings?.fontScale}
                view={view}
                overlayData={overlayData}
                poeVersion={poeVersion}
                features={features}
                hasPriceCheckData={!!priceCheckData}
                hiddenTabs={new Set((settings?.hiddenTabs ?? []).filter(isHideableTabKey))}
                hiddenPluginTabIds={new Set(settings?.hiddenPluginTabIds ?? [])}
                pluginTabs={pluginTabs.map((t) => ({ pluginId: t.pluginId, label: t.label, icon: t.icon }))}
                showLiveHits={liveHits.hits.length > 0}
                unseenLiveHits={liveHits.unseen}
                onSetView={setView}
                onClose={close}
                onMouseDown={handleTitleBarMouseDown}
              />

              <UpdateBanner
                platform={settings?.platform}
                updateVersion={updateVersion}
                updateProgress={updateProgress}
                updateReady={updateReady}
                justUpdated={justUpdated}
                needsElevation={needsElevation}
                brickedRelease={brickedRelease}
                view={view}
                overlayData={overlayData}
                priceCheckData={priceCheckData}
                onSaveAndInstall={(state) => {
                  window.api.saveOverlayState(state)
                  window.api.installUpdate()
                }}
                onDownloadUpdate={() => {
                  setUpdateProgress(0)
                  window.api.downloadUpdate()
                }}
              />

              {view === 'item' && settings?.activeProfile?.filterPath && (
                <FilterInfoBanner filterPath={settings.activeProfile.filterPath} filterSync={filterSync} />
              )}

              {/* Content */}
              <div
                ref={contentRef}
                style={view === 'regex' ? { containerType: 'inline-size', containerName: 'regex' } : undefined}
                className={
                  (isFullHeightView ? 'flex flex-col flex-1 overflow-hidden' : 'flex-1 overflow-y-auto p-3') +
                  ' relative' +
                  (compact ? compactClass : '')
                }
              >
                <PluginErrorBanner broken={brokenPlugins} onDismiss={dismissBrokenPlugin} />
                {/* Settings error banner (hotkey collisions etc) */}
                <ErrorBanner message={settingsError} tone={settingsErrorTone} />
                {view === 'setup' && settings && (
                  <SettingsPanel
                    layout={layout}
                    settings={settings}
                    onSettingsChange={(s) => setSettings(s)}
                    mode="overlay"
                    onDone={() => setView('idle')}
                    currentItem={overlayData?.item}
                    onError={showSettingsError}
                    tabRequest={settingsTabRequest}
                  />
                )}
                {view === 'no-filter' && (
                  <Notice
                    icon="⚠"
                    title={m.overlay_no_filter_title()}
                    body={m.overlay_no_filter_body()}
                    action={{
                      label: m.overlay_open_filter_settings(),
                      onClick: () => {
                        setSettingsTabRequest({ tab: 'filter', n: Date.now() })
                        setView('setup')
                      },
                    }}
                  />
                )}
                {view === 'no-item' && (
                  <>
                    <Notice icon={<Search size={32} {...IP} />} title={m.overlay_no_item_title()} />
                    <div className="px-6 pb-6">
                      <ItemSearchCombobox />
                    </div>
                  </>
                )}
                {view === 'item' && overlayData && (
                  <div
                    className={`flex flex-col flex-1 min-h-0 ${filterSync.locked ? 'pointer-events-none opacity-50' : ''}`}
                  >
                    <FilterPanel
                      key={searchId}
                      data={overlayData}
                      selectedBpIndex={selectedBpIndex}
                      onSelectBp={setSelectedBpIndex}
                      selectedQualityBpIndex={selectedQualityBpIndex}
                      onSelectQualityBp={setSelectedQualityBpIndex}
                      selectedStrandBpIndex={selectedStrandBpIndex}
                      onSelectStrandBp={setSelectedStrandBpIndex}
                      onClose={close}
                      onOpenAudit={() => {
                        setAuditBlockIndex(null)
                        setView('audit')
                      }}
                      onOpenTools={features.socketRecolor ? () => setView('tools') : undefined}
                      onOpenDustExplore={features.dustExplorer ? () => setView('dust') : undefined}
                      onOpenDivExplore={features.divCards ? () => setView('divcards') : undefined}
                      onOpenWiki={externalLinkHandler('wiki', overlayData?.item)}
                      onOpenPoeDb={externalLinkHandler('poedb', overlayData?.item)}
                      onOpenNinja={ninjaLinkHandler(overlayData?.item, overlayData?.priceInfo)}
                      tierSisterOpen={tierSisterOpen}
                      onToggleTierSister={() => setTierSisterOpen((v) => !v)}
                      tierSisterSide={cursorSide === 'left' ? 'right' : 'left'}
                      currentZone={currentZone}
                      useCurrentZoneAreaLevel={settings?.useCurrentZoneAreaLevel ?? false}
                      onToggleZoneAreaLevel={handleToggleZoneAreaLevel}
                    />
                  </div>
                )}
                {view === 'tools' && overlayData && features.socketRecolor && (
                  <SocketRecolor
                    key={`${overlayData.item.name}|${overlayData.item.baseType}|${overlayData.item.sockets}|${overlayData.item.itemLevel}|${overlayData.item.quality}`}
                    item={overlayData.item}
                    priceInfo={overlayData.priceInfo}
                    chaosPerDivine={overlayData.chaosPerDivine}
                    divineGraph={overlayData.divineGraph}
                  />
                )}
                {view === 'pricecheck' &&
                  (priceCheckData ? (
                    <PriceCheck
                      key={(priceCheckData as Record<string, unknown>)._key as number}
                      item={priceCheckData.item}
                      priceInfo={priceCheckData.priceInfo}
                      statFilters={priceCheckData.statFilters}
                      hideBondedMods={!settings?.tradeShowBondedMods}
                      modHighlight={settings?.tradeModHighlight}
                      showNudger={settings?.tradeShowNudger}
                      showSearchLabels={settings?.tradeShowSearchLabels}
                      searchOnHover={settings?.tradeSearchOnHover}
                      league={priceCheckData.league}
                      poeVersion={poeVersion ?? 1}
                      chaosPerDivine={priceCheckData.chaosPerDivine}
                      poe2ChaosPerDivine={priceCheckData.poe2ChaosPerDivine}
                      divineGraph={priceCheckData.divineGraph}
                      unidCandidates={priceCheckData.unidCandidates}
                      sessionId={priceCheckData.sessionId}
                      learnedDecisions={priceCheckData.learnedDecisions}
                      onClose={close}
                      onOpenWiki={externalLinkHandler('wiki', priceCheckData?.item)}
                      onOpenPoeDb={externalLinkHandler('poedb', priceCheckData?.item)}
                      onOpenNinja={ninjaLinkHandler(priceCheckData?.item, priceCheckData?.priceInfo)}
                    />
                  ) : (
                    <PriceCheckSkeleton />
                  ))}
                {features.dustExplorer && (
                  <div className="flex-col flex-1 min-h-0" style={{ display: view === 'dust' ? 'flex' : 'none' }}>
                    <DustExplorer onSelectItem={() => setView('item')} onPriceCheckItem={() => setView('pricecheck')} />
                  </div>
                )}
                {features.divCards && (
                  <div className="flex-col flex-1 min-h-0" style={{ display: view === 'divcards' ? 'flex' : 'none' }}>
                    <DivCardExplorer onSelectItem={() => setView('item')} />
                  </div>
                )}
                {features.regexTool && poeVersion !== null && settings && (
                  // Gate on poeVersion being resolved -- RegexTool's children read
                  // localStorage in their useState initializers, and those keys are
                  // namespaced by game version. Mounting before poeVersion arrives
                  // hydrates with the PoE1 default, locking in the wrong namespace.
                  // Also gate on settings so the hotkey bind row has live data.
                  <div className="flex-col flex-1 min-h-0" style={{ display: view === 'regex' ? 'flex' : 'none' }}>
                    <RegexTool
                      // Mounts hidden before the game attaches, so wait for the real height.
                      initialSaveOpen={
                        gameBounds && view === 'regex' ? contentMaxHeight > 720 * (settings.fontScale ?? 1) : undefined
                      }
                      settings={settings}
                      update={updateSetting}
                      tryHotkey={regexTryHotkey}
                    />
                  </div>
                )}
                {view === 'audit' && overlayData && (
                  <AuditView
                    overlayData={overlayData}
                    selectedBpIndex={selectedBpIndex}
                    selectedQualityBpIndex={selectedQualityBpIndex}
                    selectedStrandBpIndex={selectedStrandBpIndex}
                    auditBlockIndex={auditBlockIndex}
                    onSetAuditBlockIndex={setAuditBlockIndex}
                    onSelectItem={() => setView('item')}
                  />
                )}
                {view === 'livehits' && <LiveHitsPanel state={liveHits} notify={liveNotify} />}
                {view.startsWith('plugin:') && (
                  <PluginTabHost
                    pluginTabs={pluginTabs}
                    activeId={view.slice('plugin:'.length)}
                    onPluginError={handlePluginError}
                  />
                )}
                {view === 'extras' && settings && (
                  <ExtraFeaturesPanel
                    settings={settings}
                    onSettingsChange={(s) => setSettings(s)}
                    update={updateSetting}
                    tryHotkey={regexTryHotkey}
                    onOpenSettingsTab={(tab) => {
                      setSettingsTabRequest((prev) => ({ tab, n: (prev?.n ?? 0) + 1 }))
                      setView('setup')
                    }}
                    onHideTab={() => {
                      window.api.setSetting('hiddenTabs', [
                        ...new Set([...(settings.hiddenTabs ?? []), 'extras' as const]),
                      ])
                      setSettings((prev) =>
                        prev
                          ? {
                              ...prev,
                              hiddenTabs: [...new Set([...(prev.hiddenTabs ?? []), 'extras' as const])],
                            }
                          : prev,
                      )
                      // Land them on Settings > View so they can see where the tab
                      // toggles back on, rather than closing the overlay.
                      setSettingsTabRequest((prev) => ({ tab: 'view', n: (prev?.n ?? 0) + 1 }))
                      setView('setup')
                    }}
                  />
                )}
              </div>
            </div>
          </div>
          {!isHidden && !closing && settings?.overlayResizable && (
            <PanelResize
              side={cursorSide}
              layout={layout}
              size={settings.overlaySize ?? {}}
              beforeResize={rememberRow}
              preview={setResizePreview}
              commit={(size) => updateSetting('overlaySize', size)}
              origin={windowOrigin}
            />
          )}
        </div>
        <PluginHost
          ready={poeVersion !== null}
          poeVersion={poeVersion ?? 1}
          league={settings?.activeProfile?.league ?? ''}
          currentItem={overlayData?.item ?? null}
          currentZone={currentZone}
          onSubscribeCurrentItem={onSubscribeCurrentItem}
          onSubscribeCurrentZone={onSubscribeCurrentZone}
          onSubscribeLeagueChange={onSubscribeLeagueChange}
          onOpenExternal={(url) => window.api.openExternal(url)}
          onTabsChange={setPluginTabs}
          onOpenPluginTab={(pluginId) => {
            openView(`plugin:${pluginId}` as View)
            void window.api.pluginShowOverlay()
          }}
          onCopyAndEvaluateItem={(opts) => window.api.pluginTriggerMainHotkey(opts)}
          onPluginError={handlePluginError}
          onPluginUnloaded={(pluginId) => {
            if (view === `plugin:${pluginId}`) setView('idle')
          }}
        />
      </CurrencyLabelsProvider>
    </PoeVersionProvider>
  )
}
