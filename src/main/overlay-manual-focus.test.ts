import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  mouse: {} as Record<string, (event: { x: number; y: number }) => void>,
  ipc: {} as Record<string, (...args: any[]) => void>,
  ignore: vi.fn(),
  activate: vi.fn(),
  focus: vi.fn(),
  captureKeyboard: vi.fn(),
  unmap: vi.fn(),
  allowed: true,
  panelFocus: vi.fn(),
  pointer: { x: 150, y: 150 } as { x: number; y: number } | null,
  secondary: null as any,
  dismiss: vi.fn(() => true),
  compositorFocus: true,
  overlayFocused: true,
  overlayActive: false,
  gameFocused: true,
  scalpelFocused: false,
  breadcrumb: vi.fn(),
}))
vi.mock('electron', () => ({
  BrowserWindow: class {
    static fromWebContents(sender: { id: number }) {
      return sender.id === 2 ? mock.secondary : window
    }
    setIgnoreMouseEvents = mock.ignore
    webContents = Object.assign(new EventEmitter(), {
      ipc: new EventEmitter(),
      send: vi.fn(),
      reload: vi.fn(),
      isLoadingMainFrame: () => false,
      id: 1,
    })
    on = vi.fn()
    loadFile = vi.fn()
    setAlwaysOnTop = vi.fn()
    setOpacity = vi.fn()
    setSkipTaskbar = vi.fn()
    hide = mock.unmap
    showInactive = vi.fn()
    isVisible = () => true
    isDestroyed = () => false
    isFocused = () => mock.overlayFocused
  },
  ipcMain: {
    on: (name: string, cb: any) => {
      mock.ipc[name] = cb
    },
    handle: (name: string, cb: (event: unknown) => void) => {
      mock.ipc[name] = cb
    },
  },
  screen: { getDisplayNearestPoint: () => ({ scaleFactor: 1 }), getPrimaryDisplay: () => ({ scaleFactor: 1 }) },
  webContents: { fromId: () => null },
}))
vi.mock('@scalpel/platform', () => {
  const targetBounds = { x: 0, y: 0, width: 1000, height: 800 }
  const instance = {
    traits: {
      get compositorFocus() {
        return mock.compositorFocus
      },
    },
    input: {
      on: (name: string, cb: any) => {
        mock.mouse[name] = cb
      },
    },
    cursor: { trackerPoint: () => (mock.compositorFocus ? mock.pointer : null) },
    windowTracker: {
      get targetHasFocus() {
        return mock.gameFocused
      },
      overlayActive: () => mock.overlayActive,
      targetBounds,
      events: { on: vi.fn() },
      activateOverlay: mock.activate,
      focusTarget: mock.focus,
      captureKeyboard: mock.captureKeyboard,
      focusOverlay: mock.panelFocus,
      inputAllowed: () => mock.allowed,
      gameBounds: () => targetBounds,
      overlayWindowOptions: () => ({}),
      adoptOverlay: vi.fn(),
      attach: vi.fn(),
    },
  }
  return { platform: () => instance }
})
vi.mock('./diagnostics', () => ({
  guardNativeListener: (_: string, cb: any) => cb,
  registerDiagnosticProvider: vi.fn(),
  recordMainBreadcrumb: mock.breadcrumb,
}))
vi.mock('./client-log', () => ({ startClientLogWatcher: vi.fn() }))
vi.mock('./game-state', () => ({ getPoeVersion: () => 2, setPoeVersion: vi.fn() }))
vi.mock('./tier-data', () => ({ loadTierData: async () => {}, refreshTierData: async () => {} }))
vi.mock('./premium-mods', () => ({ loadPremiumMods: async () => {}, refreshPremiumMods: async () => {} }))
vi.mock('./trade/endgame-filter-support', () => ({
  loadEndgameFilterSupport: async () => {},
  refreshEndgameFilterSupport: async () => {},
}))
vi.mock('./windowing', () => ({
  hideOverlaysOnGameClick: mock.dismiss,
  closeAllOverlaysOnPoeExit: vi.fn(),
  isAnyScalpelWindowFocused: () => false,
  isAnyScalpelBrowserWindowFocused: () => mock.scalpelFocused,
  isInsideAnySecondaryOverlay: () => false,
}))
vi.mock('./whiteboard', () => ({ getWhiteboardOverlay: () => null }))

