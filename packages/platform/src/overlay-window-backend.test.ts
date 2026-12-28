import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({
  display: vi.fn(),
  electronCursor: vi.fn(() => ({ x: 640, y: 360 })),
  pointer: vi.fn((): { x: number; y: number } | null => null),
  rect: vi.fn(),
  point: vi.fn(),
  link: vi.fn(),
  capture: vi.fn(),
  isWlroots: vi.fn(() => false),
  toOverlay: vi.fn(() => true),
  ownsActiveWindow: vi.fn(() => true),
  toGame: vi.fn(),
  activateOverlay: vi.fn(),
  focusTarget: vi.fn(),
  setTargetTitles: vi.fn(),
  niriSession: vi.fn(() => false),
  niriCapture: vi.fn(),
  setNiriTargetTitles: vi.fn(),
  targetHasFocus: true,
  detachListeners: [] as Array<() => void>,
  captureKeyboard: vi.fn(),
  releaseKeyboard: vi.fn(),
}))
vi.mock('electron-overlay-window', () => ({
  OVERLAY_WINDOW_OPTS: { transparent: true },
  OverlayController: {
    targetBounds: { x: 3840, y: 0, width: 3840, height: 2160 },
    get targetHasFocus() {
      return mock.targetHasFocus
    },
    events: {
      prependListener: (_event: string, fn: () => void) => mock.detachListeners.unshift(fn),
    },
    attachByTitles: vi.fn(),
    setTargetTitles: mock.setTargetTitles,
    activateOverlay: mock.activateOverlay,
    focusTarget: mock.focusTarget,
  },
}))
// X11 computes DIP from the display scale factor; Windows uses Electron's API.
vi.mock('electron', () => ({
  screen: {
    getDisplayNearestPoint: mock.display,
    getCursorScreenPoint: mock.electronCursor,
    screenToDipRect: mock.rect,
    screenToDipPoint: mock.point,
  },
}))
vi.mock('./linux/common/x11-xwayland/pointer', () => ({ x11Pointer: mock.pointer }))
vi.mock('./linux/common/x11-xwayland/transient', () => ({ linkX11Transient: mock.link }))
vi.mock('./linux/common/x11-xwayland/active-window', () => ({
  activeWindowHandoff: () => ({
    isWlroots: mock.isWlroots,
    toOverlay: mock.toOverlay,
    ownsActiveWindow: mock.ownsActiveWindow,
    toGame: mock.toGame,
  }),
}))
vi.mock('./linux/common/x11-xwayland/overlay-keyboard', () => ({
  overlayKeyboard: () => ({
    capture: mock.captureKeyboard,
    release: mock.releaseKeyboard,
  }),
}))
vi.mock('./common/electron-capture', () => ({ captureElectronGame: mock.capture }))
vi.mock('./linux/desktops/niri/session', () => ({ niriSession: mock.niriSession }))
vi.mock('./linux/desktops/niri/capture', () => ({
  captureNiriGame: mock.niriCapture,
  setNiriTargetTitles: mock.setNiriTargetTitles,
}))
import { createOverlayWindowBackend } from './overlay-window-backend'

const handle = Buffer.from([1, 0, 0, 0])
const makeWin = () =>
  ({
    getNativeWindowHandle: () => handle,
    setIgnoreMouseEvents: vi.fn(),
    hide: vi.fn(),
    focusOnWebView: vi.fn(),
    blurWebView: vi.fn(),
    isDestroyed: () => false,
    once: vi.fn(),
  }) as unknown as BrowserWindow
const win = makeWin()

beforeEach(() => {
  vi.clearAllMocks()
  mock.detachListeners.length = 0
  mock.isWlroots.mockReturnValue(false)
  mock.toOverlay.mockReturnValue(true)
  mock.ownsActiveWindow.mockReturnValue(true)
  mock.niriSession.mockReturnValue(false)
  mock.targetHasFocus = true
})
afterEach(() => vi.useRealTimers())

it('converts an X11 rectangle without a Windows-only API', () => {
  mock.display.mockReturnValue({ scaleFactor: 2 })
  expect(createOverlayWindowBackend('x11').windowTracker.gameBounds()).toEqual({
    x: 1920,
    y: 0,
    width: 1920,
    height: 1080,
  })
  expect(mock.display).toHaveBeenLastCalledWith({ x: 3840, y: 0 })
})

