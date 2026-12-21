import { beforeEach, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({
  capture: vi.fn(),
  attach: vi.fn(),
  attachNiri: vi.fn(),
  setTitles: vi.fn(),
  inputAllowed: vi.fn(() => true),
  override: vi.fn(),
  pointer: vi.fn(() => null as { x: number; y: number } | null),
  displayScale: 2,
  link: vi.fn(),
  nameOverlay: vi.fn(),
  controllerHasFocus: true,
  controllerTitles: [] as string[],
}))
vi.mock('electron', () => ({
  screen: {
    getCursorScreenPoint: () => ({ x: 1, y: 2 }),
    getDisplayNearestPoint: () => ({ scaleFactor: mock.displayScale }),
  },
}))
vi.mock('electron-overlay-window', () => ({
  OVERLAY_WINDOW_OPTS: { transparent: true },
  OverlayController: {
    attachByTitles: mock.attach,
    setTargetTitles: (titles: string[]) => mock.controllerTitles.push(...titles),
    get targetHasFocus() {
      return mock.controllerHasFocus
    },
    targetBounds: { x: 0, y: 0, width: 2560, height: 1080 },
  },
}))
vi.mock('./capture', () => ({ captureNiriGame: mock.capture }))
vi.mock('./tracker', () => ({
  attachNiriOverlay: mock.attachNiri,
  setNiriTargetTitles: mock.setTitles,
  niriInputAllowed: mock.inputAllowed,
}))
vi.mock('../native/x11-override', () => ({ makeOverrideRedirect: mock.override }))
vi.mock('../native/x11-pointer', () => ({ x11PointerRoot: mock.pointer }))
vi.mock('../native/x11-transient', () => ({ linkX11Transient: mock.link }))
vi.mock('../native/window-source', () => ({ electronGameWindowSource: vi.fn() }))
vi.mock('../overlay-identity', () => ({ nameOverlayWindow: mock.nameOverlay }))
import { createNiriBackend } from './backend'

const handle = Buffer.from([1, 0, 0, 0])
const win = { getNativeWindowHandle: () => handle, focus: vi.fn() } as unknown as Electron.BrowserWindow

beforeEach(() => {
  vi.clearAllMocks()
  mock.controllerHasFocus = true
  mock.controllerTitles = []
  mock.pointer.mockReturnValue(null)
  mock.displayScale = 2
  mock.inputAllowed.mockReturnValue(true)
})

it('captures through grim instead of the portal picker', async () => {
  mock.capture.mockResolvedValue({ frame: null, failure: 'focus' })
  const backend = createNiriBackend()
  expect(await backend.capture.captureGame({ skipFocusGate: true })).toEqual({ frame: null, failure: 'focus' })
  expect(mock.capture).toHaveBeenCalledWith({ skipFocusGate: true })
})

it('keeps the overlay unmanaged, so niri does not tile it', () => {
  createNiriBackend().windowTracker.adoptOverlay(win)
  expect(mock.override).toHaveBeenCalledWith(handle)
  expect(mock.nameOverlay).toHaveBeenCalledWith(win)
})

it('keeps the overlay usable when override-redirect cannot be set', () => {
  mock.override.mockImplementationOnce(() => {
    throw new Error('libxcb unavailable')
  })
  expect(() => createNiriBackend().windowTracker.adoptOverlay(win)).not.toThrow()
  expect(mock.nameOverlay).toHaveBeenCalledWith(win)
})

it('keeps the focus answer of the window tracker that owns the overlay', () => {
  const backend = createNiriBackend()
  mock.controllerHasFocus = false
  expect(backend.windowTracker.targetHasFocus).toBe(false)
  mock.controllerHasFocus = true
  expect(backend.windowTracker.targetHasFocus).toBe(true)
})

it('gates input on the compositor instead of the X11 tracker', () => {
  mock.inputAllowed.mockReturnValue(false)
  expect(createNiriBackend().windowTracker.inputAllowed()).toBe(false)
})

it('reads the live X pointer in DIP and falls back to Electron when unavailable', () => {
  const backend = createNiriBackend()
  mock.pointer.mockReturnValue({ x: 200, y: 100 })
  expect(backend.cursor.screenPoint()).toEqual({ x: 100, y: 50 })
  mock.pointer.mockReturnValue(null)
  expect(backend.cursor.screenPoint()).toEqual({ x: 1, y: 2 })
})

it('passes the watched titles to niri when the game is attached and retargeted', () => {
  const backend = createNiriBackend()
  backend.windowTracker.attach(win, ['Path of Exile'])
  expect(mock.attach).toHaveBeenCalledWith(win, ['Path of Exile'])
  expect(mock.attachNiri).toHaveBeenCalledWith(win, ['Path of Exile'])
  backend.windowTracker.setTargetTitles(['Path of Exile 2'])
  expect(mock.setTitles).toHaveBeenCalledWith(['Path of Exile 2'])
  expect(mock.controllerTitles).toEqual(['Path of Exile 2'])
})