import {
  createOverlayWindow,
  hideOverlay,
  installOverlayInputListeners,
  isGameActive,
  isOverOverlayPanel,
  showOverlay,
  setCloseOnClickOutside,
  setOverlayVisibilityListener,
  setWindowInputFocused,
  setWindowRecordingHotkey,
} from './overlay'
import { desktop } from './desktop'
let window: ReturnType<typeof createOverlayWindow>

const listenersOnImport = Object.keys(mock.mouse)
installOverlayInputListeners()

it('adds its mouse listeners during startup, not on import', () => {
  expect(listenersOnImport).toEqual([])
  expect(Object.keys(mock.mouse)).toEqual(['mousemove', 'mousedown'])
})

describe('failed game overlay', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mock.allowed = true
    mock.overlayFocused = true
  })
  afterEach(() => {
    setOverlayVisibilityListener(null)
    hideOverlay()
    vi.clearAllTimers()
    vi.clearAllMocks()
    vi.useRealTimers()
    mock.compositorFocus = true
  })

  it('claims wheel input only over a visible panel and releases it on hide', () => {
    window = createOverlayWindow(2)
    showOverlay()
    mock.ipc['report-panel-rect']({ sender: window.webContents }, { left: 100, top: 100, width: 200, height: 200 })
    expect(isOverOverlayPanel(150, 150)).toBe(true)
    expect(isOverOverlayPanel(320, 150)).toBe(false)
    hideOverlay()
    expect(isOverOverlayPanel(150, 150)).toBe(false)
  })

  it.each([
    true,
    false,
  ])('unmaps immediately, drops stale input and recovers while hidden (compositor focus %s)', (compositor) => {
    mock.compositorFocus = compositor
    window = createOverlayWindow(2)
    const visibility = vi.fn()
    setOverlayVisibilityListener(visibility)
    showOverlay()
    const sender = window.webContents
    mock.ipc['report-panel-rect']({ sender }, { left: 100, top: 100, width: 200, height: 200 })
    mock.ipc['lock-interactive']()
    // A text field or a hotkey recorder in the page takes the keyboard, and losing the page returns it.
    setWindowInputFocused(2, true)
    expect(mock.captureKeyboard).toHaveBeenLastCalledWith(false)
    setWindowInputFocused(2, false)
    setWindowRecordingHotkey(1, true)
    expect(mock.captureKeyboard).toHaveBeenLastCalledWith(true)
    setWindowInputFocused(1, true)
    setWindowRecordingHotkey(1, false)
    expect(mock.captureKeyboard).toHaveBeenLastCalledWith(true)
    setWindowRecordingHotkey(1, true)
    sender.ipc.emit('diagnostics:renderer-error', {}, { source: 'overlay', kind: 'react-boundary' })
    expect(mock.unmap).toHaveBeenCalledOnce()
    expect(mock.ignore).toHaveBeenLastCalledWith(true)
    expect(mock.focus).toHaveBeenCalledOnce()
    expect(mock.captureKeyboard).toHaveBeenLastCalledWith(false)
    expect(visibility).toHaveBeenLastCalledWith(false)
    expect(sender.send).not.toHaveBeenCalledWith('overlay-hide')
    expect(sender.reload).toHaveBeenCalledOnce()

    // Game focus events and another overlay's mount cannot revive a failed window.
    mock.ipc['get-overlay-state']({ sender: { id: 2 } })
    window.showInactive()
    expect(window.isVisible()).toBe(false)
    mock.ipc['get-overlay-state']({ sender })
    showOverlay()
    expect(window.isVisible()).toBe(true)
    expect(visibility).toHaveBeenLastCalledWith(true)
    if (!compositor) {
      mock.mouse.mousemove({ x: 150, y: 150 })
      expect(mock.ignore).toHaveBeenLastCalledWith(true)
    }
  })

  it('handles native renderer loss without stealing focus or looping on another crash during reload', () => {
    window = createOverlayWindow(2)
    showOverlay()
    mock.overlayFocused = false
    const sender = window.webContents
    sender.emit('render-process-gone', {}, { reason: 'crashed' })
    sender.emit('render-process-gone', {}, { reason: 'oom' })
    expect(mock.focus).not.toHaveBeenCalled()
    expect(window.isVisible()).toBe(false)
    expect(sender.reload).toHaveBeenCalledOnce()
    showOverlay()
    expect(sender.reload).toHaveBeenCalledTimes(2)
    expect(window.isVisible()).toBe(false)
    mock.overlayFocused = true
  })

  it('ignores a nonfatal error, an embedded plugin boundary and a clean renderer exit', () => {
    window = createOverlayWindow(2)
    showOverlay()
    const sender = window.webContents
    sender.ipc.emit('diagnostics:renderer-error', {}, { source: 'overlay', kind: 'action' })
    sender.ipc.emit('diagnostics:renderer-error', {}, { source: 'plugin', kind: 'react-boundary' })
    sender.emit('render-process-gone', {}, { reason: 'clean-exit' })
    expect(mock.unmap).not.toHaveBeenCalled()
    expect(sender.reload).not.toHaveBeenCalled()
  })
})