it('preserves unscaled Linux bounds without DIP conversion APIs', () => {
  mock.display.mockReturnValue({ scaleFactor: 1 })
  expect(createOverlayWindowBackend('x11').windowTracker.gameBounds()).toEqual({
    x: 3840,
    y: 0,
    width: 3840,
    height: 2160,
  })
})

it('reads the X11 pointer from the server, not from the position Electron last saw', () => {
  const { cursor } = createOverlayWindowBackend('x11')
  mock.display.mockReturnValue({ scaleFactor: 1 })
  mock.pointer.mockReturnValue({ x: 5153, y: 845 })
  expect(cursor.screenPoint()).toEqual({ x: 5153, y: 845 })
  // The scale is the one gameBounds uses, even with the pointer on another display.
  mock.display.mockImplementation(({ x }) => ({ scaleFactor: x === 3840 ? 2 : 1 }))
  expect(cursor.screenPoint()).toEqual({ x: 2576, y: 422 })
  mock.pointer.mockReturnValue(null)
  expect(cursor.screenPoint()).toEqual({ x: 640, y: 360 })
  mock.pointer.mockImplementationOnce(() => {
    throw new Error('libxcb unavailable')
  })
  expect(cursor.screenPoint()).toEqual({ x: 640, y: 360 })
  mock.pointer.mockClear()
  expect(createOverlayWindowBackend('windows').cursor.screenPoint()).toEqual({ x: 640, y: 360 })
  expect(createOverlayWindowBackend('macos').cursor.screenPoint()).toEqual({ x: 640, y: 360 })
  expect(mock.pointer).not.toHaveBeenCalled()
})

it('uses Electron conversion on Windows instead of the X11 scale factor', () => {
  mock.rect.mockReturnValue({ x: 3840, y: 0, width: 1920, height: 1080 })
  expect(createOverlayWindowBackend('windows').windowTracker.gameBounds()).toEqual({
    x: 3840,
    y: 0,
    width: 1920,
    height: 1080,
  })
  expect(mock.rect).toHaveBeenCalledWith(null, { x: 3840, y: 0, width: 3840, height: 2160 })
})

it('links an X11 overlay to the current game but no other native overlay', () => {
  createOverlayWindowBackend('x11').windowTracker.beforeOverlayShow(win, 'Path of Exile 2', true)
  expect(mock.link).toHaveBeenCalledWith(handle, 'Path of Exile 2', true)
  mock.link.mockClear()
  createOverlayWindowBackend('windows').windowTracker.beforeOverlayShow(win, 'Path of Exile 2')
  expect(mock.link).not.toHaveBeenCalled()
})

it('keeps the overlay usable when native binding fails', () => {
  mock.link.mockImplementation(() => {
    throw new Error('libxcb unavailable')
  })
  expect(() => createOverlayWindowBackend('x11').windowTracker.beforeOverlayShow(win, 'Path of Exile 2')).not.toThrow()
})

it('hands the X11 active window to the attached overlay and back', () => {
  const { windowTracker } = createOverlayWindowBackend('x11')
  windowTracker.attach(win, ['Path of Exile'])
  windowTracker.activateOverlay()
  expect(mock.activateOverlay).toHaveBeenCalled()
  expect(mock.toOverlay).toHaveBeenCalledWith(1, ['Path of Exile'])
  windowTracker.focusTarget()
  expect(mock.focusTarget).toHaveBeenCalled()
  expect(mock.toGame).toHaveBeenCalled()

  windowTracker.activateOverlay()
  windowTracker.captureKeyboard(true)
  expect(mock.captureKeyboard).not.toHaveBeenCalled()
})

it('hands off from the game the tracker was retargeted to', () => {
  const { windowTracker } = createOverlayWindowBackend('x11')
  windowTracker.attach(win, ['Path of Exile'])
  windowTracker.setTargetTitles(['Path of Exile 2'])
  windowTracker.activateOverlay()
  expect(mock.setTargetTitles).toHaveBeenCalledWith(['Path of Exile 2'])
  expect(mock.toOverlay).toHaveBeenCalledWith(1, ['Path of Exile 2'])
})

