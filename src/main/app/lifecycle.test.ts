import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  onFocus: null as (() => void) | null,
  onBlur: null as (() => void) | null,
  resume: vi.fn(),
  suspend: vi.fn(),
  hideAll: vi.fn(),
  restoreAll: vi.fn(),
  scalpelFocused: false,
}))

vi.mock('electron', () => ({ powerMonitor: { on: vi.fn() } }))
vi.mock('../trade/prices', () => ({ refreshPrices: vi.fn(), invalidatePriceCache: vi.fn() }))
vi.mock('../trade/trade', () => ({ onRateLimitUpdate: vi.fn() }))
vi.mock('../online-sync', () => ({ startOnlineSync: vi.fn() }))
vi.mock('../update/updater', () => ({ initUpdater: vi.fn() }))
vi.mock('../overlay', () => ({
  getOverlayWindow: () => null,
  showOverlay: vi.fn(),
  setGameFocusHandlers: (onFocus: () => void, onBlur: () => void) => {
    mock.onFocus = onFocus
    mock.onBlur = onBlur
  },
}))
vi.mock('../app-window', () => ({ getAppWindow: () => null }))
vi.mock('../hotkeys', () => ({
  resumeHotkeysForFocusReturn: mock.resume,
  suspendHotkeysForFocusAway: mock.suspend,
}))
vi.mock('../windowing', () => ({
  hideAllOnPoeBlur: mock.hideAll,
  restoreAllOnPoeFocus: mock.restoreAll,
  isAnyScalpelWindowFocused: () => mock.scalpelFocused,
}))
vi.mock('../manifest', () => ({ refreshManifest: vi.fn(async () => {}) }))
vi.mock('../profiles/profile-settings', () => ({ getProfileBackedSetting: () => 'Standard' }))

import { startLiveServices } from './lifecycle'

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mock.onFocus = null
  mock.onBlur = null
  mock.scalpelFocused = false
  startLiveServices({ store: { get: vi.fn() } as never, installDir: '/tmp/scalpel' })
  mock.suspend.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

it('waits for focus to settle before hiding on blur', () => {
  mock.onBlur!()
  expect(mock.hideAll).not.toHaveBeenCalled()
  vi.advanceTimersByTime(149)
  expect(mock.hideAll).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(mock.suspend).toHaveBeenCalledOnce()
  expect(mock.hideAll).toHaveBeenCalledOnce()
})

it('cancels the pending hide when the game takes the focus back', () => {
  mock.onBlur!()
  vi.advanceTimersByTime(100)
  mock.onFocus!()
  vi.advanceTimersByTime(500)
  expect(mock.suspend).not.toHaveBeenCalled()
  expect(mock.hideAll).not.toHaveBeenCalled()
  expect(mock.resume).toHaveBeenCalledOnce()
  expect(mock.restoreAll).toHaveBeenCalledOnce()
})

it('does not hide while a Scalpel window has focus', () => {
  mock.scalpelFocused = true
  mock.onBlur!()
  vi.advanceTimersByTime(500)
  expect(mock.hideAll).not.toHaveBeenCalled()
})

it('restarts the wait on repeated blur events', () => {
  mock.onBlur!()
  vi.advanceTimersByTime(100)
  mock.onBlur!()
  vi.advanceTimersByTime(100)
  expect(mock.hideAll).not.toHaveBeenCalled()
  vi.advanceTimersByTime(50)
  expect(mock.hideAll).toHaveBeenCalledOnce()
})
