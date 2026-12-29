import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  focusOverlay: vi.fn(),
  scalpelFocused: false,
  tracker: { targetHasFocus: true, events: { on: vi.fn() } },
  windows: [] as unknown[],
}))

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
}))
vi.mock('@scalpel/platform', () => ({
  platform: () => ({ traits: { compositorFocus: false }, windowTracker: mock.tracker, input: { on: vi.fn() } }),
}))
vi.mock('../desktop', () => ({ desktop: { getGameBounds: () => null, focusOverlay: mock.focusOverlay } }))
vi.mock('../diagnostics', () => ({ guardNativeListener: (_name: string, fn: unknown) => fn }))
vi.mock('./geometry', () => ({ gameDipBounds: () => null }))
vi.mock('./focus', () => ({
  hideAllOnPoeBlur: vi.fn(),
  isAnyScalpelWindowFocused: () => mock.scalpelFocused,
  isAnyScalpelBrowserWindowFocused: () => mock.scalpelFocused,
}))
vi.mock('./pin', () => ({ seedUserPinned: vi.fn() }))
vi.mock('./snap-canvas', () => ({ prewarmSnapCanvas: vi.fn(), setSnapGhost: vi.fn() }))
vi.mock('./overlay-failure', () => ({ onOverlayFailure: vi.fn() }))
vi.mock('./linux-bounds', () => ({ trackLinuxBounds: vi.fn() }))
vi.mock('./window', () => ({
  createOverlayWindow: () => {
    const win = new FakeWindow()
    mock.windows.push(win)
    return win
  },
}))

class FakeWindow extends EventEmitter {
  visible = false
  loading = true
  webContents = Object.assign(new EventEmitter(), { isLoading: () => this.loading, send: vi.fn() })
  isDestroyed = () => false
  isVisible = () => this.visible
  show = vi.fn(() => {
    this.visible = true
  })
  hide = vi.fn(() => {
    this.visible = false
  })
  finishLoad(): void {
    this.loading = false
    this.webContents.emit('did-finish-load')
  }
}

import { hideAllOnPoeBlur } from './focus'
import { registerSecondaryOverlay } from './index'
import { overlays } from './state'

let nextId = 0
function openOverlay(focusOnOpen?: boolean) {
  const overlay = registerSecondaryOverlay({
    id: `t-${nextId++}`,
    htmlEntry: 'plugin-overlay.html',
    defaultAnchor: () => ({ fracX: 0, fracY: 0, fracW: 0.2, fracH: 0.4 }),
    focusOnOpen,
  })
  overlay.show()
  return { overlay, win: mock.windows.at(-1) as FakeWindow }
}

describe('focusOnOpen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mock.windows.length = 0
    mock.scalpelFocused = false
    mock.tracker.targetHasFocus = true
  })

  it('takes focus on the first open, once the window has loaded and is shown', () => {
    const { win } = openOverlay(true)
    expect(mock.focusOverlay).not.toHaveBeenCalled()
    win.finishLoad()
    expect(mock.focusOverlay).toHaveBeenCalledExactlyOnceWith(win)
    expect(win.show.mock.invocationCallOrder[0]).toBeLessThan(mock.focusOverlay.mock.invocationCallOrder[0])
  })

  it('takes focus again on every later open', () => {
    const { overlay, win } = openOverlay(true)
    win.finishLoad()
    overlay.toggle()
    overlay.toggle()
    expect(mock.focusOverlay).toHaveBeenCalledTimes(2)
  })

  it('does not take focus when the game-focus restore shows the window again', () => {
    const { win } = openOverlay(true)
    win.finishLoad()
    mock.focusOverlay.mockClear()
    win.hide()
    win.show()
    expect(mock.focusOverlay).not.toHaveBeenCalled()
  })

  it('leaves focus alone when the user left the game while the window loaded', () => {
    const { win } = openOverlay(true)
    mock.tracker.targetHasFocus = false
    win.finishLoad()
    expect(mock.focusOverlay).not.toHaveBeenCalled()
  })

  it('takes focus when opened from another Scalpel window', () => {
    mock.tracker.targetHasFocus = false
    mock.scalpelFocused = true
    const { win } = openOverlay(true)
    win.finishLoad()
    expect(mock.focusOverlay).toHaveBeenCalledOnce()
  })

  it('never takes focus for overlays that did not ask', () => {
    const { overlay, win } = openOverlay()
    win.finishLoad()
    overlay.toggle()
    overlay.toggle()
    expect(mock.focusOverlay).not.toHaveBeenCalled()
  })
})

it('ignores the blur caused by hiding the overlays, so they come back with the game', async () => {
  vi.clearAllMocks()
  const { win } = openOverlay()
  win.finishLoad()
  mock.tracker.targetHasFocus = false
  const blur = async () => {
    win.emit('blur')
    await new Promise(setImmediate)
  }

  await blur()
  expect(hideAllOnPoeBlur).toHaveBeenCalledOnce()

  win.hide()
  Array.from(overlays.values()).at(-1)!.wasVisibleBeforeFocusLoss = true
  await blur()
  expect(hideAllOnPoeBlur).toHaveBeenCalledOnce()
})