it('keeps native focus requests when the X11 binding fails', () => {
  mock.toOverlay.mockImplementationOnce(() => {
    throw new Error('libxcb unavailable')
  })
  const { windowTracker } = createOverlayWindowBackend('x11')
  windowTracker.attach(win, ['Path of Exile'])
  expect(() => windowTracker.activateOverlay()).not.toThrow()
  expect(mock.activateOverlay).toHaveBeenCalled()
})

it('leaves overlay window options to the native tracker', () => {
  expect(createOverlayWindowBackend('x11').windowTracker.overlayWindowOptions()).toEqual({ transparent: true })
})

it('captures through Electron, keeping the caller options and converting points on Windows', async () => {
  mock.point.mockReturnValue({ x: 7, y: 9 })
  await createOverlayWindowBackend('windows').capture.captureGame({ skipFocusGate: true })
  const [opts, dip] = mock.capture.mock.lastCall!
  expect(opts).toEqual({ skipFocusGate: true })
  expect(dip.point({ x: 3840, y: 100 })).toEqual({ x: 7, y: 9 })
  expect(mock.point).toHaveBeenCalledWith({ x: 3840, y: 100 })
})

it('converts X11 capture points by the display scale, not through the Windows-only API', async () => {
  mock.display.mockReturnValue({ scaleFactor: 2 })
  await createOverlayWindowBackend('x11').capture.captureGame()
  const [, dip] = mock.capture.mock.lastCall!
  expect(dip.point({ x: 3840, y: 100 })).toEqual({ x: 1920, y: 50 })
  expect(mock.point).not.toHaveBeenCalled()
})

it('uses grim inside a niri session and keeps the target titles for it', async () => {
  mock.niriSession.mockReturnValue(true)
  const { capture, windowTracker } = createOverlayWindowBackend('x11')
  await capture.captureGame({ skipFocusGate: true })
  expect(mock.niriCapture).toHaveBeenCalledWith({ skipFocusGate: true })
  expect(mock.capture).not.toHaveBeenCalled()

  windowTracker.attach(win, ['Path of Exile'])
  expect(mock.setNiriTargetTitles).toHaveBeenLastCalledWith(['Path of Exile'])
  windowTracker.setTargetTitles(['Path of Exile 2'])
  expect(mock.setNiriTargetTitles).toHaveBeenLastCalledWith(['Path of Exile 2'])
})

