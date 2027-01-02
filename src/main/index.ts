// Select and lock the profile before importing modules that read it at load time.
import { IS_E2E } from './app/instance'
import { app, crashReporter, ipcMain, screen, shell } from 'electron'
import { externalLinkUrl } from '@shared/external-link'
import { regexRemotePadId } from '@shared/regex-remote-generators'
import { LIVE_VOLUME_DEFAULT } from '@shared/trade-link/live-volume'
import { installEarlyDiagnostics, recordMainBreadcrumb, recordMainDiagnostic } from './diagnostics'
import { installProcessHealthLogging } from './process-health'

// Prevent unhandled JS exceptions from crashing the native overlay thread
// electron-overlay-window's tsfn_to_js_proxy calls napi_fatal_error if napi_call_function
// returns non-ok, which happens when there's a pending exception on the JS isolate.
// Note: this only covers exceptions Node routes to uncaughtException. A throw
// inside a uiohook/overlay-window event listener is dispatched from native code
// and does NOT reach here -- those listeners are wrapped with guardNativeListener.
installEarlyDiagnostics()
installProcessHealthLogging(app, recordMainBreadcrumb)

// Platform mechanisms report recoverable failures without importing app code.
setDiagnosticReporter(recordMainDiagnostic)
setBreadcrumbReporter(recordMainBreadcrumb)

// Capture native aborts (the tsfn proxy calling napi_fatal_error, etc.) as local
// minidumps under userData/Crashpad. A C-level abort never reaches the JS
// uncaughtException handler, so this is the only trace it leaves on Windows.
crashReporter.start({ uploadToServer: false })

import Store from 'electron-store'
import { currentEnv, platform, relaunchArgs, setBreadcrumbReporter, setDiagnosticReporter } from '@scalpel/platform'
import {
  hideOverlay,
  isGameActive,
  showOverlay,
  getOverlayWindow,
  installOverlayInputListeners,
  setCloseOnClickOutside,
  setWindowInputFocused,
  setWindowRecordingHotkey,
} from './overlay'
import { createAppWindow, showAppWindow, getAppWindow } from './app-window'
import {
  startHotkeyListener,
  setHotkey,
  setPriceCheckHotkey,
  setPriceCheckHandler,
  setEscapeHandler,
  stopHotkeyListener,
  setChatCommands,
  setAppMacros,
  setAppMacroHandler,
  suspendHotkeys,
  resumeHotkeys,
  suspendHotkeysForFocusAway,
  setOverlayZoomEnabled,
  setStashScrollEnabled,
  setStashScrollModifier,
  setWheelClickButton,
  setWheelClickEnabled,
  setWheelClickHotkey,
  setWheelClickToggleKey,
  pasteRegexToPoESearch,
  sendChatCommand,
} from './hotkeys'
import { refreshLeagues } from './trade/leagues'
import { resolvePresetRegex } from './trade/beast-preset'
import { getBeastPrices, peekBeastPrices } from './trade/beast-prices'
import { fetchJson } from './trade/prices'
import { stopOnlineSync } from './online-sync'
import { applyPendingUpdate } from './update/update-swap'
import { getCurrentFilter, loadFilter, onFilterLoaded } from './filter-state'
import {
  createHotkeyHandler,
  createPriceCheckHandler,
  reEvaluateLastItem,
  runMainHotkeyFlow,
  setOpenSide,
  setEvaluationStore,
} from './evaluation'
import { getStreamRuntime } from './handlers/stream'
import { stopTradeLink } from './handlers/trade-link'
import { initLearning } from './learning'
import { initMainLocale } from './locale'
import { getLocale } from '@shared/paraglide/runtime.js'
import { flushAll as flushPluginStorage } from './plugins/storage'
import { registerCheatSheetProtocol } from './cheat-sheet-protocol'
import { registerScalpelInternalProtocol, registerScalpelInternalSchemePrivileges } from './plugins/protocol'
import { registerScalpelPluginProtocol, registerScalpelPluginSchemePrivileges } from './plugins/plugin-protocol'
import { getRegisteredPluginTabs } from './plugins/tab-registry'
import { getInstalledPlugins } from './plugins/manager'
import {
  registerCheatSheetsOverlay,
  applyCheatSheetHotkeys,
  setCheatSheetsBeforeShow,
  getCheatSheetsOverlay,
  toggleCheatSheets,
} from './cheat-sheets'
import { registerWhiteboardOverlay, toggleWhiteboard } from './whiteboard'
import { togglePluginOverlay } from './plugin-overlay'
import { registerPinnedZoneOverlay, applyPinnedZoneEnabled } from './pinned-zone'
import { registerLiveNotifyOverlay } from './live-notify'
import {
  getOverlayAnchor,
  installWindowingInputListeners,
  setMainOverlayGetter,
  setOnLeaveScalpel,
  subscribeToPoeMoves,
} from './windowing'
import { initAppMacrosRefresh, withPluginHotkeys } from './app-macros'
import { defaultOverlayScale } from './default-overlay-scale'
import { runRadialPluginIconMigration, runRadialScaleMigration } from './radial-scale-migration'
import { runRegexMacroMigration } from './regex-macro-migration'
import {
  applyRegexPreset,
  anchorStoreKey,
  getRegexRemotePad,
  leftDockFracX,
  padKeyForWebContents,
  padsToShow,
  planPadSync,
  registerRegexRemotePads,
  setPadContentHeight,
  setPadSlots,
  setRegexPresetsListener,
  toggleAction,
  visiblePadKeys,
} from './regex-remote'
import { detectPanelStateOnce, getCurrentPanelState } from './panel-detection'
import {
  registerRadialMenuOverlay,
  toggleRadialMenu,
  fireRadialSlice,
  cancelRadialMenu,
  recenterRadialCursor,
  getPendingRadialState,
} from './radial-menu'
import { captureRadialBackdrop } from './radial-backdrop'
import { warpCursorTo } from './cursor-warp'
import { getGameCursorPosition } from './screen-capture/cursor'
import { desktop } from './desktop'
import {
  pluginSliceIcon,
  RADIAL_MACRO_ACTION,
  REGEX_RADIAL_MACRO_ACTION,
  type RadialMenuSettings,
} from '@shared/contracts/radial'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { AppSettings, CheatSheetsSettings, GameVariant, LegacyAppSettings, RegexPreset } from '@shared/types'
import { initProfileStore } from './profiles/store'
import {
  ACTIVE_PROFILE_ID_KEY,
  LAST_PROFILE_ID_POE1_KEY,
  LAST_PROFILE_ID_POE2_KEY,
  PROFILE_VERSION_KEY,
  getProfileBackedSetting,
  hydrateActiveProfileSettings,
  writeActiveProfileSetting,
} from './profiles/profile-settings'
import { registerAllIpc } from './app/register-ipc'
import { createTray, refreshTrayMenu } from './app/tray'
import { startLiveServices } from './app/lifecycle'
import { getOverlayAttachStrategy } from './experimental'
import { relaunchApp } from './relaunch'
import { applyGpuWorkaround } from './gpu-workaround'

