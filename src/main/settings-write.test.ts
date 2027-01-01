import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Store from 'electron-store'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { getPoeVersion, setPoeVersion } from './game-state'
import {
  ACTIVE_PROFILE_ID_KEY,
  LAST_PROFILE_ID_POE1_KEY,
  LAST_PROFILE_ID_POE2_KEY,
  PROFILE_VERSION_KEY,
  type ProfileChangedSetting,
} from './profiles/profile-settings'
import { initProfileStore } from './profiles/store'
import type { AppSettings, PoeProfile } from '@shared/types'

function makeStore(initial: Record<string, unknown>): Store<AppSettings> {
  const data: Record<string, unknown> = { ...initial }
  return {
    get: (key: string) => data[key],
    set: (key: string, value: unknown) => {
      data[key] = value
    },
    store: data,
  } as unknown as Store<AppSettings>
}

function setupProfiles(): ReturnType<typeof initProfileStore> {
  return initProfileStore(mkdtempSync(join(tmpdir(), 'scalpel-edit-fx-')))
}

vi.mock('./filter-state', () => ({
  clearFilterState: vi.fn(),
  loadFilter: vi.fn(),
}))

vi.mock('./overlay', () => ({
  getOverlayWindow: vi.fn(() => null),
  setCloseOnClickOutside: vi.fn(),
}))

vi.mock('./whiteboard', () => ({
  getWhiteboardOverlay: vi.fn(() => null),
}))

vi.mock('./app-macros', () => ({
  withPluginHotkeys: vi.fn((value) => value),
}))

vi.mock('./app-window', () => ({
  getAppWindow: vi.fn(() => null),
}))

vi.mock('./cheat-sheets', () => ({
  applyCheatSheetHotkeys: vi.fn(),
  getCheatSheetsOverlay: vi.fn(() => null),
}))

vi.mock('./evaluation', () => ({
  reEvaluateLastItem: vi.fn(),
  setOpenSide: vi.fn(),
}))

vi.mock('./hotkeys', () => ({
  refreshScopedHotkeys: vi.fn(),
  setAppMacros: vi.fn(),
  setChatCommands: vi.fn(),
  setHotkey: vi.fn(),
  setPriceCheckHotkey: vi.fn(),
  setOverlayZoomEnabled: vi.fn(),
  setStashScrollEnabled: vi.fn(),
}))

vi.mock('./online-sync', () => ({
  updateOnlineSyncDir: vi.fn(),
}))

vi.mock('./pinned-zone', () => ({
  applyPinnedZoneEnabled: vi.fn(),
  getPinnedZoneOverlay: vi.fn(() => null),
}))

// Not just isolation: radial-menu reaches ./windowing, which touches app.on at
// module scope, and this suite runs without an Electron app object.
vi.mock('./radial-menu', () => ({
  getRadialMenuOverlay: vi.fn(() => null),
}))

vi.mock('./live-notify', () => ({
  dropLiveNotifyCards: vi.fn(),
  prepareLiveNotify: vi.fn(),
  getLiveNotifyOverlay: vi.fn(() => null),
}))

vi.mock('./regex-remote', () => ({ notifyRegexPresetsWritten: vi.fn() }))
vi.mock('./window-broadcast', () => ({ broadcastToWindows: vi.fn() }))
vi.mock('./trade/prices', () => ({
  refreshPrices: vi.fn(),
}))

vi.mock('./handlers/trade-link', () => ({
  setTradeLinkEnabled: vi.fn(),
}))

vi.mock('./update/updater', () => ({
  setUpdateChannel: vi.fn(),
}))

vi.mock('./plugins/installed-list', () => ({
  readInstalledIds: vi.fn(() => []),
}))