it('skips native X input focus on wlroots, keeps overlayActive while owned, and restores on focusTarget', () => {
  mock.isWlroots.mockReturnValue(true)
  const overlayWin = makeWin()
  const { windowTracker } = createOverlayWindowBackend('x11')
  windowTracker.attach(overlayWin, ['Path of Exile'])

  windowTracker.activateOverlay()
  expect(mock.activateOverlay).not.toHaveBeenCalled()
  expect(overlayWin.setIgnoreMouseEvents).toHaveBeenCalledWith(false)
  expect(mock.toOverlay).toHaveBeenCalledWith(1, ['Path of Exile'])
  expect(windowTracker.overlayActive()).toBe(true)
  expect(overlayWin.focusOnWebView).toHaveBeenCalledOnce()

  // The keyboard stays with the game until the page has a field to type in.
  expect(mock.captureKeyboard).not.toHaveBeenCalled()
  windowTracker.captureKeyboard(true)
  expect(mock.captureKeyboard).toHaveBeenLastCalledWith(1)
  mock.releaseKeyboard.mockClear()
  windowTracker.captureKeyboard(false)
  expect(mock.releaseKeyboard).toHaveBeenCalledOnce()
  windowTracker.captureKeyboard(true)
  mock.releaseKeyboard.mockClear()

  windowTracker.focusTarget()
  expect(mock.releaseKeyboard).toHaveBeenCalledOnce()
  expect(overlayWin.blurWebView).toHaveBeenCalledOnce()
  expect(mock.focusTarget).not.toHaveBeenCalled()
  expect(overlayWin.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
  expect(mock.toGame).toHaveBeenCalledOnce()
  expect(windowTracker.overlayActive()).toBe(false)
})

it('gives the pointer to an overlay under the cursor on wlroots only, until the cursor leaves', () => {
  const pad = { getNativeWindowHandle: () => Buffer.from([2, 0, 0, 0]) } as unknown as BrowserWindow
  const { windowTracker } = createOverlayWindowBackend('x11')
  windowTracker.attach(makeWin(), ['Path of Exile'])

  windowTracker.takePointer(pad)
  expect(mock.toOverlay).not.toHaveBeenCalled()

  mock.isWlroots.mockReturnValue(true)
  windowTracker.takePointer(pad)
  expect(mock.toOverlay).toHaveBeenCalledWith(2, ['Path of Exile'])
  expect(windowTracker.overlayActive()).toBe(true)

  windowTracker.releasePointer()
  expect(mock.toGame).toHaveBeenCalledOnce()
  expect(windowTracker.overlayActive()).toBe(false)

  // The main overlay takes over from the pad and keeps the handoff.
  windowTracker.takePointer(pad)
  windowTracker.activateOverlay()
  expect(mock.toOverlay).toHaveBeenLastCalledWith(1, ['Path of Exile'])
  expect(mock.toGame).toHaveBeenCalledTimes(2)
  windowTracker.releasePointer()
  expect(windowTracker.overlayActive()).toBe(true)

  windowTracker.focusTarget()
  expect(mock.focusTarget).not.toHaveBeenCalled()
  expect(mock.toGame).toHaveBeenCalledTimes(3)
})

it('leaves the keyboard and the page alone while a pad has the pointer on wlroots', () => {
  mock.isWlroots.mockReturnValue(true)
  const pad = { getNativeWindowHandle: () => Buffer.from([2, 0, 0, 0]) } as unknown as BrowserWindow
  const overlayWin = makeWin()
  const { windowTracker } = createOverlayWindowBackend('x11')
  windowTracker.attach(overlayWin, ['Path of Exile'])

  windowTracker.takePointer(pad)
  windowTracker.captureKeyboard(true)
  expect(mock.captureKeyboard).not.toHaveBeenCalled()
  windowTracker.releasePointer()
  expect(overlayWin.blurWebView).not.toHaveBeenCalled()

  // The main overlay taking over from a pad gets the keys its field still wants.
  windowTracker.takePointer(pad)
  windowTracker.activateOverlay()
  expect(mock.captureKeyboard).toHaveBeenLastCalledWith(1)
  expect(overlayWin.focusOnWebView).toHaveBeenCalledOnce()
  mock.releaseKeyboard.mockClear()
  windowTracker.focusTarget()
  expect(mock.releaseKeyboard).toHaveBeenCalledOnce()
  expect(overlayWin.blurWebView).toHaveBeenCalledOnce()
})

it('hides the wlroots overlay when another app takes focus or the game detaches', async () => {
  vi.useFakeTimers()
  mock.isWlroots.mockReturnValue(true)
  const overlayWin = makeWin()
  const { windowTracker } = createOverlayWindowBackend('x11')
  windowTracker.attach(overlayWin, ['Path of Exile'])

  windowTracker.activateOverlay()
  windowTracker.captureKeyboard(true)
  mock.releaseKeyboard.mockClear()
  mock.targetHasFocus = false
  mock.ownsActiveWindow.mockReturnValue(false)
  await vi.advanceTimersByTimeAsync(200)
  expect(mock.releaseKeyboard).toHaveBeenCalledOnce()
  expect(overlayWin.blurWebView).toHaveBeenCalledOnce()
  expect(windowTracker.overlayActive()).toBe(false)
  expect(overlayWin.hide).toHaveBeenCalledOnce()

  mock.ownsActiveWindow.mockReturnValue(true)
  windowTracker.activateOverlay()
  expect(mock.captureKeyboard).toHaveBeenCalledTimes(2)
  mock.releaseKeyboard.mockClear()
  for (const fn of mock.detachListeners) fn()
  expect(mock.releaseKeyboard).toHaveBeenCalledOnce()
  expect(windowTracker.overlayActive()).toBe(false)
  expect(mock.toGame).toHaveBeenCalledOnce()
})
