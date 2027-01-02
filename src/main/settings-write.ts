import type { WebContents } from 'electron'
import type Store from 'electron-store'
import { getOverlayWindow, setCloseOnClickOutside } from './overlay'
import { withPluginHotkeys } from './app-macros'
import { getAppWindow } from './app-window'
import { notifyRegexPresetsWritten } from './regex-remote'
import { broadcastToWindows } from './window-broadcast'
import { applyCheatSheetHotkeys, getCheatSheetsOverlay } from './cheat-sheets'
import { reEvaluateLastItem, setOpenSide } from './evaluation'
import { clearFilterState, loadFilter } from './filter-state'
import { setPoeVersion } from './game-state'
import {
  setAppMacros,
  setChatCommands,
  setHotkey,
  setPriceCheckHotkey,
  refreshScopedHotkeys,
  setOverlayZoomEnabled,
  setStashScrollEnabled,
  setStashScrollModifier,
  setWheelClickButton,
  setWheelClickEnabled,
  setWheelClickHotkey,
  setWheelClickToggleKey,
} from './hotkeys'
import { applyPinnedZoneEnabled, getPinnedZoneOverlay } from './pinned-zone'
import { getRadialMenuOverlay } from './radial-menu'
import { dropLiveNotifyCards, getLiveNotifyOverlay, prepareLiveNotify } from './live-notify'
import { updateOnlineSyncDir } from './online-sync'
import { refreshPrices } from './trade/prices'
import { setUpdateChannel } from './update/updater'
import { setTradeLinkEnabled, syncFirefoxOrigins } from './handlers/trade-link'
import { readInstalledIds } from './plugins/installed-list'
import {
  appMacroEffectiveScope,
  chatCommandEffectiveScope,
  pluginIdFromAction,
  scopeAppliesTo,
  type MacroScope,
} from '@shared/macro-scope'
import { clampLiveVolume } from '@shared/trade-link/live-volume'
import type { AppSettings, CheatSheetsSettings, GameVariant, PoeProfile, RuntimeSettings } from '@shared/types'
import {
  ACTIVE_PROFILE_ID_KEY,
  PROFILE_VERSION_KEY,
  getEffectiveSettings,
  hydrateActiveProfileSettings,
  switchActiveProfileByGameVariant,
  switchActiveProfileById,
  writeLastUsedProfileSettingByGameVariant,
  type ProfileChangedSetting,
  type ProfileSettingKey,
  type ProfileSettingValue,
  type SettingChangeKey,
} from './profiles/profile-settings'

export function broadcastSettingUpdate(sender: WebContents | null, key: SettingChangeKey, value: unknown): void {
  const csWin = getCheatSheetsOverlay()?.getWindow() ?? null
  const pinnedWin = getPinnedZoneOverlay()?.getWindow() ?? null
  // The radial window is persistent once created (it hides by dropping opacity,
  // never by closing), so without this it keeps whatever palette it booted with
  // for the rest of the session. Null until the first open, which needs no
  // event: bootstrapTheme reads current settings when the window is created.
  const radialWin = getRadialMenuOverlay()?.getWindow() ?? null
  // Hides by opacity too, so it needs the updates for the same reason.
  const liveWin = getLiveNotifyOverlay()?.getWindow() ?? null
  for (const win of [getOverlayWindow(), getAppWindow(), csWin, pinnedWin, radialWin, liveWin]) {
    if (win && win.webContents !== sender) {
      win.webContents.send('setting-updated', key, value)
    }
  }
  void import('./whiteboard')
    .then(({ getWhiteboardOverlay }) => {
      const wbWin = getWhiteboardOverlay()?.getWindow() ?? null
      if (wbWin && wbWin.webContents !== sender) {
        wbWin.webContents.send('setting-updated', key, value)
      }
    })
    .catch(() => {})
}