describe('settings-write side effects', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
  })

  it('updates process game state before refreshing prices during profile activation', async () => {
    const { refreshPrices } = await import('./trade/prices')
    const { refreshScopedHotkeys } = await import('./hotkeys')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')
    const observedVersions: number[] = []
    vi.mocked(refreshPrices).mockImplementation(() => {
      observedVersions.push(getPoeVersion())
      return Promise.resolve()
    })

    setPoeVersion(2)

    const changes: ProfileChangedSetting[] = [
      { key: PROFILE_VERSION_KEY, value: 1 },
      {
        key: 'activeProfile',
        value: {
          league: 'Mirage',
          cheatSheets: { globalHotkey: '', categories: [], pinned: false },
        } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, { [PROFILE_VERSION_KEY]: 2 } as unknown as AppSettings)

    expect(observedVersions).toEqual([1])
    expect(refreshScopedHotkeys).toHaveBeenCalledWith('settings-game-change')
  })

  it('refreshes prices on profile activation', async () => {
    const { refreshPrices } = await import('./trade/prices')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: 'Mirage',
          filterDir: '',
          cheatSheets: { globalHotkey: '', categories: [], pinned: false },
        } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(refreshPrices).toHaveBeenCalledWith('Mirage')
  })

  it('updates online sync directory on profile activation', async () => {
    const { updateOnlineSyncDir } = await import('./online-sync')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: '',
          filterDir: 'C:\\filters',
          cheatSheets: { globalHotkey: '', categories: [], pinned: false },
        } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(updateOnlineSyncDir).toHaveBeenCalledWith('C:\\filters')
  })

  it('applies cheat sheet hotkeys on profile activation', async () => {
    const { applyCheatSheetHotkeys } = await import('./cheat-sheets')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const cheatSheets = { globalHotkey: 'Ctrl+X', categories: [], pinned: false }
    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: { league: '', filterDir: '', cheatSheets } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(applyCheatSheetHotkeys).toHaveBeenCalledWith(cheatSheets)
  })

  it('applies pinned zone enabled state on profile activation', async () => {
    const { applyPinnedZoneEnabled } = await import('./pinned-zone')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: '',
          filterDir: '',
          cheatSheets: { globalHotkey: '', categories: [], pinned: true },
        } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(applyPinnedZoneEnabled).toHaveBeenCalledWith(true)
  })

  it('loads filter state on profile activation', async () => {
    const { loadFilter } = await import('./filter-state')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: '',
          filterDir: '',
          filterPath: 'C:\\filters\\test.filter',
          cheatSheets: { globalHotkey: '', categories: [], pinned: false },
        } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(loadFilter).toHaveBeenCalledWith('C:\\filters\\test.filter', 'Profile Activation')
  })

  it('does NOT run profile-backed side effects for edit reason', async () => {
    const { refreshPrices } = await import('./trade/prices')
    const { updateOnlineSyncDir } = await import('./online-sync')
    const { applyCheatSheetHotkeys } = await import('./cheat-sheets')
    const { applyPinnedZoneEnabled } = await import('./pinned-zone')
    const { loadFilter } = await import('./filter-state')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: 'Mirage',
          filterDir: 'C:\\filters',
          filterPath: 'C:\\filters\\test.filter',
          cheatSheets: { globalHotkey: 'Ctrl+X', categories: [], pinned: true },
        } as unknown as PoeProfile,
        reason: 'edit',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(refreshPrices).not.toHaveBeenCalled()
    expect(updateOnlineSyncDir).not.toHaveBeenCalled()
    expect(applyCheatSheetHotkeys).not.toHaveBeenCalled()
    expect(applyPinnedZoneEnabled).not.toHaveBeenCalled()
    expect(loadFilter).not.toHaveBeenCalled()
  })

  it('does NOT run profile-backed side effects for migration reason', async () => {
    const { refreshPrices } = await import('./trade/prices')
    const { updateOnlineSyncDir } = await import('./online-sync')
    const { applyCheatSheetHotkeys } = await import('./cheat-sheets')
    const { applyPinnedZoneEnabled } = await import('./pinned-zone')
    const { loadFilter } = await import('./filter-state')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: 'Mirage',
          cheatSheets: { globalHotkey: '', categories: [], pinned: false },
        } as unknown as PoeProfile,
        reason: 'migration',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(refreshPrices).not.toHaveBeenCalled()
    expect(updateOnlineSyncDir).not.toHaveBeenCalled()
    expect(applyCheatSheetHotkeys).not.toHaveBeenCalled()
    expect(applyPinnedZoneEnabled).not.toHaveBeenCalled()
    expect(loadFilter).not.toHaveBeenCalled()
  })

  it('still runs flat-setting side effects regardless of activeProfile reason', async () => {
    const { setCloseOnClickOutside } = await import('./overlay')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [{ key: 'closeOnClickOutside', value: true }]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(setCloseOnClickOutside).toHaveBeenCalledWith(true)
  })

  it('passes the trade link toggle on as the raw value', async () => {
    const { setTradeLinkEnabled } = await import('./handlers/trade-link')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    for (const value of [true, false, undefined]) {
      applyProfileHydrationSideEffects(
        [{ key: 'tradeLinkEnabled', value } as unknown as ProfileChangedSetting],
        {} as unknown as AppSettings,
      )
    }

    expect(vi.mocked(setTradeLinkEnabled).mock.calls).toEqual([[true], [false], [undefined]])
  })

  it('keeps the live notification volume within 0 to 100', async () => {
    setupProfiles()
    const { applySetting } = await import('./settings-write')
    const store = makeStore({ poeVersion: 1 })
    applySetting(store, 'liveNotifyVolume', 250, null)
    expect(store.get('liveNotifyVolume')).toBe(100)
    applySetting(store, 'liveNotifyVolume', 30, null)
    expect(store.get('liveNotifyVolume')).toBe(30)
  })

  it('clears filter state when activation profile has no filterPath', async () => {
    const { clearFilterState } = await import('./filter-state')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: '',
          filterDir: '',
          filterPath: '',
          cheatSheets: { globalHotkey: '', categories: [], pinned: false },
        } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(clearFilterState).toHaveBeenCalled()
  })

  it('clears filter state and online sync when activation profile is null', async () => {
    const { clearFilterState } = await import('./filter-state')
    const { updateOnlineSyncDir } = await import('./online-sync')
    const { applyPinnedZoneEnabled } = await import('./pinned-zone')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: null,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(clearFilterState).toHaveBeenCalled()
    expect(updateOnlineSyncDir).toHaveBeenCalledWith('')
    expect(applyPinnedZoneEnabled).toHaveBeenCalledWith(false)
  })

  it('updates online sync dir even when filterDir is empty string on activation', async () => {
    const { updateOnlineSyncDir } = await import('./online-sync')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    const changes: ProfileChangedSetting[] = [
      {
        key: 'activeProfile',
        value: {
          league: '',
          filterDir: '',
          cheatSheets: { globalHotkey: '', categories: [], pinned: false },
        } as unknown as PoeProfile,
        reason: 'activation',
      },
    ]
    applyProfileHydrationSideEffects(changes, {} as unknown as AppSettings)

    expect(updateOnlineSyncDir).toHaveBeenCalledWith('')
  })

  it('broadcasts league-updated when active profile league changes', async () => {
    const { getOverlayWindow } = await import('./overlay')
    const { broadcastSettingUpdates } = await import('./settings-write')
    const send = vi.fn()
    vi.mocked(getOverlayWindow).mockReturnValue({ webContents: { send } } as never)

    broadcastSettingUpdates(
      null,
      [{ key: 'activeProfile', value: { league: 'Mercenaries' } as PoeProfile, reason: 'edit' }],
      { activeProfile: { league: 'Standard' } as PoeProfile } as never,
      { activeProfile: { league: 'Mercenaries' } as PoeProfile } as never,
    )

    expect(send).toHaveBeenCalledWith('setting-updated', 'activeProfile', { league: 'Mercenaries' })
    expect(send).toHaveBeenCalledWith('league-updated', 'Mercenaries')
  })

  it('does not broadcast league-updated for unrelated active profile edits', async () => {
    const { getOverlayWindow } = await import('./overlay')
    const { broadcastSettingUpdates } = await import('./settings-write')
    const send = vi.fn()
    vi.mocked(getOverlayWindow).mockReturnValue({ webContents: { send } } as never)

    broadcastSettingUpdates(
      null,
      [{ key: 'activeProfile', value: { league: 'Standard', filterPath: 'a.filter' } as PoeProfile, reason: 'edit' }],
      { activeProfile: { league: 'Standard', filterPath: '' } as PoeProfile } as never,
      { activeProfile: { league: 'Standard', filterPath: 'a.filter' } as PoeProfile } as never,
    )

    expect(send).toHaveBeenCalledWith('setting-updated', 'activeProfile', {
      league: 'Standard',
      filterPath: 'a.filter',
    })
    expect(send).not.toHaveBeenCalledWith('league-updated', expect.any(String))
  })

  it('reaches the radial window, which never closes and so never re-reads the theme', async () => {
    const { getRadialMenuOverlay } = await import('./radial-menu')
    const { broadcastSettingUpdate } = await import('./settings-write')
    const send = vi.fn()
    vi.mocked(getRadialMenuOverlay).mockReturnValue({ getWindow: () => ({ webContents: { send } }) } as never)

    broadcastSettingUpdate(null, 'themeId', 'ember')

    expect(send).toHaveBeenCalledWith('setting-updated', 'themeId', 'ember')
  })

  it('reaches the live notification window too', async () => {
    const { getLiveNotifyOverlay } = await import('./live-notify')
    const { broadcastSettingUpdate } = await import('./settings-write')
    const send = vi.fn()
    vi.mocked(getLiveNotifyOverlay).mockReturnValue({ getWindow: () => ({ webContents: { send } }) } as never)

    broadcastSettingUpdate(null, 'themeId', 'ember')

    expect(send).toHaveBeenCalledWith('setting-updated', 'themeId', 'ember')
  })

  it('gets the live cards ready when the notifications are turned on, and takes them away when off', async () => {
    const { dropLiveNotifyCards, prepareLiveNotify } = await import('./live-notify')
    const { applyProfileHydrationSideEffects } = await import('./settings-write')

    applyProfileHydrationSideEffects([{ key: 'liveNotifyEnabled', value: true }], {} as AppSettings)
    expect(dropLiveNotifyCards).not.toHaveBeenCalled()
    expect(prepareLiveNotify).toHaveBeenCalledTimes(1)
    applyProfileHydrationSideEffects([{ key: 'liveNotifyEnabled', value: false }], {} as AppSettings)
    expect(dropLiveNotifyCards).toHaveBeenCalledTimes(1)
  })
})