describe('Hyprland manual dialog focus', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mock.allowed = true
    mock.pointer = { x: 150, y: 150 }
    window = createOverlayWindow(2)
    setCloseOnClickOutside(false)
    showOverlay()
    mock.ipc['report-panel-rect']({ sender: { id: 1 } }, { left: 100, top: 100, width: 200, height: 200 })
  })
  afterEach(() => {
    hideOverlay()
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.clearAllMocks()
  })
  it('explicitly requests focus on open without waiting for mouse movement', () => {
    expect(mock.activate).toHaveBeenCalledOnce()
    expect(mock.ignore).toHaveBeenLastCalledWith(false)
  })

  it('dismisses temporary annotations on a game click, but not outside the game context', () => {
    hideOverlay()
    const outside = { x: 900, y: 700 }
    mock.pointer = outside
    mock.mouse.mousedown(outside)
    expect(mock.dismiss).toHaveBeenCalledOnce()
    mock.allowed = false
    mock.mouse.mousedown(outside)
    expect(mock.dismiss).toHaveBeenCalledOnce()
  })
  it('does not release focus when moving outside or dragging past stale panel bounds', async () => {
    mock.mouse.mousemove({ x: 150, y: 150 })
    mock.mouse.mousedown({ x: 150, y: 150 })
    mock.mouse.mousemove({ x: 900, y: 700 })
    await vi.advanceTimersByTimeAsync(100)
    expect(mock.focus).not.toHaveBeenCalled()
    expect(mock.ignore).toHaveBeenLastCalledWith(false)
  })
  it('keeps the panel open on an inside click when hook coordinates are shifted (#639)', () => {
    mock.mouse.mousedown({ x: 150 - 3440, y: 150 })
    expect(mock.unmap).not.toHaveBeenCalled()
    expect(mock.focus).not.toHaveBeenCalled()
  })
  it('dismisses on an outside click whose shifted hook coordinates land in the panel (#639)', () => {
    mock.pointer = { x: 900, y: 700 }
    mock.mouse.mousedown({ x: 150, y: 150 })
    expect(mock.unmap).toHaveBeenCalledOnce()
  })
  it('leaves the panel open when the compositor pointer is unavailable', () => {
    // Hook coordinates may be shifted (#639), so an unreadable pointer must not
    // turn an inside click into a dismissal.
    mock.pointer = null
    mock.mouse.mousedown({ x: 150 - 3440, y: 150 })
    mock.mouse.mousedown({ x: 900, y: 700 })
    expect(mock.unmap).not.toHaveBeenCalled()
    expect(mock.focus).not.toHaveBeenCalled()
  })
  it('dismisses on outside click even when the legacy preference is disabled', () => {
    mock.pointer = { x: 900, y: 700 }
    mock.mouse.mousedown({ x: 900, y: 700 })
    expect(mock.focus).toHaveBeenCalledOnce()
    expect(mock.focus.mock.invocationCallOrder[0]).toBeLessThan(mock.ignore.mock.invocationCallOrder.at(-1)!)
    expect(mock.ignore).toHaveBeenLastCalledWith(true)
  })
  it('keeps input while dropdowns unlock and panel reports are refreshed', () => {
    mock.ipc['unlock-interactive']()
    mock.ipc['clear-panel-rect']({ sender: { id: 1 } })
    expect(mock.ignore).toHaveBeenLastCalledWith(false)
    expect(mock.focus).not.toHaveBeenCalled()
  })
  it('does not react to clicks in an unrelated workspace', () => {
    mock.allowed = false
    mock.mouse.mousedown({ x: 900, y: 700 })
    expect(mock.focus).not.toHaveBeenCalled()
  })
  it('does not reactivate a dismissed panel before its renderer clears the old rects', () => {
    hideOverlay()
    expect(mock.unmap).toHaveBeenCalledOnce()
    expect(window.isVisible()).toBe(false)
    mock.activate.mockClear()
    mock.mouse.mousemove({ x: 150, y: 150 })
    expect(mock.activate).not.toHaveBeenCalled()
    expect(mock.ignore).toHaveBeenLastCalledWith(true)
  })
  it('maps the dialog again after a deliberate dismissal', () => {
    hideOverlay()
    showOverlay()
    expect(window.isVisible()).toBe(true)
    expect(mock.activate).toHaveBeenCalledTimes(2)
  })
})

