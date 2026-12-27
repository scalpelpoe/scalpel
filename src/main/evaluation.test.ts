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
vi.mock('./desktop', () => ({ desktop: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) } }))
vi.mock('./clipboard-preserve', () => ({ snapshotClipboard: () => () => {} }))
vi.mock('./client-log', () => ({ getCurrentZone: () => null }))
vi.mock('./profiles/profile-settings', () => ({ getProfileBackedSetting: () => 'Standard' }))
vi.mock('./filter-state', () => ({ getCurrentFilter: () => ({ path: '', blocks: [] }) }))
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
  // Never resolves: these tests stop at the item, before the price preload.
  refreshPrices: () => new Promise(() => {}),
}))
vi.mock('./trade/trade', () => ({ ensureStatsLoaded: vi.fn(), matchItemMods: vi.fn() }))
vi.mock('./trade/stat-matcher/producers/timeless', () => ({ applyTimelessSearch: vi.fn() }))
vi.mock('./learning', () => ({ beginSession: vi.fn(), decisionsForSession: vi.fn() }))

import { createHotkeyHandler, reEvaluateLastItem, runMainHotkeyFlow } from './evaluation'

const store = { get: () => undefined } as unknown as Store<AppSettings>
const views = (): unknown[] => send.mock.calls.filter(([channel]) => channel === 'overlay-data').map((call) => call[2])
const channels = (): string[] => send.mock.calls.map(([channel]) => channel)

describe('the view an item is sent to', () => {
  const press = createHotkeyHandler(store, () => true)

  beforeEach(() => {
    vi.clearAllMocks()
    readClipboard.mockReturnValue('Vaal Orb')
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