describe('applyProfileSettingForGame edit side effects', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reloads the in-memory filter when the active profile filterPath is edited', async () => {
    const { loadFilter } = await import('./filter-state')
    const { applyProfileSettingForGame } = await import('./settings-write')
    const profiles = setupProfiles()
    const poe1 = { ...profiles.createDefault(1), filterPath: 'C:\\old.filter' }
    profiles.saveProfile(poe1)
    const store = makeStore({
      [PROFILE_VERSION_KEY]: 1,
      [ACTIVE_PROFILE_ID_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE1_KEY]: poe1.id,
    })

    applyProfileSettingForGame(store, 1, 'filterPath', 'C:\\new.filter', null)

    expect(loadFilter).toHaveBeenCalledWith('C:\\new.filter', 'Switched Filters')
    expect(profiles.getProfile(poe1.id)?.filterPath).toBe('C:\\new.filter')
  })

  it('clears filter state when the active profile filterPath is edited to empty', async () => {
    const { loadFilter, clearFilterState } = await import('./filter-state')
    const { applyProfileSettingForGame } = await import('./settings-write')
    const profiles = setupProfiles()
    const poe1 = { ...profiles.createDefault(1), filterPath: 'C:\\old.filter' }
    profiles.saveProfile(poe1)
    const store = makeStore({
      [PROFILE_VERSION_KEY]: 1,
      [ACTIVE_PROFILE_ID_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE1_KEY]: poe1.id,
    })

    applyProfileSettingForGame(store, 1, 'filterPath', '', null)

    expect(loadFilter).not.toHaveBeenCalled()
    expect(clearFilterState).toHaveBeenCalled()
  })

  it('re-points online sync when the active profile filterDir is edited', async () => {
    const { updateOnlineSyncDir } = await import('./online-sync')
    const { applyProfileSettingForGame } = await import('./settings-write')
    const profiles = setupProfiles()
    const poe1 = profiles.createDefault(1)
    profiles.saveProfile(poe1)
    const store = makeStore({
      [PROFILE_VERSION_KEY]: 1,
      [ACTIVE_PROFILE_ID_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE1_KEY]: poe1.id,
    })

    applyProfileSettingForGame(store, 1, 'filterDir', 'C:\\filters', null)

    expect(updateOnlineSyncDir).toHaveBeenCalledWith('C:\\filters')
  })

  it('re-registers cheat-sheet hotkeys and pinned zone when the active profile cheatSheets is edited', async () => {
    const { applyCheatSheetHotkeys } = await import('./cheat-sheets')
    const { applyPinnedZoneEnabled } = await import('./pinned-zone')
    const { applyProfileSettingForGame } = await import('./settings-write')
    const profiles = setupProfiles()
    const poe1 = profiles.createDefault(1)
    profiles.saveProfile(poe1)
    const store = makeStore({
      [PROFILE_VERSION_KEY]: 1,
      [ACTIVE_PROFILE_ID_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE1_KEY]: poe1.id,
    })
    const cheatSheets = { globalHotkey: 'Ctrl+X', categories: [], pinned: true }

    applyProfileSettingForGame(store, 1, 'cheatSheets', cheatSheets, null)

    expect(applyCheatSheetHotkeys).toHaveBeenCalledWith(cheatSheets)
    expect(applyPinnedZoneEnabled).toHaveBeenCalledWith(true)
  })

  it('does not run side effects when editing the inactive game profile', async () => {
    const { loadFilter } = await import('./filter-state')
    const { updateOnlineSyncDir } = await import('./online-sync')
    const { applyProfileSettingForGame } = await import('./settings-write')
    const profiles = setupProfiles()
    const poe1 = profiles.createDefault(1)
    const poe2 = profiles.createDefault(2)
    profiles.saveProfile(poe1)
    profiles.saveProfile(poe2)
    const store = makeStore({
      [PROFILE_VERSION_KEY]: 1,
      [ACTIVE_PROFILE_ID_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE1_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE2_KEY]: poe2.id,
    })

    applyProfileSettingForGame(store, 2, 'filterPath', 'C:\\poe2.filter', null)

    expect(loadFilter).not.toHaveBeenCalled()
    expect(updateOnlineSyncDir).not.toHaveBeenCalled()
    expect(profiles.getProfile(poe2.id)?.filterPath).toBe('C:\\poe2.filter')
  })
})