describe('Hyprland annotation interaction', () => {
  it('focuses a secondary panel on hover and returns focus to the game on exit', async () => {
    vi.useFakeTimers()
    mock.allowed = true
    mock.secondary = { isDestroyed: () => false, isVisible: () => true, setIgnoreMouseEvents: vi.fn() }
    mock.panelFocus.mockClear()
    mock.focus.mockClear()
    mock.ipc['report-panel-rect']({ sender: { id: 2 } }, { left: 100, top: 100, width: 200, height: 200 })
    mock.pointer = { x: 150, y: 150 }
    await vi.advanceTimersByTimeAsync(100)
    mock.mouse.mousemove({ x: 2500, y: 2500 })
    expect(mock.panelFocus).toHaveBeenCalledWith(mock.secondary)
    expect(mock.secondary.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    await vi.advanceTimersByTimeAsync(40)
    mock.pointer = { x: 900, y: 700 }
    mock.mouse.mousemove({ x: 150, y: 150 })
    await vi.advanceTimersByTimeAsync(60)
    expect(mock.secondary.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
    expect(mock.focus).toHaveBeenCalledOnce()
    mock.ipc['clear-panel-rect']({ sender: { id: 2 } })
    vi.useRealTimers()
  })
  it('keeps a radial dialog focused when an annotation hover-exit timer fires', async () => {
    vi.useFakeTimers()
    mock.allowed = true
    mock.secondary = { isDestroyed: () => false, isVisible: () => true, setIgnoreMouseEvents: vi.fn() }
    mock.ipc['report-panel-rect']({ sender: { id: 2 } }, { left: 100, top: 100, width: 200, height: 200 })
    mock.pointer = { x: 150, y: 150 }
    await vi.advanceTimersByTimeAsync(200)
    mock.mouse.mousemove(mock.pointer)
    await vi.advanceTimersByTimeAsync(40)
    mock.pointer = { x: 900, y: 700 }
    mock.mouse.mousemove(mock.pointer)
    const dialog = {
      isDestroyed: () => false,
      isVisible: () => true,
      isFocused: () => false,
      setIgnoreMouseEvents: vi.fn(),
    } as unknown as Electron.BrowserWindow
    desktop.applyInteraction(dialog, 'dialog')
    mock.focus.mockClear()
    await vi.advanceTimersByTimeAsync(60)
    expect(mock.focus).not.toHaveBeenCalled()
    expect(mock.secondary.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
    desktop.releaseOverlay(dialog)
    mock.ipc['clear-panel-rect']({ sender: { id: 2 } })
    vi.useRealTimers()
  })
})

describe('X11 overlay focus release', () => {
  beforeEach(() => {
    vi.stubGlobal('process', { ...process, platform: 'linux' })
    vi.useFakeTimers()
    mock.compositorFocus = false
    mock.overlayFocused = true
    mock.allowed = true
    mock.secondary = null
    mock.ipc['clear-panel-rect']({ sender: { id: 2 } })
    window = createOverlayWindow(2)
    setCloseOnClickOutside(false)
    showOverlay()
    mock.ipc['report-panel-rect']({ sender: { id: 1 } }, { left: 100, top: 100, width: 200, height: 200 })
    mock.mouse.mousemove({ x: 150, y: 150 })
    vi.clearAllMocks()
  })
  afterEach(() => {
    hideOverlay()
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    mock.compositorFocus = true
    mock.overlayActive = false
  })
  it('hands focus back to the game on an outside click before the hover exit fires', async () => {
    mock.mouse.mousedown({ x: 900, y: 700 })
    await vi.advanceTimersByTimeAsync(100)
    expect(mock.focus).toHaveBeenCalledOnce()
  })
  it('hands focus back to the game when a dropdown closes outside the panel', async () => {
    mock.ipc['lock-interactive']()
    mock.mouse.mousemove({ x: 900, y: 700 })
    await vi.advanceTimersByTimeAsync(100)
    mock.ipc['unlock-interactive']()
    expect(mock.focus).toHaveBeenCalledOnce()
  })
  it('leaves focus alone when another application took it from the overlay', async () => {
    mock.ipc['lock-interactive']()
    mock.mouse.mousemove({ x: 900, y: 700 })
    await vi.advanceTimersByTimeAsync(100)
    mock.overlayFocused = false
    mock.ipc['unlock-interactive']()
    expect(mock.focus).not.toHaveBeenCalled()
  })
  it('hands active window back on wlroots even though Electron never held X input focus', async () => {
    mock.overlayFocused = false
    mock.overlayActive = true
    mock.mouse.mousedown({ x: 900, y: 700 })
    await vi.advanceTimersByTimeAsync(100)
    expect(mock.focus).toHaveBeenCalledOnce()
  })
  it('requests game focus once when an outside click closes the panel', () => {
    setCloseOnClickOutside(true)
    mock.mouse.mousedown({ x: 900, y: 700 })
    expect(mock.focus).toHaveBeenCalledOnce()
  })
})

describe('stalled close logging', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mock.compositorFocus = false
    window = createOverlayWindow(2)
    showOverlay()
    mock.breadcrumb.mockClear()
  })
  afterEach(() => {
    hideOverlay()
    vi.clearAllTimers()
    vi.useRealTimers()
    mock.compositorFocus = true
  })
  it('logs a close the overlay never painted', async () => {
    hideOverlay()
    mock.ipc['overlay-hide-progress']({ sender: { id: 1 } }, 'received')
    await vi.advanceTimersByTimeAsync(5000)
    expect(mock.breadcrumb).toHaveBeenCalledOnce()
    expect(mock.breadcrumb).toHaveBeenCalledWith(expect.stringContaining('not painted'))
  })
  it('stays quiet once the overlay reports the close painted', async () => {
    hideOverlay()
    mock.ipc['overlay-hide-progress']({ sender: { id: 1 } }, 'received')
    mock.ipc['overlay-hide-progress']({ sender: { id: 1 } }, 'painted')
    await vi.advanceTimersByTimeAsync(5000)
    expect(mock.breadcrumb).not.toHaveBeenCalled()
  })
  it('stays quiet when the overlay is reopened right away', async () => {
    hideOverlay()
    showOverlay()
    await vi.advanceTimersByTimeAsync(5000)
    expect(mock.breadcrumb).not.toHaveBeenCalled()
  })
  it('stops watching when Linux unmaps the window, since an unmapped window never paints', async () => {
    vi.stubGlobal('process', { ...process, platform: 'linux' })
    await vi.advanceTimersByTimeAsync(200)
    hideOverlay()
    window.hide()
    await vi.advanceTimersByTimeAsync(5000)
    vi.unstubAllGlobals()
    expect(mock.breadcrumb).not.toHaveBeenCalled()
  })
})