// ---- Linux display-server setup --------------------------------------------

const displayServerArgs = relaunchArgs(currentEnv())
if (displayServerArgs) {
  relaunchApp(displayServerArgs)
  app.exit(0)
}

if (process.platform === 'linux') {
  app.disableHardwareAcceleration()
}

// Listening selects the platform backend, so it waits for the relaunch check.
installWindowingInputListeners()
installOverlayInputListeners()

// ---- Elevation detection ---------------------------------------------------

const { isElevated } = platform()

// ---- Persistent settings ---------------------------------------------------

const store = new Store<AppSettings>({
  defaults: {
    hotkey: 'CommandOrControl+D',
    priceCheckHotkey: 'CommandOrControl+A',
    overlayOpacity: 0.95,
    overlayScale: 1,
    overlayResizable: false,
    openSide: 'both',
    closeOnClickOutside: false,
    currencyLabelsAsText: false,
    useCurrentZoneAreaLevel: false,
    reloadOnSave: true,
    updateChannel: 'stable',
    tradeStatus: 'securable',
    tradeCollapseListings: true,
    previewVolume: 0.25,
    priceCheckDefaultPercent: 90,
    adaptiveDefaultsMode: 'eager',
    tradeAffixesPrechecked: 'default',
    tradePoe2CraftingReadyDefault: true,
    tradeShowSearchLabels: true,
    tradeSearchOnHover: true,
    chatCommands: [],
    appMacros: [],
    stashScrollEnabled: false,
    stashScrollModifier: 'Ctrl',
    wheelClickEnabled: false,
    wheelClickToggleKey: 'CapsLock',
    wheelClickHotkey: '',
    wheelClickButton: 'split',
    tradeLinkEnabled: true,
    tradeLinkFirefoxOrigins: [],
    liveNotifyEnabled: true,
    liveNotifySound: true,
    liveNotifyVolume: LIVE_VOLUME_DEFAULT,
    poeVersion: 1,
    regexPresetsPoe1: [],
    regexPresetsPoe2: [],
    leaguesPoe1: [],
    leaguesPoe2: [],
    developerMode: false,
    themeId: 'default',
    customThemePalette: null,
    locale: 'en',
    pluginRegistryUrl: undefined,
    startInTray: true,
    pluginAutoUpdate: false,
    appWindowPosition: undefined,
    radialMenu: { slices: [] },
    [ACTIVE_PROFILE_ID_KEY]: '',
    [LAST_PROFILE_ID_POE1_KEY]: '',
    [LAST_PROFILE_ID_POE2_KEY]: '',
    onboardingCompleted: false,
  },
})