function sideEffect(setting: ProfileChangedSetting, prevAppSettings?: AppSettings): void {
  const { key, value } = setting

  if (key === 'activeProfile') {
    if (setting.reason === 'activation') {
      const profile = value as PoeProfile | null
      if (profile) {
        if (profile.league) refreshPrices(profile.league)
        updateOnlineSyncDir(profile.filterDir)
        if (profile.cheatSheets) applyCheatSheetHotkeys(profile.cheatSheets)
        if (profile.filterPath) loadFilter(profile.filterPath, 'Profile Activation')
        else clearFilterState()
        applyPinnedZoneEnabled(profile.cheatSheets?.pinned === true)
      } else {
        clearFilterState()
        updateOnlineSyncDir('')
        applyPinnedZoneEnabled(false)
      }
      return
    }
    return
  }

  if (key === PROFILE_VERSION_KEY) {
    setPoeVersion(value as GameVariant)
    refreshScopedHotkeys('settings-game-change')
  } else if (key === 'hotkey') {
    setHotkey(value as string)
  } else if (key === 'priceCheckHotkey') {
    setPriceCheckHotkey(value as string)
  } else if (key === 'closeOnClickOutside') {
    setCloseOnClickOutside(value as boolean)
  } else if (key === 'chatCommands') {
    setChatCommands(value as AppSettings['chatCommands'])
  } else if (key === 'appMacros') {
    setAppMacros(withPluginHotkeys(value as AppSettings['appMacros']))
  } else if (key === 'stashScrollEnabled') {
    setStashScrollEnabled(value as boolean)
  } else if (key === 'overlayResizable') {
    setOverlayZoomEnabled(value as boolean)
  } else if (key === 'stashScrollModifier') {
    setStashScrollModifier(value as NonNullable<AppSettings['stashScrollModifier']>)
  } else if (key === 'wheelClickEnabled') {
    setWheelClickEnabled(value === true)
  } else if (key === 'wheelClickToggleKey') {
    setWheelClickToggleKey(value)
  } else if (key === 'wheelClickHotkey') {
    setWheelClickHotkey(value as string)
  } else if (key === 'wheelClickButton') {
    setWheelClickButton(value)
  } else if (key === 'openSide') {
    setOpenSide(value as AppSettings['openSide'])
  } else if (key === 'tradeLinkEnabled') {
    setTradeLinkEnabled(value)
  } else if (key === 'tradeLinkFirefoxOrigins') {
    syncFirefoxOrigins(prevAppSettings?.tradeLinkFirefoxOrigins, value)
  } else if (key === 'liveNotifyEnabled') {
    if (value === false) dropLiveNotifyCards()
    else prepareLiveNotify()
  } else if (key === 'updateChannel') {
    setUpdateChannel(value as string)
  } else if (key === 'useCurrentZoneAreaLevel') {
    if (prevAppSettings && value !== prevAppSettings.useCurrentZoneAreaLevel) {
      reEvaluateLastItem()
    }
  }
}

export function applyProfileHydrationSideEffects(changes: ProfileChangedSetting[], previous: AppSettings): void {
  for (const change of changes) {
    sideEffect(change, previous)
  }
}

export function broadcastSettingUpdates(
  sender: WebContents | null,
  changes: ProfileChangedSetting[],
  previous?: RuntimeSettings,
  current?: RuntimeSettings,
): void {
  for (const change of changes) {
    broadcastSettingUpdate(sender, change.key, change.value)
  }

  if (changes.some((change) => change.key === 'activeProfile')) {
    const previousLeague = previous?.activeProfile?.league ?? ''
    const changedProfile = changes.find((change) => change.key === 'activeProfile')?.value as
      | PoeProfile
      | null
      | undefined
    const currentLeague = current?.activeProfile?.league ?? changedProfile?.league ?? ''
    if (!previous || previousLeague !== currentLeague) broadcastLeagueUpdate(sender, currentLeague)
    // The active profile owns the regex presets; pad renderers keep their chips
    // across hide, so tell them (and the pad listener) the list changed.
    broadcastToWindows('regex-presets-changed')
    notifyRegexPresetsWritten()
  }
}

export function broadcastLeagueUpdate(sender: WebContents | null, league: string): void {
  const csWin = getCheatSheetsOverlay()?.getWindow() ?? null
  const pinnedWin = getPinnedZoneOverlay()?.getWindow() ?? null
  for (const win of [getOverlayWindow(), getAppWindow(), csWin, pinnedWin]) {
    if (win && win.webContents !== sender) {
      win.webContents.send('league-updated', league)
    }
  }
  void import('./whiteboard')
    .then(({ getWhiteboardOverlay }) => {
      const wbWin = getWhiteboardOverlay()?.getWindow() ?? null
      if (wbWin && wbWin.webContents !== sender) {
        wbWin.webContents.send('league-updated', league)
      }
    })
    .catch(() => {})
}

