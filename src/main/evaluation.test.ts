import type Store from 'electron-store'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '@shared/types'

const { send, showOverlay, readClipboard } = vi.hoisted(() => ({
  send: vi.fn(),
  showOverlay: vi.fn(),
  readClipboard: vi.fn(() => ''),
}))

vi.mock('electron', () => ({ screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920 } }) } }))
vi.mock('@scalpel/platform', () => ({
  platform: () => ({ clipboard: { readText: readClipboard, clear: vi.fn() }, windowTracker: { focusTarget: vi.fn() } }),
}))
const cursor = vi.hoisted(() => vi.fn(() => ({ x: -200, y: 600 })))
vi.mock('./desktop', () => ({
  desktop: {
    getCursorScreenPoint: cursor,
    getGameBounds: () => ({ x: -2560, y: 50, width: 2560, height: 1440 }),
  },
}))
vi.mock('./clipboard-preserve', () => ({ snapshotClipboard: () => () => {} }))
vi.mock('./client-log', () => ({ getCurrentZone: () => null }))
vi.mock('./profiles/profile-settings', () => ({ getProfileBackedSetting: () => 'Standard' }))
const currentFilter = vi.hoisted(() =>
  vi.fn<() => { path: string; blocks: never[] } | null>(() => ({ path: '', blocks: [] })),
)
vi.mock('./filter-state', () => ({ getCurrentFilter: currentFilter }))
vi.mock('./game-state', () => ({ getPoeVersion: () => 1 }))
vi.mock('./hotkeys', () => ({ sendCtrlCToPoE: vi.fn() }))
vi.mock('./overlay', () => ({
  focusGameWindow: vi.fn(),
  getOverlayWindow: () => ({ webContents: { send } }),
  showOverlay,
}))
vi.mock('./trade/advanced-copy', () => ({
  advancedCopyTracker: { shouldProbe: () => false, needsAlt: () => false, recordProbe: (i: unknown) => i },
}))
vi.mock('./trade/clipboard', () => ({
  parseItemText: (text: string) =>
    text ? { name: text, baseType: text, itemClass: '', rarity: 'Normal', stackSize: 0 } : null,
}))
vi.mock('./trade/item-info', () => ({ defensesFromPoeItem: vi.fn(), itemInfoFromPoeItem: vi.fn() }))
vi.mock('./trade/prices', () => ({
  buildUnidCandidates: vi.fn(),
  lookupItemPrice: vi.fn(),
  lookupPrice: vi.fn(),
  lookupPriceForItem: vi.fn(),
  refreshPrices: vi.fn(),
}))
vi.mock('./trade/trade', () => ({ ensureStatsLoaded: vi.fn(), matchItemMods: vi.fn() }))
vi.mock('./trade/stat-matcher/producers/timeless', () => ({ applyTimelessSearch: vi.fn() }))
vi.mock('./learning', () => ({ beginSession: vi.fn(), decisionsForSession: vi.fn() }))

const emitAppEvent = vi.hoisted(() => vi.fn())
vi.mock('./plugins/app-events', () => ({ emitAppEvent }))

import { createHotkeyHandler, createPriceCheckHandler, reEvaluateLastItem, runMainHotkeyFlow } from './evaluation'

const store = { get: () => undefined } as unknown as Store<AppSettings>
const views = (): unknown[] => send.mock.calls.filter(([channel]) => channel === 'overlay-data').map((call) => call[2])
const channels = (): string[] => send.mock.calls.map(([channel]) => channel)

describe('the view an item is sent to', () => {
  const press = createHotkeyHandler(store, () => true)

  beforeEach(() => {
    vi.clearAllMocks()
    readClipboard.mockReturnValue('Vaal Orb')
  })

  it('uses the game origin for a filterless price check and forgets an out-of-game point', async () => {
    const check = createPriceCheckHandler(store, () => true)
    currentFilter.mockReturnValueOnce(null)
    await check()
    expect(send).toHaveBeenCalledWith('cursor-side', 'right')
    expect(send).toHaveBeenCalledWith(
      'price-check',
      expect.objectContaining({ hover: { x: 2360, y: 550, width: 2560, height: 1440 } }),
    )
    send.mockClear()
    cursor.mockReturnValueOnce({ x: 200, y: 600 })
    await check()
    expect(send.mock.calls.find(([c]) => c === 'price-check')?.[1].hover).toBeUndefined()
  })
  it('uses the other half of the same monitor for the stash', async () => {
    cursor.mockReturnValueOnce({ x: -2200, y: 500 })
    await press()
    expect(send).toHaveBeenCalledWith('cursor-side', 'left')
  })

  it('travels with the item', async () => {
    await press('audit')
    await press()
    expect(views()).toEqual(['audit', 'item'])
  })

  it('is left out of a refresh, so an edit after the audit hotkey stays in the audit', async () => {
    await press('audit')
    reEvaluateLastItem()
    expect(views()).toEqual(['audit', undefined])
  })

  it('does not carry over from a press that found no item', async () => {
    readClipboard.mockReturnValue('')
    await press('audit')
    expect(channels()).toContain('no-item-in-clipboard')
    readClipboard.mockReturnValue('Vaal Orb')
    await press()
    expect(views()).toEqual(['item'])
  })

  it('is left out when a plugin reads an item without the overlay', async () => {
    await runMainHotkeyFlow(store, () => true, { showOverlay: false })
    expect(views()).toEqual([undefined])
    expect(showOverlay).not.toHaveBeenCalled()
  })
})

describe('a hotkey on nothing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    readClipboard.mockReturnValue('')
  })

  it('is an event for plugins, from either hotkey', async () => {
    await createHotkeyHandler(store, () => true)()
    await createPriceCheckHandler(store, () => true)()
    expect(emitAppEvent.mock.calls).toEqual([[{ type: 'no-item-found' }], [{ type: 'no-item-found' }]])
  })

  it("isn't one when a plugin reads for itself, or when there is an item", async () => {
    await runMainHotkeyFlow(store, () => true, { showOverlay: false, dispatch: false })
    readClipboard.mockReturnValue('Vaal Orb')
    await createHotkeyHandler(store, () => true)()
    expect(emitAppEvent).not.toHaveBeenCalled()
  })
})