// Chromium only reads its switches before `ready`, so this can't move later.
applyGpuWorkaround(store.get('disableGpuRasterization'))

// Backfill defaults for keys added after initial release
if (store.get('reloadOnSave') === undefined) store.set('reloadOnSave', true)
if (store.get('useCurrentZoneAreaLevel') === undefined) store.set('useCurrentZoneAreaLevel', false)
if (store.get('stashScrollEnabled') === undefined) store.set('stashScrollEnabled', false)
if (store.get('stashScrollModifier') === undefined) store.set('stashScrollModifier', 'Ctrl')
if (store.get('wheelClickEnabled') === undefined) store.set('wheelClickEnabled', false)
if (store.get('wheelClickToggleKey') === undefined) store.set('wheelClickToggleKey', 'CapsLock')
if (store.get('tradeLinkEnabled') === undefined) store.set('tradeLinkEnabled', true)
if (store.get('liveNotifyEnabled') === undefined) store.set('liveNotifyEnabled', true)
if (store.get('liveNotifySound') === undefined) store.set('liveNotifySound', true)
if (store.get('liveNotifyVolume') === undefined) store.set('liveNotifyVolume', LIVE_VOLUME_DEFAULT)
if (store.get('openSide') === undefined) store.set('openSide', 'both')
// Before April 2026 the "Both" option was stored as 'any'. 'any' is now its own
// option (#691: include offline sellers), so map the legacy value once, behind a
// flag, rather than on every launch -- that would silently undo a user picking Any.
if (!store.get('tradeStatusLegacyAnyMigrated' as keyof AppSettings)) {
  if ((store.get('tradeStatus') as string) === 'any') store.set('tradeStatus', 'available')
  store.set('tradeStatusLegacyAnyMigrated' as keyof AppSettings, true)
}
// #673: the default moved from 'available' (Both) to 'securable' (Instant buyout).
// electron-store persists defaults on first run, so every existing config holds
// 'available' whether or not the user picked it; flip it once, behind a flag, so a
// user who switches back to Both afterwards keeps that choice.
if (!store.get('tradeStatusInstantDefaultApplied' as keyof AppSettings)) {
  if (store.get('tradeStatus') === 'available') store.set('tradeStatus', 'securable')
  store.set('tradeStatusInstantDefaultApplied' as keyof AppSettings, true)
}
if (store.get('themeId') === undefined) store.set('themeId', 'default')
if (store.get('customThemePalette') === undefined) store.set('customThemePalette', null)
if (store.get('adaptiveDefaultsMode') === undefined) store.set('adaptiveDefaultsMode', 'eager')
if (store.get('startInTray') === undefined) store.set('startInTray', true)
if (store.get('pluginAutoUpdate') === undefined) store.set('pluginAutoUpdate', false)
if (store.get('locale') === undefined) store.set('locale', 'en')
if (store.get('radialMenu') === undefined) store.set('radialMenu', { slices: [] })

// tradeDefaultToBase (boolean) became tradeAffixesPrechecked (three-way). Gate on the OLD
// key's presence, not on the new one being undefined: the new key is in `defaults`, so
// store.get() always resolves it and an undefined-check would never fire. The old key is
// present in every pre-migration config and absent on a fresh install, and the delete
// makes this a one-shot.
{
  const legacyStore = store as Store<AppSettings & { tradeDefaultToBase?: boolean }>
  const legacyBase = legacyStore.get('tradeDefaultToBase')
  if (legacyBase !== undefined) {
    if (legacyBase === true) store.set('tradeAffixesPrechecked', 'base')
    legacyStore.delete('tradeDefaultToBase')
  }
}

initMainLocale(store, () => refreshTrayMenu())

const profileStore = initProfileStore(app.getPath('userData'), (variant) =>
  store.get(variant === 2 ? 'leaguesPoe2' : 'leaguesPoe1'),
)