function capturePreviousSettings(store: Store<AppSettings>): RuntimeSettings {
  return getEffectiveSettings(store)
}

interface ScopedHotkey {
  hotkey?: string
  scope: MacroScope
}

const chatCommandHotkeys = (commands: AppSettings['chatCommands'] | undefined): ScopedHotkey[] =>
  (commands ?? []).map((c) => ({ hotkey: c.hotkey, scope: chatCommandEffectiveScope(c) }))

const appMacroHotkeys = (macros: AppSettings['appMacros'] | undefined): ScopedHotkey[] =>
  (macros ?? []).map((m) => ({ hotkey: m.hotkey, scope: appMacroEffectiveScope(m) }))

const cheatSheetHotkeys = (cs: CheatSheetsSettings | undefined): ScopedHotkey[] =>
  [cs?.globalHotkey, ...(cs?.categories ?? []).map((cat) => cat.hotkey)].map((hotkey) => ({ hotkey, scope: 'both' }))

/** Hotkeys `next` binds in this game that `previous` did not. Each write carries
 *  the whole list, and a plugin can share a key with a binding from the other
 *  game, so a key that was already bound does not override the plugin. */
function newlyBoundHotkeys(previous: ScopedHotkey[], next: ScopedHotkey[], game: GameVariant): Set<string> {
  const bound = (entries: ScopedHotkey[]): string[] =>
    entries.flatMap(({ hotkey, scope }) => (hotkey && scopeAppliesTo(scope, game) ? [hotkey] : []))
  const before = new Set(bound(previous))
  return new Set(bound(next).filter((hotkey) => !before.has(hotkey)))
}

function isInstalledOrBuiltIn(macro: AppSettings['appMacros'][number], installedIds: ReadonlySet<string>): boolean {
  const pluginId = pluginIdFromAction(macro.action)
  return pluginId === null || installedIds.has(pluginId)
}

/** Drop uninstalled plugins' saved macros whose key is in `claimedHotkeys`.
 *  Returns `macros` itself when there is nothing to drop. */
function pruneUninstalledPluginMacros(
  macros: AppSettings['appMacros'],
  claimedHotkeys: ReadonlySet<string>,
): AppSettings['appMacros'] {
  const isClaimedPlugin = (m: AppSettings['appMacros'][number]): boolean =>
    pluginIdFromAction(m.action) !== null && claimedHotkeys.has(m.hotkey)
  if (!macros.some(isClaimedPlugin)) return macros
  const installedIds = new Set(readInstalledIds())
  const next = macros.filter((m) => !isClaimedPlugin(m) || isInstalledOrBuiltIn(m, installedIds))
  return next.length === macros.length ? macros : next
}

/** Same, for a write to appMacros itself. An uninstalled plugin's own row does
 *  not claim its key. */
function pruneIncomingAppMacros(
  previous: AppSettings['appMacros'] | undefined,
  incoming: AppSettings['appMacros'],
  game: GameVariant,
): AppSettings['appMacros'] {
  if (!incoming.some((m) => pluginIdFromAction(m.action) !== null && m.hotkey)) return incoming
  const installedIds = new Set(readInstalledIds())
  const live = (macros: AppSettings['appMacros'] | undefined): ScopedHotkey[] =>
    appMacroHotkeys(macros?.filter((m) => isInstalledOrBuiltIn(m, installedIds)))
  return pruneUninstalledPluginMacros(incoming, newlyBoundHotkeys(live(previous), live(incoming), game))
}

function pruneOverriddenAppMacrosInStore(store: Store<AppSettings>, claimedHotkeys: ReadonlySet<string>): void {
  const current = (store.get('appMacros') as AppSettings['appMacros'] | undefined) ?? []
  const next = pruneUninstalledPluginMacros(current, claimedHotkeys)
  if (next === current) return
  store.set('appMacros', next)
  setAppMacros(withPluginHotkeys(next))
  broadcastSettingUpdate(null, 'appMacros', next)
}