describe('telling the page if it is on screen', () => {
  const reports = (): unknown[] =>
    vi
      .mocked(window.webContents.send)
      .mock.calls.flatMap(([channel, v]) => (channel === 'overlay-on-screen' ? [v] : []))

  beforeEach(() => {
    vi.useFakeTimers()
    mock.compositorFocus = false
    window = createOverlayWindow(2)
  })
  afterEach(() => {
    hideOverlay()
    vi.clearAllTimers()
    vi.useRealTimers()
    mock.compositorFocus = true
  })
  it('follows opening and closing', () => {
    showOverlay()
    expect(reports().at(-1)).toBe(true)
    hideOverlay()
    expect(reports().at(-1)).toBe(false)
  })
  it('follows an alt-tab, which hides the open overlay without closing it', async () => {
    showOverlay()
    await vi.advanceTimersByTimeAsync(200)
    window.hide()
    expect(reports().at(-1)).toBe(false)
    window.showInactive()
    expect(reports().at(-1)).toBe(true)
  })
  it('stays off when the game gets the focus back with the overlay closed', () => {
    showOverlay()
    hideOverlay()
    window.showInactive()
    expect(reports().at(-1)).toBe(false)
  })
})

describe('is the game in front', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mock.compositorFocus = false
    mock.allowed = true
    window = createOverlayWindow(2)
    showOverlay()
  })
  afterEach(() => {
    mock.gameFocused = true
    mock.scalpelFocused = false
    hideOverlay()
    vi.clearAllTimers()
    vi.useRealTimers()
    mock.compositorFocus = true
  })
  it('yes with the focus on the game, or on a window of ours over it', () => {
    expect(isGameActive()).toBe(true)
    mock.gameFocused = false
    mock.scalpelFocused = true
    expect(isGameActive()).toBe(true)
  })
  it('no after an alt-tab, also with the overlay open', async () => {
    await vi.advanceTimersByTimeAsync(200)
    mock.gameFocused = false
    window.hide()
    expect(isGameActive()).toBe(false)
  })
  it("follows the compositor where Electron can't tell that the overlay has the focus", () => {
    mock.compositorFocus = true
    mock.gameFocused = false
    expect(isGameActive()).toBe(true)
    mock.allowed = false
    expect(isGameActive()).toBe(false)
    mock.allowed = true
  })
  it('no when the compositor says another program is in front, even if the tracker still says the game', () => {
    mock.compositorFocus = true
    mock.allowed = false
    expect(isGameActive()).toBe(false)
    mock.allowed = true
  })
})

