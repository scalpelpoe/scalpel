import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { RegexTradeMod } from '@shared/contracts/regex'
import type { FilterSyncStatus } from '@shared/filter-sync'
import type {
  ItemOverrides,
  OverrideListEntry,
  OverrideScopeKind,
  OverrideTarget,
  ListedOverride,
} from '@shared/price-check-overrides'
import type { BugReportResult, RendererDiagnosticPayload } from '@shared/diagnostics'
import type {
  AppSettings,
  AuthResult,
  TradeActionResult,
  FilterBlock,
  FilterChange,
  FilterListEntry,
  FilterVersion,
  GameVariant,
  HistoryEntry,
  Manifest,
  RadialBackdropEvent,
  RadialOpenPayload,
  RadialPendingState,
  RemovalPreview,
  ItemView,
  OverlayData,
  PoeProfileSummary,
  ProfileSettingKey,
  ProfileSettingValue,
  RuntimeSettings,
  Zone,
} from '@shared/types'
import type { BoardLibrary, BoardSnapshot, BoardState } from '@shared/whiteboard-types'

export const api = {
  // Manifest
  getManifest: (): Promise<Manifest> => ipcRenderer.invoke('get-manifest'),

  // Settings
  getSettings: (): Promise<RuntimeSettings> => ipcRenderer.invoke('get-settings'),
  setSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> =>
    ipcRenderer.invoke('set-setting', key, value),
  finishOnboarding: (): Promise<{ ok: true; restarting?: true; devRestartRequired?: true }> =>
    ipcRenderer.invoke('finish-onboarding'),
  setProfileSettingForGame: (
    variant: GameVariant,
    key: ProfileSettingKey,
    value: ProfileSettingValue<typeof key>,
  ): Promise<RuntimeSettings> => ipcRenderer.invoke('set-profile-setting-for-game', variant, key, value),
  listProfiles: (): Promise<PoeProfileSummary[]> => ipcRenderer.invoke('list-profiles'),
  createProfile: (input: {
    name: string
    gameVariant: GameVariant
    cloneFromId?: string
  }): Promise<PoeProfileSummary> => ipcRenderer.invoke('create-profile', input),
  renameProfile: (id: string, name: string): Promise<PoeProfileSummary | null> =>
    ipcRenderer.invoke('rename-profile', id, name),
  duplicateProfile: (id: string, name: string): Promise<PoeProfileSummary> =>
    ipcRenderer.invoke('duplicate-profile', id, name),
  deleteProfile: (id: string): Promise<void> => ipcRenderer.invoke('delete-profile', id),
  ensureProfileForGame: (variant: GameVariant): Promise<void> => ipcRenderer.invoke('ensure-profile-for-game', variant),
  setActiveProfile: (
    id: string,
    restartIfNeeded = false,
  ): Promise<
    | { ok: true; settings: RuntimeSettings; devRestartRequired?: true }
    | { ok: true; restarting: true; devRestartRequired?: true }
    | { ok: false; requiresRestart: true; targetGame: GameVariant }
    | { ok: false; error: string }
  > => ipcRenderer.invoke('set-active-profile', id, restartIfNeeded),
  refreshLeagues: (
    force = false,
  ): Promise<{
    leaguesPoe1: string[]
    leaguesPoe2: string[]
    /** Per-game live fetch success; null when the hourly cooldown skipped it. */
    fetched: { poe1: boolean; poe2: boolean } | null
  }> => ipcRenderer.invoke('refresh-leagues', force),
  pickFilterFile: (): Promise<string | null> => ipcRenderer.invoke('pick-filter-file'),
  pickFilterDir: (): Promise<string | null> => ipcRenderer.invoke('pick-filter-dir'),
  scanFilterDir: (dir: string): Promise<FilterListEntry[]> => ipcRenderer.invoke('scan-filter-dir', dir),
  scanSoundFiles: (dir: string): Promise<string[]> => ipcRenderer.invoke('scan-sound-files', dir),
  getSoundDataUrl: (dir: string, filename: string): Promise<string | null> =>
    ipcRenderer.invoke('get-sound-data-url', dir, filename),
  importOnlineFilter: (
    sourcePath: string,
    filterName: string,
    targetDir: string,
    force = false,
  ): Promise<{ ok: boolean; path?: string; error?: string; conflict?: boolean }> =>
    ipcRenderer.invoke('import-online-filter', sourcePath, filterName, targetDir, force),
  switchIngameFilter: (filterName: string, currentFilter?: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('switch-ingame-filter', filterName, currentFilter),

  // Color frequencies
  getColorFrequencies: (): Promise<
    Record<string, Array<{ r: number; g: number; b: number; a: number; count: number; category: string }>>
  > => ipcRenderer.invoke('get-color-frequencies'),

  // Filter editing
  saveBlockEdit: (
    blockIndex: number,
    block: FilterBlock,
    itemJson?: string,
  ): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('save-block-edit', blockIndex, block, itemJson),
  reloadFilter: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('reload-filter'),
  getUniqueVisibility: (): Promise<Record<string, 'Show' | 'Hide'>> => ipcRenderer.invoke('get-unique-visibility'),
  lookupBaseType: (
    baseType: string,
    itemClass: string,
    rarity?: string,
    uniqueName?: string,
    flags?: { zanaMemory?: boolean },
  ): Promise<void> => ipcRenderer.invoke('lookup-base-type', baseType, itemClass, rarity, uniqueName, flags),
  getUniquesForBase: (baseType: string): Promise<string[]> => ipcRenderer.invoke('get-uniques-for-base', baseType),
  getSearchableItems: (): Promise<import('@shared/types').SearchableItem[]> =>
    ipcRenderer.invoke('get-searchable-items'),
  getDivCardTiers: (): Promise<{
    tierStyles: Record<string, { border: string; bg: string; text: string }>
    cardTiers: Record<string, string>
    hiddenCards: Record<string, boolean>
  }> => ipcRenderer.invoke('get-div-card-tiers'),
  batchLookupDivCardPrices: (
    cardNames: string[],
    league: string,
  ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> =>
    ipcRenderer.invoke('batch-lookup-div-card-prices', cardNames, league),
  batchLookupScryingOrbPrices: (
    areas: string[],
    league: string,
  ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> =>
    ipcRenderer.invoke(IPC_CHANNELS.PRICES.BATCH_LOOKUP_SCRYING_ORB, areas, league),
  batchLookupPrices: (
    baseTypes: string[],
    league: string,
    uniqueTier?: boolean,
  ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> =>
    ipcRenderer.invoke('batch-lookup-prices', baseTypes, league, uniqueTier),
  batchLookupRefPrices: (
    refs: Array<{ name: string; baseType?: string }>,
    league: string,
  ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> =>
    ipcRenderer.invoke('batch-lookup-ref-prices', refs, league),
  getBeastPrices: (
    force?: boolean,
  ): Promise<{
    lines: Array<{
      name: string
      chaosValue: number
      divineValue?: number
      listingCount: number
      graph?: (number | null)[]
    }>
    league: string
    updatedAt: number | null
    error?: string
  }> => ipcRenderer.invoke('get-beast-prices', force),
  sisterOpenPriceCheck: (ref: {
    name: string
    baseType?: string
    category: 'base' | 'unique' | 'divination' | 'gem' | 'beast'
    /** Open a unique unidentified (reward drops arrive unid, #693). */
    unidentified?: boolean
  }): Promise<void> => ipcRenderer.invoke('sister-open-price-check', ref),
  moveItemTier: (
    baseType: string,
    fromBlockIndex: number,
    toBlockIndex: number,
    itemJson: string,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('move-item-tier', baseType, fromBlockIndex, toBlockIndex, itemJson),
  removeItemFromTier: (
    baseType: string,
    blockIndex: number,
    itemJson: string,
  ): Promise<{ ok: boolean; error?: string; removedFrom?: string[]; skipped?: { tier: string; reason: string }[] }> =>
    ipcRenderer.invoke('remove-item-from-tier', baseType, blockIndex, itemJson),
  hideItem: (
    baseType: string,
    itemJson: string,
    maxStack?: number,
  ): Promise<{ ok: boolean; error?: string; hiddenIn?: string; removedFrom?: string[] }> =>
    ipcRenderer.invoke('hide-item', baseType, itemJson, maxStack),
  previewFallThrough: (blockIndex: number, itemJson: string): Promise<RemovalPreview> =>
    ipcRenderer.invoke('preview-fall-through', blockIndex, itemJson),
  batchMoveItemTier: (
    baseTypes: string[],
    fromBlockIndex: number,
    toBlockIndex: number,
    itemJson: string,
  ): Promise<{ ok: boolean; error?: string; moved?: number; stranded?: string[] }> =>
    ipcRenderer.invoke('batch-move-item-tier', baseTypes, fromBlockIndex, toBlockIndex, itemJson),
  updateStackThresholds: (
    oldBoundary: number,
    newBoundary: number,
    itemJson: string,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('update-stack-thresholds', oldBoundary, newBoundary, itemJson),
  addStackSize: (size: number, lookTier: string, itemJson: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('add-stack-size', size, lookTier, itemJson),
  hideSmallStacks: (limit: number, itemJson: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('hide-small-stacks', limit, itemJson),
  setStackLook: (blockIndex: number, lookTier: string, itemJson: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('set-stack-look', blockIndex, lookTier, itemJson),
  removeStackSize: (blockIndex: number, itemJson: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('remove-stack-size', blockIndex, itemJson),
  updateQualityThresholds: (
    oldBoundary: number,
    newBoundary: number,
    itemJson: string,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('update-quality-thresholds', oldBoundary, newBoundary, itemJson),
  updateStrandThresholds: (
    oldBoundary: number,
    newBoundary: number,
    itemJson: string,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('update-strand-thresholds', oldBoundary, newBoundary, itemJson),

  // History / undo
  getHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('get-history'),
  undoEdit: (itemJson?: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('undo-edit', itemJson),

  // Filter versions
  listVersions: (): Promise<FilterVersion[]> => ipcRenderer.invoke('list-versions'),
  createCheckpoint: (label?: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('create-checkpoint', label),
  restoreVersion: (filename: string, itemJson?: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('restore-version', filename, itemJson),
  deleteVersion: (filename: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('delete-version', filename),

  // App window
  setAppWindowMode: (mode: 'onboarding' | 'settings'): void => ipcRenderer.send('app-window-mode', mode),

  // Dev tools
  openDevTools: (): void => ipcRenderer.send('open-devtools'),
  reportRendererError: (payload: RendererDiagnosticPayload): void =>
    ipcRenderer.send('diagnostics:renderer-error', payload),
  createBugReport: (): Promise<BugReportResult> => ipcRenderer.invoke('diagnostics:create-report'),
  showBugReport: (reportPath: string): Promise<void> => ipcRenderer.invoke('diagnostics:show-report', reportPath),
  getDebugLog: (): Promise<string> => ipcRenderer.invoke('diagnostics:get-log'),
  openLogFolder: (): Promise<void> => ipcRenderer.invoke('diagnostics:open-log-folder'),
  onDevDiagnosticError: (cb: (payload: RendererDiagnosticPayload) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: RendererDiagnosticPayload): void => cb(payload)
    ipcRenderer.on('diagnostics:dev-error', handler)
    return () => ipcRenderer.removeListener('diagnostics:dev-error', handler)
  },

  // Overlay control
  closeOverlay: (): void => ipcRenderer.send('close-overlay'),
  getOverlayState: (): Promise<{
    poeVersion: 1 | 2
    gameBounds: { gameWidth: number; gameHeight: number; sidebarWidth: number } | null
  }> => ipcRenderer.invoke('get-overlay-state'),
  getIconCache: (): Promise<Record<string, string>> => ipcRenderer.invoke('get-icon-cache'),
  onIconCacheUpdated: (cb: (added: Record<string, string>) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, added: Record<string, string>): void => cb(added)
    ipcRenderer.on('icon-cache-updated', handler)
    return () => ipcRenderer.removeListener('icon-cache-updated', handler)
  },
  reportPanelRect: (
    rects:
      | { left: number; top: number; width: number; height: number }
      | Array<{ left: number; top: number; width: number; height: number }>,
  ): void => ipcRenderer.send('report-panel-rect', rects),
  lockInteractive: (): void => ipcRenderer.send('lock-interactive'),
  unlockInteractive: (): void => ipcRenderer.send('unlock-interactive'),
  suspendHotkeys: (): void => ipcRenderer.send('suspend-hotkeys'),
  resumeHotkeys: (): void => ipcRenderer.send('resume-hotkeys'),
  suspendInputHook: (): Promise<void> => ipcRenderer.invoke('screen-pick:suspend-hook'),
  resumeInputHook: (): Promise<void> => ipcRenderer.invoke('screen-pick:resume-hook'),
  setOverlayInputFocused: (focused: boolean): void => ipcRenderer.send('overlay-input-focused', focused),
  reportRegex: (regex: string): void => ipcRenderer.send('report-regex', regex),
  refreshPrices: (): Promise<void> => ipcRenderer.invoke('refresh-prices'),
  recordPrefObservation: (
    sessionId: number,
    chips: Array<{ id: string; type: string; enabled: boolean; base?: boolean }>,
  ): void => ipcRenderer.send('record-pref-observation', sessionId, chips),
  resetLearning: (scope: 'all' | { rarity: string; itemClass: string }): Promise<void> =>
    ipcRenderer.invoke('reset-learning', scope),
  getPriceCheckOverrides: (sessionId: number): Promise<ItemOverrides> =>
    ipcRenderer.invoke('get-price-check-overrides', sessionId),
  setPriceCheckOverride: (
    sessionId: number,
    scope: OverrideScopeKind,
    target: OverrideTarget,
    enabled: boolean,
    text: string,
  ): Promise<ItemOverrides> => ipcRenderer.invoke('set-price-check-override', sessionId, scope, target, enabled, text),
  clearPriceCheckOverride: (
    sessionId: number,
    scope: OverrideScopeKind,
    target: OverrideTarget,
  ): Promise<ItemOverrides> => ipcRenderer.invoke('clear-price-check-override', sessionId, scope, target),
  forgetLearnedPreference: (sessionId: number, chipId: string): void =>
    ipcRenderer.send('forget-learned-preference', sessionId, chipId),
  listPriceCheckOverrides: (): Promise<OverrideListEntry[]> => ipcRenderer.invoke('list-price-check-overrides'),
  updatePriceCheckOverride: (entry: ListedOverride): Promise<OverrideListEntry[]> =>
    ipcRenderer.invoke('update-price-check-override', entry),
  removePriceCheckOverrides: (entries: ListedOverride[]): Promise<OverrideListEntry[]> =>
    ipcRenderer.invoke('remove-price-check-overrides', entries),

  // Regex presets
  getRegexPresets: (): Promise<import('@shared/types').RegexPreset[]> => ipcRenderer.invoke('get-regex-presets'),
  saveRegexPreset: (preset: import('@shared/types').RegexPreset): Promise<import('@shared/types').RegexPreset[]> =>
    ipcRenderer.invoke('save-regex-preset', preset),
  deleteRegexPreset: (id: string): Promise<import('@shared/types').RegexPreset[]> =>
    ipcRenderer.invoke('delete-regex-preset', id),
  reorderRegexPresets: (ids: string[]): Promise<import('@shared/types').RegexPreset[]> =>
    ipcRenderer.invoke('reorder-regex-presets', ids),
  regexRemoteApply: (presetId: string): void => ipcRenderer.send('regex-remote:apply', presetId),
  closeRegexRemote: (): void => ipcRenderer.send('regex-remote:close'),
  regexRemoteHandFocus: (): void => ipcRenderer.send('regex-remote:hand-focus'),
  regexRemoteContentHeight: (px: number): void => ipcRenderer.send('regex-remote:content-height', px),
  resetRegexRemotePositions: (): void => ipcRenderer.send('regex-remote:reset-positions'),
  regexRemoteMountState: (): Promise<boolean> => ipcRenderer.invoke('regex-remote:mount-state'),
  onRegexRemoteMountChanged: (cb: (flush: boolean) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, flush: boolean): void => cb(flush)
    ipcRenderer.on('regex-remote:mount-changed', handler)
    return () => ipcRenderer.removeListener('regex-remote:mount-changed', handler)
  },

  // Cheat sheets
  addCheatSheetFromFile: (categoryId: string): Promise<Array<{ id: string; ext: string }>> =>
    ipcRenderer.invoke('cheat-sheet:add-from-file', categoryId),
  addCheatSheetFromUrl: (categoryId: string, url: string): Promise<{ id: string; ext: string }> =>
    ipcRenderer.invoke('cheat-sheet:add-from-url', categoryId, url),
  removeCheatSheet: (categoryId: string, sheetId: string, ext: string): Promise<void> =>
    ipcRenderer.invoke('cheat-sheet:remove', categoryId, sheetId, ext),
  removeCheatSheetCategory: (categoryId: string): Promise<void> =>
    ipcRenderer.invoke('cheat-sheet:remove-category', categoryId),
  listCheatSheetPrefabs: (): Promise<
    Array<{
      slug: string
      name: string
      imageCount: number
      poeVersion?: 1 | 2
      group?: 'leveling-complete' | 'leveling-simple'
    }>
  > => ipcRenderer.invoke('cheat-sheet:list-prefabs'),
  importCheatSheetPrefab: (
    slug: string,
  ): Promise<{ categoryId: string; sheets: Array<{ id: string; ext: string; areaCodes?: string[] }> }> =>
    ipcRenderer.invoke('cheat-sheet:import-prefab', slug),
  pinnedZoneSetVisible: (visible: boolean): void => ipcRenderer.send('pinned-zone:set-visible', visible),
  pinnedZoneSetContentHeight: (height: number): void => ipcRenderer.send('pinned-zone:set-content-height', height),
  closeCheatSheets: (): void => ipcRenderer.send('cheat-sheet:close'),
  minimizeCheatSheets: (): void => ipcRenderer.send('cheat-sheet:minimize'),
  restoreCheatSheets: (): void => ipcRenderer.send('cheat-sheet:restore'),
  openSettingsTab: (tab: string): void => ipcRenderer.send('open-settings-tab', tab),
  showCheatSheetPreview: (src: string): void => ipcRenderer.send('cheat-sheet-preview:show', src),
  hideCheatSheetPreview: (): void => ipcRenderer.send('cheat-sheet-preview:hide'),
  onCheatSheetFocusCategory: (cb: (categoryId: string | undefined) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, categoryId: string | undefined): void => cb(categoryId)
    ipcRenderer.on('cheat-sheet:focus-category', handler)
    return () => ipcRenderer.removeListener('cheat-sheet:focus-category', handler)
  },
  onSecondaryOverlaySnapGhost: (
    cb: (
      rect: { x: number; y: number; width: number; height: number; edges?: { left: boolean; right: boolean } } | null,
    ) => void,
  ): (() => void) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      rect: { x: number; y: number; width: number; height: number; edges?: { left: boolean; right: boolean } } | null,
    ): void => cb(rect)
    ipcRenderer.on('secondary-overlay-canvas:snap-ghost', handler)
    return () => ipcRenderer.removeListener('secondary-overlay-canvas:snap-ghost', handler)
  },
  // Secondary-overlay pin (Esc exemption). Sender-resolved in main.
  getOverlayPinned: (): Promise<boolean> => ipcRenderer.invoke('secondary-overlay:get-pinned'),
  setOverlayPinned: (pinned: boolean): void => ipcRenderer.send('secondary-overlay:set-pinned', pinned),
  onCheatSheetPreview: (cb: (state: { src: string | null }) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, state: { src: string | null }): void => cb(state)
    ipcRenderer.on('cheat-sheet-preview:render', handler)
    return () => ipcRenderer.removeListener('cheat-sheet-preview:render', handler)
  },

  // Event subscriptions
  onOverlayData: (cb: (data: OverlayData, view?: ItemView) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: OverlayData, view?: ItemView): void => cb(data, view)
    ipcRenderer.on('overlay-data', handler)
    return () => ipcRenderer.removeListener('overlay-data', handler)
  },
  onCursorSide: (cb: (side: 'left' | 'right') => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, side: 'left' | 'right'): void => cb(side)
    ipcRenderer.on('cursor-side', handler)
    return () => ipcRenderer.removeListener('cursor-side', handler)
  },
  onNoFilterLoaded: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('no-filter-loaded', handler)
    return () => ipcRenderer.removeListener('no-filter-loaded', handler)
  },
  onNoItemInClipboard: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('no-item-in-clipboard', handler)
    return () => ipcRenderer.removeListener('no-item-in-clipboard', handler)
  },
  onOpenSettings: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('open-settings', handler)
    return () => ipcRenderer.removeListener('open-settings', handler)
  },
  onOpenView: (cb: (view: string, tab?: string) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, view: string, tab?: string): void => cb(view, tab)
    ipcRenderer.on('open-view', handler)
    return () => ipcRenderer.removeListener('open-view', handler)
  },
  onOverlayHide: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('overlay-hide', handler)
    return () => ipcRenderer.removeListener('overlay-hide', handler)
  },
  reportOverlayHide: (stage: 'received' | 'painted'): void => ipcRenderer.send('overlay-hide-progress', stage),
  onOverlayShow: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('overlay-show', handler)
    return () => ipcRenderer.removeListener('overlay-show', handler)
  },
  /** Whether the user can see the overlay. Unlike hide and show, an alt-tab changes it too. */
  onOverlayOnScreen: (cb: (onScreen: boolean) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, onScreen: boolean): void => cb(onScreen)
    ipcRenderer.on(IPC_CHANNELS.OVERLAY.ON_SCREEN_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.OVERLAY.ON_SCREEN_EVENT, handler)
  },
  /** The pointer left the overlay's panel. The page's own leave event can get lost then. */
  onOverlayPointerLeft: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on(IPC_CHANNELS.OVERLAY.POINTER_LEFT_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.OVERLAY.POINTER_LEFT_EVENT, handler)
  },
  onSettingUpdated: (cb: (key: string, value: unknown) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, key: string, value: unknown): void => cb(key, value)
    ipcRenderer.on('setting-updated', handler)
    return () => ipcRenderer.removeListener('setting-updated', handler)
  },
  onLeagueUpdated: (cb: (league: string) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, league: string): void => cb(league)
    ipcRenderer.on('league-updated', handler)
    return () => ipcRenderer.removeListener('league-updated', handler)
  },
  onSkipAnimation: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('skip-animation', handler)
    return () => ipcRenderer.removeListener('skip-animation', handler)
  },
  onPoeVersion: (cb: (version: 1 | 2) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, version: 1 | 2): void => cb(version)
    ipcRenderer.on('poe-version', handler)
    return () => ipcRenderer.removeListener('poe-version', handler)
  },
  onZoneChanged: (cb: (zone: Zone | null) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, zone: Zone | null): void => cb(zone)
    ipcRenderer.on('zone-changed', handler)
    return () => ipcRenderer.removeListener('zone-changed', handler)
  },
  onLogLine: (cb: (line: string) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, line: string): void => cb(line)
    ipcRenderer.send('client-log:subscribe')
    ipcRenderer.on('client-log:line', handler)
    return () => {
      ipcRenderer.removeListener('client-log:line', handler)
      ipcRenderer.send('client-log:unsubscribe')
    }
  },
  getRecentLogLines: (count?: number): Promise<string[]> => ipcRenderer.invoke('client-log:recent-lines', count),
  getCurrentZone: (): Promise<Zone | null> => ipcRenderer.invoke('client-log:current-zone'),
  gameConfigRead: (): Promise<{ content: string; path: string }> => ipcRenderer.invoke('plugins:game-config-read'),
  gameConfigWrite: (content: string): Promise<{ backupPath: string | null }> =>
    ipcRenderer.invoke('plugins:game-config-write', content),
  onGameConfigChange: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.send('plugins:game-config-watch')
    ipcRenderer.on('plugins:game-config-changed', handler)
    return () => {
      ipcRenderer.removeListener('plugins:game-config-changed', handler)
      ipcRenderer.send('plugins:game-config-unwatch')
    }
  },
  pluginFilterRead: (): Promise<{ content: string; path: string; revision: string } | null> =>
    ipcRenderer.invoke('plugins:filter-read'),
  pluginFilterMoveBaseTypes: (
    pluginId: string,
    req: import('../plugin-sdk/src/types').FilterMoveRequest,
  ): Promise<import('../plugin-sdk/src/types').FilterMoveResult> =>
    ipcRenderer.invoke('plugins:filter-move-basetypes', pluginId, req),
  onPluginFilterChange: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.send('plugins:filter-watch')
    ipcRenderer.on('plugins:filter-changed', handler)
    return () => {
      ipcRenderer.removeListener('plugins:filter-changed', handler)
      ipcRenderer.send('plugins:filter-unwatch')
    }
  },
  onPluginAppEvent: (cb: (event: import('../plugin-sdk/src/types').AppEvent) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, event: import('../plugin-sdk/src/types').AppEvent): void => cb(event)
    ipcRenderer.send('plugins:app-events-watch')
    ipcRenderer.on('plugins:app-event', handler)
    let on = true
    return () => {
      // The host counts handlers, and a plugin may call this more than once.
      if (!on) return
      on = false
      ipcRenderer.removeListener('plugins:app-event', handler)
      ipcRenderer.send('plugins:app-events-unwatch')
    }
  },
  pricesGet: (opts?: {
    category?: string
  }): Promise<{ prices: import('@shared/types').PriceEntry[]; updatedAt: number | null }> =>
    ipcRenderer.invoke('plugins:prices-get', opts),
  pricesRefresh: (): Promise<void> => ipcRenderer.invoke('plugins:prices-refresh'),
  pricesGetSkill: (
    name: string,
    level: number,
  ): Promise<(import('@shared/types').PriceEntry & { sampleSize: number; updatedAt: number }) | null> =>
    ipcRenderer.invoke('plugins:skill-price', name, level),
  onPricesChange: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.send('plugins:prices-watch')
    ipcRenderer.on('plugins:prices-changed', handler)
    return () => {
      ipcRenderer.removeListener('plugins:prices-changed', handler)
      ipcRenderer.send('plugins:prices-unwatch')
    }
  },
  onOverlayDetach: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('overlay-detach', handler)
    return () => ipcRenderer.removeListener('overlay-detach', handler)
  },
  onOverlayReattach: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('overlay-reattach', handler)
    return () => ipcRenderer.removeListener('overlay-reattach', handler)
  },
  onPriceCheckOpen: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on(IPC_CHANNELS.OVERLAY.PRICE_CHECK_OPEN_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.OVERLAY.PRICE_CHECK_OPEN_EVENT, handler)
  },
  onGameSwitchPrompt: (cb: (target: 1 | 2) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, target: 1 | 2): void => cb(target)
    ipcRenderer.on('game-switch-prompt', handler)
    return () => ipcRenderer.removeListener('game-switch-prompt', handler)
  },
  respondGameSwitch: (choice: 'restart' | 'cancel'): void => {
    ipcRenderer.send('game-switch-response', choice)
  },
  /** Full app relaunch. Used by the Developer settings "Restart Scalpel"
   *  button so plugin authors can pick up freshly-built plugin code without
   *  closing + reopening the app by hand. No-op in dev builds (see main). */
  restartApp: (): void => {
    ipcRenderer.send('app-restart')
  },
  onPriceCheck: (
    cb: (data: {
      hover?: import('@shared/types').PriceHover
      item: import('@shared/types').PoeItem
      priceInfo?: import('@shared/types').PriceInfo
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
    }) => void,
  ): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: Parameters<typeof cb>[0]): void => cb(data)
    ipcRenderer.on(IPC_CHANNELS.OVERLAY.PRICE_CHECK_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.OVERLAY.PRICE_CHECK_EVENT, handler)
  },
  tradeSearch: (
    item: {
      name: string
      baseType: string
      itemClass: string
      rarity: string
      armour?: number
      evasion?: number
      energyShield?: number
      ward?: number
      block?: number
      vaalGem?: boolean
    },
    statFilters: Array<{
      id: string
      text: string
      value: number | null
      min: number | null
      max: number | null
      enabled: boolean
      type: string
    }>,
    searchOptions?: { listedTime?: string; priceOption?: string; statusOption?: string },
  ): Promise<{
    total: number
    listings: Array<{
      id: string
      price: { amount: number; currency: string } | null
      account: string
      characterName?: string
      online: boolean
      instantBuyout: boolean
      icon?: string
      indexed?: string
      itemData?: { name?: string; baseType?: string; explicitMods?: string[]; implicitMods?: string[]; ilvl?: number }
    }>
    queryId: string
    remainingIds: string[]
    loginRequiredPseudoIds?: string[]
    loginRequiredMercenaryIds?: string[]
    sentFilterIndexes?: number[]
  }> => ipcRenderer.invoke('trade-search', item, statFilters, searchOptions),
  bulkExchange: (
    itemName: string,
    baseType: string,
    haveId?: string,
    zanaMemory?: boolean,
  ): Promise<{
    total: number
    listings: Array<{
      id: string
      account: string
      characterName?: string
      online: boolean
      stock: number
      pay: { amount: number; currency: string }
      get: { amount: number; currency: string }
      ratio: number
      whisper?: string
    }>
    queryId: string
  }> => ipcRenderer.invoke('bulk-exchange', itemName, baseType, haveId, zanaMemory),
  checkBulkItem: (
    itemName: string,
    baseType: string,
    itemClass: string,
    rarity?: string,
    zanaMemory?: boolean,
  ): Promise<boolean> => ipcRenderer.invoke('check-bulk-item', itemName, baseType, itemClass, rarity, zanaMemory),
  exchangeDetails: (name: string): Promise<import('@shared/contracts/exchange').ExchangeDetails | null> =>
    ipcRenderer.invoke('exchange-details', name),
  uniqueTracker: (
    query: import('@shared/contracts/unique-tracker').UniqueTrackerQuery,
  ): Promise<import('@shared/contracts/unique-tracker').UniqueTrackerDetails | null> =>
    ipcRenderer.invoke('unique-tracker', query),
  ninjaUniqueUrl: (query: import('@shared/contracts/unique-tracker').UniqueTrackerQuery): Promise<string | null> =>
    ipcRenderer.invoke('ninja-unique-url', query),
  mapRegexTrade: (params: {
    tier: number
    avoidTexts: string[]
    wantTexts: string[]
    wantMode: 'any' | 'all'
    qualifiers: Record<string, number>
    nightmare: boolean
    originator: boolean
    corrupted8mod: boolean
  }): Promise<{
    total: number
    listings: Array<{
      id: string
      price: { amount: number; currency: string } | null
      account: string
      characterName?: string
      online: boolean
      instantBuyout: boolean
      icon?: string
      indexed?: string
      itemData?: {
        name?: string
        baseType?: string
        rarity?: string
        explicitMods?: string[]
        implicitMods?: string[]
        ilvl?: number
        mapProperties?: Array<{ name: string; value: string }>
      }
    }>
    queryId: string
    league: string
    remainingIds: string[]
  }> => ipcRenderer.invoke('map-regex-trade', params),
  waystoneRegexTrade: (params: {
    tier: number
    avoidMods: RegexTradeMod[]
    wantMods: RegexTradeMod[]
    wantMode: 'any' | 'all'
    qualifiers: {
      corrupted: boolean
      uncorrupted: boolean
      delirious: boolean
      anyPack: boolean
      rarity: { normal: boolean; magic: boolean; rare: boolean }
      revives: { min: number; max: number }
    }
    quantities: {
      packSize: number | null
      monsterEffectiveness: number | null
      monsterRarity: number | null
      itemRarity: number | null
      dropChance: number | null
    }
  }): Promise<{
    total: number
    listings: Array<{
      id: string
      price: { amount: number; currency: string } | null
      account: string
      characterName?: string
      online: boolean
      instantBuyout: boolean
      icon?: string
      indexed?: string
      itemData?: {
        name?: string
        baseType?: string
        rarity?: string
        explicitMods?: string[]
        implicitMods?: string[]
        ilvl?: number
        mapProperties?: Array<{ name: string; value: string }>
      }
    }>
    queryId: string
    league: string
    remainingIds: string[]
  }> => ipcRenderer.invoke('waystone-regex-trade', params),
  tabletRegexTrade: (params: {
    wantMods: RegexTradeMod[]
    wantMode: 'any' | 'all'
    rarity: { normal: boolean; magic: boolean; rare: boolean }
    typeFlags: Record<string, boolean>
    uses: { enabled: boolean; value: number }
  }): Promise<{
    total: number
    listings: Array<{
      id: string
      price: { amount: number; currency: string } | null
      account: string
      characterName?: string
      online: boolean
      instantBuyout: boolean
      icon?: string
      indexed?: string
      itemData?: {
        name?: string
        baseType?: string
        rarity?: string
        explicitMods?: string[]
        implicitMods?: string[]
        ilvl?: number
        mapProperties?: Array<{ name: string; value: string }>
      }
    }>
    queryId: string
    league: string
    remainingIds: string[]
  }> => ipcRenderer.invoke('tablet-regex-trade', params),
  fetchMoreListings: (
    queryId: string,
    ids: string[],
    mapSearch?: boolean,
  ): Promise<{
    listings: Array<{
      id: string
      price: { amount: number; currency: string } | null
      account: string
      characterName?: string
      online: boolean
      instantBuyout: boolean
      icon?: string
      indexed?: string
      itemData?: {
        name?: string
        baseType?: string
        rarity?: string
        explicitMods?: string[]
        implicitMods?: string[]
        ilvl?: number
        mapProperties?: Array<{ name: string; value: string }>
      }
    }>
    remainingIds: string[]
  }> => ipcRenderer.invoke('fetch-more-listings', queryId, ids, mapSearch),
  visitHideout: (queryId: string, listingId: string, league: string): Promise<TradeActionResult> =>
    ipcRenderer.invoke('visit-hideout', queryId, listingId, league),
  whisperSeller: (queryId: string, listingId: string, league: string): Promise<TradeActionResult> =>
    ipcRenderer.invoke('whisper-seller', queryId, listingId, league),
  poeLogin: (): Promise<void> => ipcRenderer.invoke('poe-login'),
  poeCheckAuth: (): Promise<AuthResult> => ipcRenderer.invoke('poe-check-auth'),
  poeLogout: (): Promise<void> => ipcRenderer.invoke('poe-logout'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('open-external', url),
  onGameBounds: (
    cb: (bounds: { gameWidth: number; gameHeight: number; sidebarWidth: number }) => void,
  ): (() => void) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      bounds: { gameWidth: number; gameHeight: number; sidebarWidth: number },
    ): void => cb(bounds)
    ipcRenderer.on('game-bounds', handler)
    return () => ipcRenderer.removeListener('game-bounds', handler)
  },

  onElevationHint: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('elevation-hint', handler)
    return () => ipcRenderer.removeListener('elevation-hint', handler)
  },

  onRateLimit: (
    cb: (state: { tiers: Array<{ used: number; max: number; window: number; penalty: number }> }) => void,
  ): (() => void) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      state: { tiers: Array<{ used: number; max: number; window: number; penalty: number }> },
    ): void => cb(state)
    ipcRenderer.on('rate-limit', handler)
    return () => ipcRenderer.removeListener('rate-limit', handler)
  },

  /** Fired when the trade API returns 429 with a retry-after. Payload is the
   *  absolute epoch ms when the penalty ends, so the renderer doesn't have to
   *  track request-time skew. Used by the Greg banner to count down. */
  onTradePenalty: (cb: (until: number) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, until: number): void => cb(until)
    ipcRenderer.on('trade-penalty', handler)
    return () => ipcRenderer.removeListener('trade-penalty', handler)
  },

  // Online filter sync
  checkForOnlineUpdate: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('check-online-update'),
  getOnlineSyncStatus: (): Promise<FilterSyncStatus> => ipcRenderer.invoke('online-sync-status'),
  onOnlineSyncState: (cb: (status: FilterSyncStatus) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, status: FilterSyncStatus): void => cb(status)
    ipcRenderer.on('online-sync-state', handler)
    return () => ipcRenderer.removeListener('online-sync-state', handler)
  },
  getFilterResetAvailability: (): Promise<{ canReset: boolean }> => ipcRenderer.invoke('filter-reset-availability'),
  resetFilterToOnline: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('reset-filter-to-online'),
  getFilterChanges: (): Promise<FilterChange[]> => ipcRenderer.invoke('get-filter-changes'),
  quickUpdateFilter: (): Promise<{
    ok: boolean
    error?: string
    stats?: {
      unchanged: number
      upstreamOnly: number
      userOnly: number
      bothChanged: number
      added: number
      removed: number
    }
    conflicts?: Array<{ description: string; actionType: string }>
    unresolved?: string[]
  }> => ipcRenderer.invoke('quick-update-filter'),
  mergeOnlineFilter: (
    onlineFilterName: string,
    onlinePath: string,
    localPath: string,
  ): Promise<{
    ok: boolean
    error?: string
    conflicts?: Array<{ description: string; actionType: string }>
    stats?: {
      unchanged: number
      upstreamOnly: number
      userOnly: number
      bothChanged: number
      added: number
      removed: number
    }
  }> => ipcRenderer.invoke('merge-online-filter', onlineFilterName, onlinePath, localPath),
  onOnlineFilterChanged: (cb: (changed: { path: string; name: string }[]) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, changed: { path: string; name: string }[]): void => cb(changed)
    ipcRenderer.on('online-filter-changed', handler)
    return () => ipcRenderer.removeListener('online-filter-changed', handler)
  },
  onFilterChanged: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('filter-changed', handler)
    return () => ipcRenderer.removeListener('filter-changed', handler)
  },

  // Auto-update
  downloadUpdate: (): Promise<void> => ipcRenderer.invoke('download-update'),
  installUpdate: (): Promise<void> => ipcRenderer.invoke('install-update'),
  getUpdateState: (): Promise<{
    updateVersion: string | null
    updateReady: boolean
    brickedRelease: { version: string; message: string | null } | null
  }> => ipcRenderer.invoke('get-update-state'),
  saveOverlayState: (state: Record<string, unknown>): void => ipcRenderer.send('save-overlay-state', state),
  onUpdateAvailable: (cb: (version: string) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, version: string): void => cb(version)
    ipcRenderer.on('update-available', handler)
    return () => ipcRenderer.removeListener('update-available', handler)
  },
  onUpdateDownloadProgress: (cb: (percent: number) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, percent: number): void => cb(percent)
    ipcRenderer.on('update-download-progress', handler)
    return () => ipcRenderer.removeListener('update-download-progress', handler)
  },
  onUpdateDownloaded: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('update-downloaded', handler)
    return () => ipcRenderer.removeListener('update-downloaded', handler)
  },
  /** Dev-only: inject a fake "update available" banner so you can test the
   *  channel-switch rescind flow without a real GitHub release. No-op in production.
   *  Pass a version to override the default sentinel from the main-process handler. */
  devFakeUpdate: (version?: string): Promise<void> => ipcRenderer.invoke('dev-fake-update', version),
  onUpdateRescinded: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('update-rescinded', handler)
    return () => ipcRenderer.removeListener('update-rescinded', handler)
  },
  onUpdateApplied: (cb: (version: string, state: Record<string, unknown> | null) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, version: string, state: Record<string, unknown> | null): void =>
      cb(version, state)
    ipcRenderer.on('update-applied', handler)
    return () => ipcRenderer.removeListener('update-applied', handler)
  },
  onBrickedRelease: (cb: (info: { version: string; message: string | null }) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, info: { version: string; message: string | null }): void => cb(info)
    ipcRenderer.on('bricked-release', handler)
    return () => ipcRenderer.removeListener('bricked-release', handler)
  },

  // Clipboard (system, not whiteboard-specific). Image reads go through main
  // because `navigator.clipboard.read()` in the renderer needs a permission
  // grant Scalpel doesn't issue.
  clipboardReadImage: (): Promise<{ src: string } | null> => ipcRenderer.invoke('clipboard:read-image'),

  // Whiteboard
  whiteboard: {
    requestClose: (): void => ipcRenderer.send('whiteboard:request-close'),
    setMode: (mode: 'edit' | 'play'): void => ipcRenderer.send('whiteboard:set-mode', mode),
    reportToolbarRects: (rects: Array<{ left: number; top: number; width: number; height: number }>): void =>
      ipcRenderer.send('report-panel-rect', rects),
    clearToolbarRect: (): void => ipcRenderer.send('clear-panel-rect'),
    load: (version: 1 | 2, gameSize: { w: number; h: number }): Promise<BoardLibrary> =>
      ipcRenderer.invoke('whiteboard:load', version, gameSize),
    saveActive: (version: 1 | 2, state: BoardState): void => ipcRenderer.send('whiteboard:save-active', version, state),
    saveAsSnapshot: (version: 1 | 2, name: string, state: BoardState): Promise<{ id: string }> =>
      ipcRenderer.invoke('whiteboard:save-as-snapshot', version, { name, state }),
    deleteSnapshot: (version: 1 | 2, id: string): Promise<BoardSnapshot[]> =>
      ipcRenderer.invoke('whiteboard:delete-snapshot', version, { id }),
    renameSnapshot: (version: 1 | 2, id: string, name: string): Promise<BoardSnapshot[]> =>
      ipcRenderer.invoke('whiteboard:rename-snapshot', version, { id, name }),
    onPleaseFlush: (cb: () => void): (() => void) => {
      const handler = (): void => cb()
      ipcRenderer.on('whiteboard:please-flush', handler)
      return () => ipcRenderer.removeListener('whiteboard:please-flush', handler)
    },
    onShown: (cb: () => void): (() => void) => {
      const handler = (): void => cb()
      ipcRenderer.on('whiteboard:shown', handler)
      return () => ipcRenderer.removeListener('whiteboard:shown', handler)
    },
    onHidden: (cb: () => void): (() => void) => {
      const handler = (): void => cb()
      ipcRenderer.on('whiteboard:hidden', handler)
      return () => ipcRenderer.removeListener('whiteboard:hidden', handler)
    },
    /** Ask main to re-fire `whiteboard:shown` if the window is currently
     *  visible. Lets a late-mounting renderer (e.g. the Toolbar, which only
     *  mounts after an async version probe) pull the show event when it
     *  missed the original push. */
    requestShownState: (): void => ipcRenderer.send('whiteboard:request-shown-state'),
  },
  // Screen capture source resolution for the whiteboard live-mirror feature
  screen: {
    getGameWindowSource: (): Promise<{ sourceId: string; gameSize: { w: number; h: number } } | null> =>
      ipcRenderer.invoke(IPC_CHANNELS.SCREEN.GET_GAME_WINDOW_SOURCE),
    onSourceInvalidated: (cb: () => void): (() => void) => {
      const handler = (): void => cb()
      ipcRenderer.on(IPC_CHANNELS.SCREEN.SOURCE_INVALIDATED_EVENT, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.SCREEN.SOURCE_INVALIDATED_EVENT, handler)
    },
    onSourceMaybeStale: (handler: () => void): (() => void) => {
      ipcRenderer.on(IPC_CHANNELS.SCREEN.SOURCE_MAYBE_STALE_EVENT, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.SCREEN.SOURCE_MAYBE_STALE_EVENT, handler)
    },
  },
  // Radial menu
  onRadialOpen: (cb: (payload: RadialOpenPayload) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: RadialOpenPayload): void => cb(payload)
    ipcRenderer.on(IPC_CHANNELS.RADIAL.OPEN_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.RADIAL.OPEN_EVENT, handler)
  },
  onRadialClose: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on(IPC_CHANNELS.RADIAL.CLOSE_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.RADIAL.CLOSE_EVENT, handler)
  },
  onRadialBackdrop: (cb: (backdrop: RadialBackdropEvent) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, backdrop: RadialBackdropEvent): void => cb(backdrop)
    ipcRenderer.on(IPC_CHANNELS.RADIAL.BACKDROP_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.RADIAL.BACKDROP_EVENT, handler)
  },
  radialPending: (): Promise<RadialPendingState> => ipcRenderer.invoke(IPC_CHANNELS.RADIAL.PENDING),
  radialFire: (sliceId: string): void => ipcRenderer.send(IPC_CHANNELS.RADIAL.FIRE, sliceId),
  radialCancel: (): void => ipcRenderer.send(IPC_CHANNELS.RADIAL.CANCEL),
  radialRecenter: (nonce: number, offset: { x: number; y: number }): void =>
    ipcRenderer.send(IPC_CHANNELS.RADIAL.RECENTER, nonce, offset),
  // Plugins
  listInstalledPlugins: (): Promise<
    Array<{
      manifest: import('../plugin-sdk/src/types').PluginManifest
      entryUrl: string
    }>
  > => ipcRenderer.invoke('plugins:list-installed'),
  listUnpackedPlugins: (): Promise<
    Array<{
      manifest: import('../plugin-sdk/src/types').PluginManifest
      entryUrl: string
      /** Absent when the plugin was side-loaded before source dirs were
       *  tracked - Reload needs it, so the button stays disabled without one. */
      sourceDir?: string
    }>
  > => ipcRenderer.invoke('plugins:list-unpacked'),
  getInstalledPlugin: (
    pluginId: string,
  ): Promise<{ manifest: import('../plugin-sdk/src/types').PluginManifest; entryUrl: string } | null> =>
    ipcRenderer.invoke('plugins:get-installed', pluginId),
  pluginStorageGet: (pluginId: string, key: string): Promise<unknown> =>
    ipcRenderer.invoke('plugins:storage-get', pluginId, key),
  pluginStorageSet: (pluginId: string, key: string, value: unknown): Promise<void> =>
    ipcRenderer.invoke('plugins:storage-set', pluginId, key, value),
  pluginStorageDelete: (pluginId: string, key: string): Promise<void> =>
    ipcRenderer.invoke('plugins:storage-delete', pluginId, key),
  pluginStorageKeys: (pluginId: string): Promise<string[]> => ipcRenderer.invoke('plugins:storage-keys', pluginId),
  pluginRegisterHotkey: (pluginId: string, label: string): Promise<void> =>
    ipcRenderer.invoke('plugins:register-hotkey', pluginId, label),
  pluginListRegisteredHotkeys: (): Promise<Array<{ action: string; pluginId: string; label: string }>> =>
    ipcRenderer.invoke('plugins:list-registered-hotkeys'),
  pluginRegisterTab: (pluginId: string, label: string, icon: string): Promise<void> =>
    ipcRenderer.invoke('plugins:register-tab', pluginId, label, icon),
  pluginUnregisterTab: (pluginId: string): Promise<void> => ipcRenderer.invoke('plugins:unregister-tab', pluginId),
  pluginListRegisteredTabs: (): Promise<Array<{ pluginId: string; label: string; icon: string }>> =>
    ipcRenderer.invoke('plugins:list-registered-tabs'),
  pluginInstallUnpacked: (): Promise<{ ok: true; id: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('plugins:install-unpacked'),
  /** Re-copy an unpacked plugin from the directory it was loaded from and
   *  hot-swap the running instance. The plugin dev loop, without a restart. */
  pluginReloadUnpacked: (pluginId: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('plugins:reload-unpacked', pluginId),
  pluginFetchRegistry: (): Promise<
    { ok: true; snapshot: import('@shared/plugin-registry-types').RegistrySnapshot } | { ok: false; error: string }
  > => ipcRenderer.invoke('plugins:fetch-registry'),
  pluginInstallFromRegistry: (
    entry: import('@shared/plugin-registry-types').RegistryEntry,
  ): Promise<{ ok: true; id: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('plugins:install-from-registry', entry),
  pluginUpdateFromRegistry: (
    entry: import('@shared/plugin-registry-types').RegistryEntry,
  ): Promise<{ ok: true; id: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('plugins:update-from-registry', entry),
  pluginUninstall: (pluginId: string): Promise<{ ok: true } | { ok: false; error: string }> =>
    ipcRenderer.invoke('plugins:uninstall', pluginId),
  pluginUnregisterHotkey: (pluginId: string): Promise<void> =>
    ipcRenderer.invoke('plugins:unregister-hotkey', pluginId),
  onPluginMacro: (handler: (action: string) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, action: string): void => handler(action)
    ipcRenderer.on('plugin-macro', listener)
    return () => ipcRenderer.removeListener('plugin-macro', listener)
  },
  onPluginInstalled: (
    handler: (entry: { manifest: import('../plugin-sdk/src/types').PluginManifest; entryUrl: string }) => void,
  ): (() => void) => {
    const listener = (
      _: Electron.IpcRendererEvent,
      entry: { manifest: import('../plugin-sdk/src/types').PluginManifest; entryUrl: string },
    ): void => handler(entry)
    ipcRenderer.on('plugin-installed', listener)
    return () => ipcRenderer.off('plugin-installed', listener)
  },
  onPluginUpdated: (
    handler: (entry: { manifest: import('../plugin-sdk/src/types').PluginManifest; entryUrl: string }) => void,
  ): (() => void) => {
    const listener = (
      _: Electron.IpcRendererEvent,
      entry: { manifest: import('../plugin-sdk/src/types').PluginManifest; entryUrl: string },
    ): void => handler(entry)
    ipcRenderer.on('plugin-updated', listener)
    return () => ipcRenderer.off('plugin-updated', listener)
  },
  onPluginUninstalled: (handler: (pluginId: string) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, pluginId: string): void => handler(pluginId)
    ipcRenderer.on('plugin-uninstalled', listener)
    return () => ipcRenderer.off('plugin-uninstalled', listener)
  },
  onPluginHotkeysChanged: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('plugin-hotkeys-changed', handler)
    return () => ipcRenderer.removeListener('plugin-hotkeys-changed', handler)
  },
  onPluginTabsChanged: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('plugin-tabs-changed', handler)
    return () => ipcRenderer.removeListener('plugin-tabs-changed', handler)
  },
  onRegexPresetsChanged: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('regex-presets-changed', handler)
    return () => ipcRenderer.removeListener('regex-presets-changed', handler)
  },
  onPluginOverlayInit: (cb: (pluginId: string) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, id: string): void => cb(id)
    ipcRenderer.on('plugin-overlay:init', handler)
    return () => ipcRenderer.removeListener('plugin-overlay:init', handler)
  },
  onPluginOverlayVisibility: (cb: (visible: boolean) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, visible: boolean): void => cb(visible)
    ipcRenderer.on('plugin-overlay:visibility', handler)
    return () => ipcRenderer.removeListener('plugin-overlay:visibility', handler)
  },
  onPluginOverlayEdgeFlush: (cb: (edges: { left: boolean; right: boolean }) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, edges: { left: boolean; right: boolean }): void => cb(edges)
    ipcRenderer.on('plugin-overlay:edge-flush', handler)
    return () => ipcRenderer.removeListener('plugin-overlay:edge-flush', handler)
  },
  pluginTriggerMainHotkey: (opts?: {
    showOverlay?: boolean
    dispatch?: boolean
  }): Promise<import('@shared/types').PoeItem | null> => ipcRenderer.invoke('plugins:trigger-main-hotkey', opts),
  pluginShowOverlay: (): Promise<void> => ipcRenderer.invoke('plugins:show-overlay'),
  pluginRegisterOverlay: (
    pluginId: string,
    opts: {
      title: string
      hotkeyLabel?: string
      defaultSize?: { width: number; height: number }
      defaultPosition?: { fracX: number; fracY: number }
      snapPositions?: { fracX: number; fracY: number }[]
      focusOnOpen?: boolean
      mode?: 'window' | 'annotation'
      dismissOnEscape?: boolean
      dismissOnGameClick?: boolean
    },
  ): Promise<void> => ipcRenderer.invoke('plugins:register-overlay', pluginId, opts),
  pluginOpenOverlay: (pluginId: string): Promise<void> => ipcRenderer.invoke('plugins:open-overlay', pluginId),
  pluginCloseOverlay: (pluginId: string): Promise<void> => ipcRenderer.invoke('plugins:close-overlay', pluginId),
  pluginOverlayVisible: (pluginId: string): Promise<boolean> => ipcRenderer.invoke('plugins:overlay-visible', pluginId),
  pluginCaptureGameWindow: (
    region?: import('../plugin-sdk/src/types').GameRect,
  ): Promise<import('../plugin-sdk/src/types').GameCapture | null> =>
    ipcRenderer.invoke('plugins:capture-game-window', region),
  pluginGetCursorPosition: (): Promise<{ x: number; y: number } | null> =>
    ipcRenderer.invoke('plugins:get-cursor-position'),
  pluginOpenRadialMenu: (
    pluginId: string,
    items: import('../plugin-sdk/src/types').RadialMenuItem[],
  ): Promise<string | null> => ipcRenderer.invoke('plugins:open-radial-menu', pluginId, items),
  pluginMediaGetSession: (): Promise<import('../plugin-sdk/src/types').MediaSession | null> =>
    ipcRenderer.invoke('plugins:media-get'),
  pluginMediaCommand: (command: 'play-pause' | 'next' | 'previous'): void => {
    ipcRenderer.send('plugins:media-command', command)
  },
  onMediaChange: (cb: (session: import('../plugin-sdk/src/types').MediaSession | null) => void): (() => void) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      session: import('../plugin-sdk/src/types').MediaSession | null,
    ): void => cb(session)
    ipcRenderer.send('plugins:media-watch')
    ipcRenderer.on('plugins:media-changed', handler)
    return () => {
      ipcRenderer.removeListener('plugins:media-changed', handler)
      ipcRenderer.send('plugins:media-unwatch')
    }
  },

  // ── Scalpel Stream ─────────────────────────────────────────────────────────
  streamGetOverview: (): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.GET_OVERVIEW),
  streamEnable: (): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.ENABLE),
  streamDisable: (): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.DISABLE),
  streamDeleteProfile: (): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.DELETE_PROFILE),
  streamPairingCode: (): Promise<import('@shared/contracts/stream').PairingCodeResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.PAIRING_CODE),
  streamUpdateSettings: (
    patch: import('@shared/contracts/stream').StreamSettingsPatch,
  ): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.UPDATE_SETTINGS, patch),
  streamPushNow: (): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.PUSH_NOW),
  streamListCharacters: (): Promise<import('@shared/contracts/stream').StreamCharacterOption[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.LIST_CHARACTERS),
  streamClearCapturedGear: (): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.CLEAR_CAPTURED_GEAR),
  streamSetCharacterKey: (key: string | null): Promise<import('@shared/contracts/stream').StreamOverview> =>
    ipcRenderer.invoke(IPC_CHANNELS.STREAM.SET_CHARACTER_KEY, key),
  onStreamOverview: (cb: (overview: import('@shared/contracts/stream').StreamOverview) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, overview: import('@shared/contracts/stream').StreamOverview): void =>
      cb(overview)
    ipcRenderer.on(IPC_CHANNELS.STREAM.OVERVIEW_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.STREAM.OVERVIEW_EVENT, handler)
  },

  // ── Scalpel Trade browser extension link ───────────────────────────────────
  /** The price check behind "Open in Trade", for the extension to show on the trade site. */
  tradeLinkHandoff: (h: import('@shared/trade-link/protocol').Handoff): void =>
    ipcRenderer.send(IPC_CHANNELS.TRADE_LINK.HANDOFF, h),
  liveHitsGetState: (): Promise<import('@shared/contracts/trade-link').LiveHitsState> =>
    ipcRenderer.invoke(IPC_CHANNELS.LIVE_HITS.GET_STATE),
  onLiveHitsState: (cb: (state: import('@shared/contracts/trade-link').LiveHitsState) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, state: import('@shared/contracts/trade-link').LiveHitsState): void =>
      cb(state)
    ipcRenderer.on(IPC_CHANNELS.LIVE_HITS.STATE_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.LIVE_HITS.STATE_EVENT, handler)
  },
  onLiveCards: (cb: (e: import('@shared/contracts/trade-link').LiveCardEvent) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, e: import('@shared/contracts/trade-link').LiveCardEvent): void =>
      cb(e)
    ipcRenderer.on(IPC_CHANNELS.LIVE_HITS.CARDS_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.LIVE_HITS.CARDS_EVENT, handler)
  },
  /** Travel to Hideout or Whisper for this hit. Call it for the user's click only. */
  liveHitAct: (key: string): Promise<TradeActionResult> => ipcRenderer.invoke(IPC_CHANNELS.LIVE_HITS.ACT, key),
  /** Opens the hit's search in the browser. False when it couldn't. */
  liveHitOpen: (key: string): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.LIVE_HITS.OPEN, key),
  /** The user opened the list of hits. */
  liveHitsMarkSeen: (): void => ipcRenderer.send(IPC_CHANNELS.LIVE_HITS.MARK_SEEN),
  /** The live notification window listens for cards now: main sends what it held back. */
  liveNotifyReady: (): void => ipcRenderer.send(IPC_CHANNELS.LIVE_NOTIFY.READY),
  liveNotifySetVisible: (v: boolean): void => ipcRenderer.send(IPC_CHANNELS.LIVE_NOTIFY.SET_VISIBLE, v),
  liveNotifySetContentHeight: (px: number): void => ipcRenderer.send(IPC_CHANNELS.LIVE_NOTIFY.SET_CONTENT_HEIGHT, px),
  /** Gives the keyboard back to the game, if the live notification window has it. */
  liveNotifyHandFocus: (): void => ipcRenderer.send(IPC_CHANNELS.LIVE_NOTIFY.HAND_FOCUS),
  /** The user drags a card: the window follows the pointer until 'end'. */
  liveNotifyDrag: (phase: 'start' | 'move' | 'end'): void => ipcRenderer.send(IPC_CHANNELS.LIVE_NOTIFY.DRAG, phase),
  /** For when the live notification window missed the pointer leaving it. */
  liveNotifyPointerInside: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.LIVE_NOTIFY.POINTER_INSIDE),
  /** The game lost the focus, and the live notification window was hidden with it. */
  onLiveNotifyGameLeft: (cb: () => void): (() => void) => {
    const handler = (): void => cb()
    ipcRenderer.on(IPC_CHANNELS.LIVE_NOTIFY.GAME_LEFT_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.LIVE_NOTIFY.GAME_LEFT_EVENT, handler)
  },
}

contextBridge.exposeInMainWorld('api', api)

// Forward SCALPEL_DEBUG_LOG to the renderer as a boolean global so plugin
// ctx.log() and other renderer-side gated logging can read it without IPC.
contextBridge.exposeInMainWorld('__SCALPEL_DEBUG_LOG', Boolean(process.env.SCALPEL_DEBUG_LOG))

export type Api = typeof api