export function applySetting<K extends keyof AppSettings>(
  store: Store<AppSettings>,
  key: K,
  value: AppSettings[K],
  sender: WebContents | null,
): void {
  const previous = capturePreviousSettings(store)
  const game = previous.poeVersion === 2 ? 2 : 1
  let changes: ProfileChangedSetting[]
  let prunedAppMacros = false

  if (key === ACTIVE_PROFILE_ID_KEY && value) {
    changes = switchActiveProfileById(store, value as string)
  } else if (key === PROFILE_VERSION_KEY) {
    changes = switchActiveProfileByGameVariant(store, value as GameVariant)
  } else if (key === 'appMacros') {
    const incoming = (value as AppSettings['appMacros']) ?? []
    const next = pruneIncomingAppMacros(previous.appMacros, incoming, game)
    prunedAppMacros = next !== incoming
    store.set(key, next as AppSettings[K])
    changes = [{ key, value: next } as ProfileChangedSetting]
  } else {
    const stored = key === 'liveNotifyVolume' ? (clampLiveVolume(value) as AppSettings[K]) : value
    store.set(key, stored)
    changes = [{ key, value: stored } as ProfileChangedSetting]
  }

  if (key === ACTIVE_PROFILE_ID_KEY && changes.length === 0) {
    changes = hydrateActiveProfileSettings(store)
  }

  applyProfileHydrationSideEffects(changes, previous)
  broadcastSettingUpdates(prunedAppMacros ? null : sender, changes, previous, getEffectiveSettings(store))

  if (key === 'hotkey' || key === 'priceCheckHotkey') {
    const hotkey = value as string
    if (hotkey) pruneOverriddenAppMacrosInStore(store, new Set([hotkey]))
  } else if (key === 'chatCommands') {
    const next = chatCommandHotkeys(value as AppSettings['chatCommands'])
    const claimed = newlyBoundHotkeys(chatCommandHotkeys(previous.chatCommands), next, game)
    pruneOverriddenAppMacrosInStore(store, claimed)
  }
}

/** Dispatch the imperative main-process side effect for a single profile-backed
 *  field edit. This is what applySetting() used to do for the old flat keys:
 *  a filter pick reloads the in-memory filter, a folder change re-points online
 *  sync, and cheat-sheet edits re-register hotkeys + the pinned-zone overlay.
 *  league/tradePriceOption need no eager effect (consumers read them lazily). */
export function applyProfileEditSideEffect<K extends ProfileSettingKey>(key: K, value: ProfileSettingValue<K>): void {
  if (key === 'filterPath') {
    const path = value as string
    if (path) loadFilter(path, 'Switched Filters')
    else clearFilterState()
  } else if (key === 'filterDir') {
    updateOnlineSyncDir(value as string)
  } else if (key === 'cheatSheets') {
    const cs = value as CheatSheetsSettings
    applyCheatSheetHotkeys(cs)
    applyPinnedZoneEnabled(cs?.pinned === true)
  } else if (key === 'league') {
    refreshPrices(value as string)
  }
}

/** Write a profile-backed setting to the given game's last-used profile, then --
 *  only when that edit targeted the *active* profile -- run the field side effect
 *  and broadcast. The set-profile-setting-for-game IPC handler delegates here so
 *  a filter/dir/cheat-sheet change takes effect immediately rather than waiting
 *  for the next profile activation. Editing the inactive game's profile (the
 *  onboarding "both games" league step) writes silently with no side effect. */
export function applyProfileSettingForGame<K extends ProfileSettingKey>(
  store: Store<AppSettings>,
  variant: GameVariant,
  key: K,
  value: ProfileSettingValue<K>,
  sender: WebContents | null,
): RuntimeSettings {
  const previous = capturePreviousSettings(store)
  const changes = writeLastUsedProfileSettingByGameVariant(store, variant, key, value)
  if (changes.length > 0) {
    // A write that had to adopt a profile (no loadable active one) activates
    // it, so load its filter/hotkeys like any other activation.
    applyProfileHydrationSideEffects(changes, previous)
    applyProfileEditSideEffect(key, value)
    broadcastSettingUpdates(sender, changes, previous, getEffectiveSettings(store))
    if (key === 'cheatSheets') {
      const before = cheatSheetHotkeys(previous.activeProfile?.cheatSheets)
      const claimed = newlyBoundHotkeys(before, cheatSheetHotkeys(value as CheatSheetsSettings), variant)
      pruneOverriddenAppMacrosInStore(store, claimed)
    }
  }
  return getEffectiveSettings(store)
}