describe('telling the page that the pointer left the panel', () => {
  const told = () => vi.mocked(window.webContents.send).mock.calls.filter(([c]) => c === 'overlay-pointer-left').length

  beforeEach(() => {
    vi.useFakeTimers()
    mock.compositorFocus = false
    mock.secondary = null
    setCloseOnClickOutside(false)
    window = createOverlayWindow(2)
    showOverlay()
    mock.ipc['report-panel-rect']({ sender: { id: 1 } }, { left: 100, top: 100, width: 200, height: 200 })
  })
  afterEach(() => {
    mock.ipc['clear-panel-rect']({ sender: { id: 1 } })
    hideOverlay()
    vi.clearAllTimers()
    vi.useRealTimers()
    mock.compositorFocus = true
  })
  it('once, when it moves out', () => {
    mock.mouse.mousemove({ x: 150, y: 150 })
    mock.mouse.mousemove({ x: 160, y: 150 })
    expect(told()).toBe(0)
    mock.mouse.mousemove({ x: 900, y: 700 })
    mock.mouse.mousemove({ x: 910, y: 700 })
    expect(told()).toBe(1)
  })
  it('also after the game took the input back while the pointer rested on the panel', () => {
    mock.mouse.mousemove({ x: 150, y: 150 })
    mock.ipc['lock-interactive']()
    mock.ipc['unlock-interactive']()
    mock.mouse.mousedown({ x: 900, y: 700 })
    mock.mouse.mousemove({ x: 900, y: 700 })
    expect(told()).toBe(1)
  })
})