describe('pruning overridden uninstalled plugin macros', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('prunes an uninstalled plugin macro when hotkey claims the same key and broadcasts to all windows', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { getOverlayWindow } = await import('./overlay')
    const { applySetting } = await import('./settings-write')
    const { setAppMacros } = await import('./hotkeys')
    vi.mocked(readInstalledIds).mockReturnValue(['kept-plugin'])

    const send = vi.fn()
    const sender = { send } as unknown as Electron.WebContents
    vi.mocked(getOverlayWindow).mockReturnValue({ webContents: sender } as unknown as Electron.BrowserWindow)

    const store = makeStore({
      appMacros: [
        { action: 'plugin:removed', hotkey: 'F8' },
        { action: 'plugin:kept-plugin', hotkey: 'F9' },
      ],
    })

    applySetting(store, 'hotkey', 'F8', sender)

    expect(store.get('appMacros')).toEqual([{ action: 'plugin:kept-plugin', hotkey: 'F9' }])
    expect(setAppMacros).toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith('setting-updated', 'appMacros', [{ action: 'plugin:kept-plugin', hotkey: 'F9' }])
  })

  it('prunes an uninstalled plugin macro when chatCommands claims the same key', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { applySetting } = await import('./settings-write')
    vi.mocked(readInstalledIds).mockReturnValue([])

    const store = makeStore({
      appMacros: [{ action: 'plugin-overlay:removed', hotkey: 'F7' }],
    })

    applySetting(store, 'chatCommands', [{ hotkey: 'F7', command: '/hideout' }], null)

    expect(store.get('appMacros')).toEqual([])
  })

  it('prunes an uninstalled plugin macro when appMacros reuses the same key', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { getOverlayWindow } = await import('./overlay')
    const { applySetting } = await import('./settings-write')
    vi.mocked(readInstalledIds).mockReturnValue([])

    const send = vi.fn()
    const sender = { send } as unknown as Electron.WebContents
    vi.mocked(getOverlayWindow).mockReturnValue({ webContents: sender } as unknown as Electron.BrowserWindow)

    const store = makeStore({ appMacros: [] })
    applySetting(
      store,
      'appMacros',
      [
        { action: 'plugin:removed', hotkey: 'F6' },
        { action: 'openRegex', hotkey: 'F6' },
      ],
      sender,
    )

    expect(store.get('appMacros')).toEqual([{ action: 'openRegex', hotkey: 'F6' }])
    expect(send).toHaveBeenCalledWith('setting-updated', 'appMacros', [{ action: 'openRegex', hotkey: 'F6' }])
  })

  it('prunes an uninstalled plugin macro when active profile cheatSheets claims the same key', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { applyProfileSettingForGame } = await import('./settings-write')
    vi.mocked(readInstalledIds).mockReturnValue([])

    const profiles = setupProfiles()
    const poe1 = profiles.createDefault(1)
    profiles.saveProfile(poe1)
    const store = makeStore({
      [PROFILE_VERSION_KEY]: 1,
      [ACTIVE_PROFILE_ID_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE1_KEY]: poe1.id,
      appMacros: [
        { action: 'plugin:removed', hotkey: 'Ctrl+X' },
        { action: 'plugin:other', hotkey: 'Ctrl+Y' },
      ],
    })

    applyProfileSettingForGame(store, 1, 'cheatSheets', { globalHotkey: 'Ctrl+X', categories: [] }, null)

    expect(store.get('appMacros')).toEqual([{ action: 'plugin:other', hotkey: 'Ctrl+Y' }])
  })

  it('keeps an uninstalled plugin macro when a different key is written', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { applySetting } = await import('./settings-write')
    vi.mocked(readInstalledIds).mockReturnValue([])

    const store = makeStore({
      appMacros: [{ action: 'plugin:removed', hotkey: 'F8' }],
    })

    applySetting(store, 'hotkey', 'F10', null)

    expect(store.get('appMacros')).toEqual([{ action: 'plugin:removed', hotkey: 'F8' }])
  })

  it('never prunes an installed plugin macro when another binding shares the key', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { applySetting } = await import('./settings-write')
    vi.mocked(readInstalledIds).mockReturnValue(['installed-plugin'])

    const store = makeStore({
      appMacros: [{ action: 'plugin:installed-plugin', hotkey: 'F8' }],
    })

    applySetting(store, 'hotkey', 'F8', null)

    expect(store.get('appMacros')).toEqual([{ action: 'plugin:installed-plugin', hotkey: 'F8' }])
  })

  // A PoE1-only binding and a plugin can hold the same key, because the collision
  // check only looks at the current game.
  describe.each([1, 2] as const)('with a key shared with a PoE1-only binding, in PoE%i', (poeVersion) => {
    const saved = { action: 'plugin:removed', hotkey: 'F5' }

    it('keeps the plugin macro when an unrelated chat command changes', async () => {
      const { readInstalledIds } = await import('./plugins/installed-list')
      const { applySetting } = await import('./settings-write')
      vi.mocked(readInstalledIds).mockReturnValue([])

      const delve = { hotkey: 'F5', command: '/delve' }
      const store = makeStore({
        poeVersion,
        chatCommands: [delve, { hotkey: 'F7', command: '/hideout' }],
        appMacros: [saved],
      })

      applySetting(store, 'chatCommands', [delve, { hotkey: 'F9', command: '/hideout' }], null)

      expect(store.get('appMacros')).toEqual([saved])
    })

    it('keeps the plugin macro when an unrelated app macro changes', async () => {
      const { readInstalledIds } = await import('./plugins/installed-list')
      const { applySetting } = await import('./settings-write')
      vi.mocked(readInstalledIds).mockReturnValue([])

      const dust = { action: 'openDust', hotkey: 'F5' }
      const store = makeStore({ poeVersion, appMacros: [dust, saved, { action: 'openRegex', hotkey: 'F7' }] })
      const next = [dust, saved, { action: 'openRegex', hotkey: 'F9' }]

      applySetting(store, 'appMacros', next, null)

      expect(store.get('appMacros')).toEqual(next)
    })
  })

  it('prunes when this game binds a key the other game already holds', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { applySetting } = await import('./settings-write')
    vi.mocked(readInstalledIds).mockReturnValue([])

    const delve = { hotkey: 'F5', command: '/delve' }
    const store = makeStore({
      poeVersion: 2,
      chatCommands: [delve],
      appMacros: [{ action: 'plugin:removed', hotkey: 'F5' }],
    })

    applySetting(store, 'chatCommands', [delve, { hotkey: 'F5', command: '/hideout', scope: 'poe2' }], null)

    expect(store.get('appMacros')).toEqual([])
  })

  it('keeps the plugin macro when a cheat sheet edit leaves the hotkeys alone', async () => {
    const { readInstalledIds } = await import('./plugins/installed-list')
    const { applyProfileSettingForGame } = await import('./settings-write')
    vi.mocked(readInstalledIds).mockReturnValue([])

    const profiles = setupProfiles()
    const cheatSheets = { globalHotkey: 'F5', categories: [] }
    const poe1 = { ...profiles.createDefault(1), cheatSheets }
    profiles.saveProfile(poe1)
    const saved = { action: 'plugin:removed', hotkey: 'F5' }
    const store = makeStore({
      [PROFILE_VERSION_KEY]: 1,
      [ACTIVE_PROFILE_ID_KEY]: poe1.id,
      [LAST_PROFILE_ID_POE1_KEY]: poe1.id,
      appMacros: [saved],
    })

    applyProfileSettingForGame(store, 1, 'cheatSheets', { ...cheatSheets, pinned: true }, null)

    expect(store.get('appMacros')).toEqual([saved])
  })
})