if (store.get(ACTIVE_PROFILE_ID_KEY) === undefined) store.set(ACTIVE_PROFILE_ID_KEY, '')
if (store.get(LAST_PROFILE_ID_POE1_KEY) === undefined) store.set(LAST_PROFILE_ID_POE1_KEY, '')
if (store.get(LAST_PROFILE_ID_POE2_KEY) === undefined) store.set(LAST_PROFILE_ID_POE2_KEY, '')
if (store.get('onboardingCompleted') === undefined) store.set('onboardingCompleted', false)

if (!IS_E2E)
  app.whenReady().then(() => {
    if (store.get('overlayScale') === 1 && !store.get('overlayScaleSet' as keyof AppSettings)) {
      store.set('overlayScale', defaultOverlayScale(screen.getPrimaryDisplay().size.height))
      store.set('overlayScaleSet' as keyof AppSettings, true)
    }
  })

{
  const legacyStore = store as Store<AppSettings & { regexPresets?: RegexPreset[] }>
  const legacy = legacyStore.get('regexPresets')
  const poe1Empty = (store.get('regexPresetsPoe1') ?? []).length === 0
  if (legacy && legacy.length > 0 && poe1Empty) store.set('regexPresetsPoe1', legacy)
}

if (!store.get(ACTIVE_PROFILE_ID_KEY)) {
  const profiles = profileStore.migrateFromLegacy(store)
  const version = store.get(PROFILE_VERSION_KEY)
  const active = profiles.find((profile) => profile.gameVariant === version) ?? profiles[0] ?? null
  store.set(ACTIVE_PROFILE_ID_KEY, active?.id ?? '')
  store.set(LAST_PROFILE_ID_POE1_KEY, profiles.find((profile) => profile.gameVariant === 1)?.id ?? '')
  store.set(LAST_PROFILE_ID_POE2_KEY, profiles.find((profile) => profile.gameVariant === 2)?.id ?? '')
  const legacyStore = store as unknown as Store<AppSettings & LegacyAppSettings>
  const hadFilter = Boolean(
    legacyStore.get('filterPathPoe1') || legacyStore.get('filterPathPoe2') || legacyStore.get('filterPath'),
  )
  store.set('onboardingCompleted', hadFilter)
}

{
  const profiles = profileStore.listProfiles()
  const activeProfile = profileStore.getProfile(store.get(ACTIVE_PROFILE_ID_KEY))
  if (!store.get(LAST_PROFILE_ID_POE1_KEY)) {
    const fallback = activeProfile?.gameVariant === 1 ? activeProfile : profiles.find((p) => p.gameVariant === 1)
    store.set(LAST_PROFILE_ID_POE1_KEY, fallback?.id ?? '')
  }
  if (!store.get(LAST_PROFILE_ID_POE2_KEY)) {
    const fallback = activeProfile?.gameVariant === 2 ? activeProfile : profiles.find((p) => p.gameVariant === 2)
    store.set(LAST_PROFILE_ID_POE2_KEY, fallback?.id ?? '')
  }
}

hydrateActiveProfileSettings(store)

if (!IS_E2E)
  app.whenReady().then(() => {
    refreshLeagues(store, undefined, { force: true }).catch((err) =>
      console.error('[leagues] launch refresh failed:', err),
    )
  })

runRegexMacroMigration(store)
// Before any renderer reads settings: the ring's base geometry absorbed a legacy
// 0.7 scale, so a stored scale has to be un-multiplied or the menu halves.
runRadialScaleMigration(store)
// Same window, same reason: the ring's plugin-art precedence flipped, so stored
// plugin slices have to be re-pointed before anything renders them.
runRadialPluginIconMigration(store)
setEvaluationStore(store)
initLearning(store, store.get('poeVersion'))
initAppMacrosRefresh(() => store.get('appMacros') ?? [])

// ---- Register IPC handlers -------------------------------------------------

registerAllIpc({ store, isElevated, getAppWindow, showAppWindow, hideOverlay })

// ---- Protocol scheme privileges (must run before app ready) ----------------

registerScalpelInternalSchemePrivileges()
registerScalpelPluginSchemePrivileges()

// ---- App lifecycle ---------------------------------------------------------

app.on('second-instance', showAppWindow)

const installDir = IS_E2E ? process.cwd() : applyPendingUpdate()

app.whenReady().then(() => {
  recordMainBreadcrumb('session-start')
  if (!IS_E2E)
    getOverlayAttachStrategy(store).createInitialOverlay((store.get(PROFILE_VERSION_KEY) as GameVariant) ?? 1)
  setMainOverlayGetter(getOverlayWindow)
  if (!IS_E2E) setOnLeaveScalpel(() => suspendHotkeysForFocusAway())
  createAppWindow(store)
  if (!IS_E2E) createTray({ store, showAppWindow })

  registerScalpelInternalProtocol()
  registerScalpelPluginProtocol()
  registerCheatSheetProtocol()

  onFilterLoaded(() => {
    getOverlayWindow()?.webContents.send('filter-changed')
    if (getCurrentFilter()) reEvaluateLastItem()
  })

  const filterPath = getProfileBackedSetting(store, 'filterPath')
  if (!IS_E2E && filterPath) loadFilter(filterPath, 'App Launch')

  const onHotkeyFired = createHotkeyHandler(store, isElevated)
  const onPriceCheckFired = createPriceCheckHandler(store, isElevated)
  const hotkey = store.get('hotkey')
  if (!IS_E2E) {
    startHotkeyListener(onHotkeyFired)
    setHotkey(hotkey)
    setPriceCheckHandler(onPriceCheckFired)
    setPriceCheckHotkey(store.get('priceCheckHotkey'))
    setEscapeHandler(() => hideOverlay())
    setChatCommands(store.get('chatCommands') ?? [])
  }
  let currentRegex = ''
  ipcMain.on('report-regex', (_event, regex: string) => {
    currentRegex = regex
  })
  const APP_MACRO_VIEWS: Record<string, string> = {
    openSettings: 'setup',
    openDust: 'dust',
    openDivCards: 'divcards',
    openRegex: 'regex',
    openLiveHits: 'livehits',
  }

  // Beasts presets re-derive against cached poe.ninja prices so a hotkey bound
  // weeks ago still pastes today's valuable beasts. A cold cache pastes the
  // stored regex immediately and warms in the background, so a keypress never
  // waits on the network.
  const beastPresetDeps = {
    peek: peekBeastPrices,
    warm: (league: string): void => {
      void getBeastPrices(league, fetchJson)
    },
  }
  const presetRegex = (preset: RegexPreset): string | undefined =>
    resolvePresetRegex(preset, getProfileBackedSetting(store, 'league'), beastPresetDeps)

  const REGEX_REMOTE_FLUSH_EPS = 0.01
  /** Active game version and presets shared by the remote, radial and direct bindings. */
  const activeRegexRemote = (): { version: 1 | 2; presets: RegexPreset[] } => {
    const version = store.get(PROFILE_VERSION_KEY) === 2 ? 2 : 1
    return { version, presets: store.get(version === 2 ? 'regexPresetsPoe2' : 'regexPresetsPoe1') ?? [] }
  }
  function regexRemoteFlushLeft(anchor: { fracX: number } | null): boolean {
    if (!anchor || !getCurrentPanelState().leftPanelOpen) return false
    return Math.abs(anchor.fracX - leftDockFracX(platform().windowTracker.targetBounds)) < REGEX_REMOTE_FLUSH_EPS
  }
  let regexRemoteToggleBusy = false
  // Held-key repeat would otherwise open one browser tab per repeat.
  let externalLinkBusy = false

  const padFlushLeft = (key: string | null): boolean =>
    key ? regexRemoteFlushLeft(getOverlayAnchor(regexRemotePadId(key))) : false

  ipcMain.handle('regex-remote:mount-state', (event) => padFlushLeft(padKeyForWebContents(event.sender)))

  ipcMain.on('regex-remote:apply', (_event, presetId: string) => {
    applyRegexPreset(presetId, {
      getPresets: () => activeRegexRemote().presets,
      focusGame: () => {
        try {
          platform().windowTracker.focusTarget()
        } catch {}
      },
      paste: (regex) => {
        void pasteRegexToPoESearch(regex)
      },
      defer: (fn) => setTimeout(fn, 50),
      resolveRegex: presetRegex,
    })
  })
  ipcMain.on('regex-remote:close', (event) => {
    const key = padKeyForWebContents(event.sender)
    if (key) getRegexRemotePad(key)?.hide()
  })
  ipcMain.on('regex-remote:content-height', (event, px: number) => {
    const key = padKeyForWebContents(event.sender)
    if (key && Number.isFinite(px) && px > 0) setPadContentHeight(key, px)
  })
  /** Re-place a visible pad programmatically (no onAnchorChanged), then refresh
   *  its renderer's flush-left state. */
  const reflowPad = (key: string): void => {
    const pad = getRegexRemotePad(key)
    pad?.reapplyAnchor()
    pad?.send('regex-remote:mount-changed', padFlushLeft(key))
  }
  /** Make the visible pads match `wanted`: hide dropped ones, reflow kept ones
   *  to their new slots, show missing ones. */
  const syncRegexRemotePads = (wanted: string[]): void => {
    const visible = visiblePadKeys()
    setPadSlots(wanted)
    for (const key of visible) {
      if (wanted.includes(key)) reflowPad(key)
      else getRegexRemotePad(key)?.hide()
    }
    for (const key of wanted) {
      if (visible.includes(key)) continue
      getRegexRemotePad(key)?.show()
      getRegexRemotePad(key)?.send('regex-remote:mount-changed', padFlushLeft(key))
    }
  }
  /** The wanted list as of the last toggle / presets-listener run; the listener
   *  diffs against it so it only shows/hides categories whose membership changed. */
  let regexRemotePrevWanted: string[] = []
  ipcMain.on('regex-remote:reset-positions', () => {
    store.set('regexRemoteAnchors', {})
    for (const key of visiblePadKeys()) reflowPad(key)
  })
  ipcMain.on('regex-remote:hand-focus', () => {
    try {
      platform().windowTracker.focusTarget()
    } catch {}
  })

  const dispatchAppMacro = (action: string, tag?: string, presetId?: string): void => {
    if (action === RADIAL_MACRO_ACTION) {
      toggleRadialMenu()
      return
    }
    if (action === REGEX_RADIAL_MACRO_ACTION) {
      toggleRadialMenu({
        presets: activeRegexRemote().presets,
        mode: store.get('radialMenu')?.regexMode ?? 'all',
      })
      return
    }
    if (action === 'streamUpdateSlot') {
      // One copy of the hovered item, read privately (no overlay, no evaluation).
      void getStreamRuntime()?.patchFromHoveredItem(() =>
        runMainHotkeyFlow(store, isElevated, { showOverlay: false, dispatch: false }),
      )
      return
    }
    if (action === 'pasteRegex') {
      if (currentRegex) void pasteRegexToPoESearch(currentRegex)
      return
    }
    if (action === 'useSavedRegex') {
      if (!tag && !presetId) return
      const { presets } = activeRegexRemote()
      const preset = presetId
        ? presets.find((p) => p.id === presetId)
        : presets.find((p) => p.tags?.some((t) => t.text === tag && (!t.source || t.source === 'custom')))
      const regex = preset ? presetRegex(preset) : undefined
      if (regex) void pasteRegexToPoESearch(regex)
      return
    }
    if (action === 'closeOverlay') {
      hideOverlay()
      return
    }
    if (action === 'toggleWhiteboard') {
      const main = getOverlayWindow()
      if (main && !main.isDestroyed() && main.isVisible()) hideOverlay()
      getCheatSheetsOverlay()?.hide()
      toggleWhiteboard()
      return
    }
    if (action === 'toggleRegexRemote') {
      const { version, presets } = activeRegexRemote()
      const wanted = padsToShow(presets, version)
      if (toggleAction(visiblePadKeys(), wanted) === 'hide-all') {
        for (const key of visiblePadKeys()) getRegexRemotePad(key)?.hide()
        return
      }
      if (regexRemoteToggleBusy) return
      regexRemoteToggleBusy = true
      const main = getOverlayWindow()
      if (main && !main.isDestroyed() && main.isVisible()) hideOverlay()
      getCheatSheetsOverlay()?.hide()
      void detectPanelStateOnce().finally(() => {
        regexRemoteToggleBusy = false
        regexRemotePrevWanted = wanted
        syncRegexRemotePads(wanted)
      })
      return
    }
    if (action.startsWith('plugin-overlay:')) {
      togglePluginOverlay(action.slice('plugin-overlay:'.length))
      return
    }
    if (action.startsWith('plugin:')) {
      const overlayWin = getOverlayWindow()
      if (!overlayWin || overlayWin.isDestroyed()) return
      overlayWin.webContents.send('plugin-macro', action)
      return
    }
    if (action === 'openWiki' || action === 'openPoeDb') {
      // Private read of the hovered item, then straight to the browser: the
      // overlay never opens and the item view isn't hijacked (#684).
      if (externalLinkBusy) return
      externalLinkBusy = true
      const target = action === 'openWiki' ? 'wiki' : 'poedb'
      void runMainHotkeyFlow(store, isElevated, { showOverlay: false, dispatch: false })
        .then((item) => {
          if (!item?.name) return
          const version = store.get(PROFILE_VERSION_KEY) === 2 ? 2 : 1
          return shell.openExternal(externalLinkUrl(target, item, version, getLocale()))
        })
        .catch((e) => recordMainDiagnostic('open-external-link', e))
        .finally(() => {
          externalLinkBusy = false
        })
      return
    }
    const overlayWin = getOverlayWindow()
    if (!overlayWin || overlayWin.isDestroyed()) return
    if (action === 'openAudit') {
      void onHotkeyFired('audit')
    } else {
      const view = APP_MACRO_VIEWS[action] ?? 'setup'
      overlayWin.webContents.send('open-view', view)
      showOverlay()
    }
  }
  setAppMacroHandler(dispatchAppMacro)
  setAppMacros(withPluginHotkeys((store.get('appMacros') as AppSettings['appMacros']) ?? []))

  const patchCheatSheets = (patch: Partial<CheatSheetsSettings>): void => {
    const cs = getProfileBackedSetting(store, 'cheatSheets') ?? { globalHotkey: '', categories: [], pinned: false }
    const next: CheatSheetsSettings = { ...cs, ...patch }
    writeActiveProfileSetting(store, 'cheatSheets', next)
  }
  registerCheatSheetsOverlay({
    storedAnchor: () => getProfileBackedSetting(store, 'cheatSheets')?.windowAnchor,
    onAnchorChanged: (anchor) => patchCheatSheets({ windowAnchor: anchor }),
  })
  setCheatSheetsBeforeShow(() => hideOverlay())
  applyCheatSheetHotkeys(getProfileBackedSetting(store, 'cheatSheets'))
  registerWhiteboardOverlay()
  registerRegexRemotePads({
    getVersion: () => activeRegexRemote().version,
    getStoredAnchor: (storeKey) => store.get('regexRemoteAnchors')?.[storeKey],
    onAnchorChanged: (key, anchor, atDefault) => {
      // Snapped back onto its slot: drop the stored anchor so the pad keeps
      // following slot changes and the stash/vendor dock instead of pinning.
      const storeKey = anchorStoreKey(activeRegexRemote().version, key)
      const anchors = { ...store.get('regexRemoteAnchors') }
      if (atDefault) delete anchors[storeKey]
      else anchors[storeKey] = anchor
      store.set('regexRemoteAnchors', anchors)
      getRegexRemotePad(key)?.send('regex-remote:mount-changed', regexRemoteFlushLeft(anchor))
      try {
        platform().windowTracker.focusTarget()
      } catch {}
    },
    onRepositioned: (key) => getRegexRemotePad(key)?.send('regex-remote:mount-changed', padFlushLeft(key)),
    getTargetBounds: () => platform().windowTracker.targetBounds,
    getPanelState: () => getCurrentPanelState(),
  })
  setRegexPresetsListener(() => {
    const { version, presets } = activeRegexRemote()
    const wanted = padsToShow(presets, version)
    const prev = regexRemotePrevWanted
    regexRemotePrevWanted = wanted
    setPadSlots(wanted)
    const visible = visiblePadKeys()
    if (visible.length === 0) return
    const plan = planPadSync(prev, wanted, visible)
    for (const key of plan.hide) getRegexRemotePad(key)?.hide()
    for (const key of plan.reflow) reflowPad(key)
    for (const key of plan.show) {
      getRegexRemotePad(key)?.show()
      getRegexRemotePad(key)?.send('regex-remote:mount-changed', padFlushLeft(key))
    }
  })
  registerRadialMenuOverlay({
    getSlices: () => (store.get('radialMenu') as RadialMenuSettings | undefined)?.slices ?? [],
    getScale: () => (store.get('radialMenu') as RadialMenuSettings | undefined)?.scale,
    isDev: () => store.get('developerMode') === true,
    getGameCursor: getGameCursorPosition,
    getScreenCursor: () => desktop.getCursorScreenPoint(),
    isGameActive,
    // Tab icon, else the manifest's - see pluginSliceIcon. Resolved at open
    // rather than stored, so an install or an in-place update is picked up
    // without anything having to invalidate a cache.
    getPluginIcon: (pluginId) =>
      pluginSliceIcon(
        getRegisteredPluginTabs().get(pluginId)?.icon,
        getInstalledPlugins().find((p) => p.manifest.id === pluginId)?.manifest.iconUrl,
      ),
    captureBackdrop: captureRadialBackdrop,
    warpTo: warpCursorTo,
    focusGame: () => desktop.focusGame(),
    defer: (fn) => setTimeout(fn, 50),
    fire: {
      filter: () => void onHotkeyFired(),
      pricecheck: () => void onPriceCheckFired(),
      appmacro: (action, presetId) => dispatchAppMacro(action, undefined, presetId),
      // Same fire-and-forget contract as the chat hotkey path: a paste that
      // never got focus (or the clipboard) rejects, and that is a diagnostic.
      chat: (command, autoSubmit) => {
        sendChatCommand(command, autoSubmit).catch((e) => recordMainDiagnostic('chat-command', e))
      },
      cheatsheet: (categoryId) => toggleCheatSheets(categoryId),
    },
  })
  ipcMain.on(IPC_CHANNELS.RADIAL.FIRE, (_event, sliceId: string) => fireRadialSlice(String(sliceId)))
  ipcMain.on(IPC_CHANNELS.RADIAL.CANCEL, () => cancelRadialMenu())
  ipcMain.on(IPC_CHANNELS.RADIAL.RECENTER, (_event, nonce: number, offset: { x: number; y: number }) =>
    recenterRadialCursor(nonce, offset),
  )
  ipcMain.handle(IPC_CHANNELS.RADIAL.PENDING, () => getPendingRadialState())
  registerPinnedZoneOverlay({
    storedAnchor: () => getProfileBackedSetting(store, 'cheatSheets')?.pinnedAnchor,
    onAnchorChanged: (anchor) => patchCheatSheets({ pinnedAnchor: anchor }),
  })
  applyPinnedZoneEnabled(getProfileBackedSetting(store, 'cheatSheets')?.pinned === true)
  registerLiveNotifyOverlay({
    storedAnchor: () => store.get('liveNotifyAnchor'),
    onAnchorChanged: (anchor) => (anchor ? store.set('liveNotifyAnchor', anchor) : store.delete('liveNotifyAnchor')),
  })
  subscribeToPoeMoves()
  setStashScrollEnabled(store.get('stashScrollEnabled') ?? false)
  setOverlayZoomEnabled(store.get('overlayResizable') ?? false)
  setStashScrollModifier(store.get('stashScrollModifier') ?? 'Ctrl')
  setWheelClickToggleKey(store.get('wheelClickToggleKey'))
  setWheelClickButton(store.get('wheelClickButton'))
  setWheelClickHotkey(store.get('wheelClickHotkey') ?? '')
  if (!IS_E2E) setWheelClickEnabled(store.get('wheelClickEnabled') ?? false)
  setOpenSide(store.get('openSide') ?? 'both')

  ipcMain.on('suspend-hotkeys', (e) => {
    setWindowRecordingHotkey(e.sender.id, true)
    suspendHotkeys()
  })
  ipcMain.on('resume-hotkeys', (e) => {
    setWindowRecordingHotkey(e.sender.id, false)
    resumeHotkeys()
  })

  // Plugin dev quality-of-life: a fully-reload requires an app relaunch
  // (plugin code is loaded once at start). Surface a button in the Developer
  // settings section so plugin authors don't have to close + reopen by hand.
  // Dev builds skip the relaunch step since electron-vite dev won't come back
  // after app.quit() — same caveat as game-switch.ts.
  ipcMain.on('app-restart', () => {
    if (!app.isPackaged) {
      console.warn('[app-restart] dev build — close and `npm run dev` to re-attach')
      return
    }
    relaunchApp()
    app.quit()
  })

  ipcMain.on('overlay-input-focused', (e, focused: boolean) => {
    setWindowInputFocused(e.sender.id, focused)
    if (focused) suspendHotkeys()
    else resumeHotkeys()
  })

  setCloseOnClickOutside(store.get('closeOnClickOutside'))

  if (!IS_E2E) startLiveServices({ store, installDir })

  if (IS_E2E || !store.get('onboardingCompleted') || !store.get('startInTray')) {
    showAppWindow()
  }
})

app.on('before-quit', () => {
  recordMainBreadcrumb('before-quit')
  try {
    app.releaseSingleInstanceLock()
  } catch (err) {
    recordMainDiagnostic('release-lock', err)
  }
  try {
    flushPluginStorage()
  } catch {
    // best-effort
  }
})

app.on('will-quit', () => {
  recordMainBreadcrumb('will-quit')
  stopHotkeyListener()
  stopOnlineSync()
  void stopTradeLink()
  recordMainBreadcrumb('will-quit complete')
  // Let Electron finish shutting down its child processes before the AppImage
  // runtime unmounts their executables. app.exit() interrupts that teardown.
})

// macOS reopens the running app instead of starting a second instance.
app.on('activate', () => showAppWindow())

app.on('window-all-closed', () => {
  /* intentional - overlay is hidden, not destroyed */
})
