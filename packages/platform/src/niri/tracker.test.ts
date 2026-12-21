import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  windows: [] as unknown[],
  outputs: [] as unknown[],
  windowsError: null as (Error & { code?: string }) | null,
  emit: vi.fn(),
  move: vi.fn(async () => {}),
  quit: null as null | (() => void),
}))

vi.mock('electron', () => ({
  app: {
    once: vi.fn((event: string, handler: () => void) => {
      if (event === 'before-quit') mock.quit = handler
    }),
  },
  screen: { getDisplayNearestPoint: () => ({ scaleFactor: 1 }) },
}))
vi.mock('electron-overlay-window', () => ({
  OverlayController: {
    get targetBounds() {
      return { x: 0, y: 0, width: 2560, height: 1080 }
    },
    events: { emit: mock.emit },
  },
}))
vi.mock('./ipc', () => ({
  niriWindows: vi.fn(async () => {
    if (mock.windowsError) throw mock.windowsError
    return mock.windows
  }),
  niriOutputs: vi.fn(async () => mock.outputs),
}))
vi.mock('./placement', () => ({
  centeredOn: vi.fn(() => ({ x: 0, y: 0 })),
  moveFloatingWindow: mock.move,
}))

import { overlayWindowTitle } from '../overlay-identity'

const gameWindow = {
  id: 1232,
  title: 'Path of Exile',
  appId: 'steam_app_238960',
  pid: 2186,
  workspaceId: 71,
  isFocused: true,
  isFloating: false,
  size: { width: 2560, height: 1080 },
}

const output = {
  name: 'DP-2',
  physical: { x: 0, y: 0, width: 2560, height: 1440 },
  logical: { x: 0, y: 0, width: 2560, height: 1440, scale: 1 },
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  mock.windows = [gameWindow]
  mock.outputs = [output]
  mock.windowsError = null
  mock.quit = null
})

afterEach(() => {
  mock.quit?.()
})

it('follows the game focus through the compositor', async () => {
  const { attachNiriOverlay } = await import('./tracker')
  attachNiriOverlay({ id: 1 } as never, ['Path of Exile'])
  await vi.waitFor(() => expect(mock.emit).toHaveBeenCalledWith('focus'))

  mock.windows = [{ ...gameWindow, isFocused: false }]
  await vi.waitFor(() => expect(mock.emit).toHaveBeenCalledWith('blur'), { timeout: 3000 })
})

it('refuses input while the compositor does not answer', async () => {
  const { attachNiriOverlay, niriInputAllowed } = await import('./tracker')
  attachNiriOverlay({ id: 1 } as never, ['Path of Exile'])
  await vi.waitFor(() => expect(niriInputAllowed()).toBe(true))

  mock.windowsError = new Error('compositor gone')
  await vi.waitFor(() => expect(niriInputAllowed()).toBe(false), { timeout: 3000 })
})

it('keeps the input gate open when the niri binary is missing', async () => {
  const error = new Error('spawn niri ENOENT') as Error & { code?: string }
  error.code = 'ENOENT'
  mock.windowsError = error
  const { attachNiriOverlay, niriInputAllowed } = await import('./tracker')
  attachNiriOverlay({ id: 1 } as never, ['Path of Exile'])
  await vi.waitFor(() => expect(niriInputAllowed()).toBe(true))
})

it('places a window that the compositor only lists after the request', async () => {
  const { attachNiriOverlay, placeOverlay } = await import('./tracker')
  attachNiriOverlay({ id: 1 } as never, ['Path of Exile'])
  placeOverlay({ id: 7 } as never, { x: 100, y: 200, width: 24, height: 24 })
  expect(mock.move).not.toHaveBeenCalled()

  mock.windows = [
    gameWindow,
    { ...gameWindow, id: 42, title: overlayWindowTitle(7), isFocused: false, size: { width: 24, height: 24 } },
  ]
  await vi.waitFor(() => expect(mock.move).toHaveBeenCalledWith(42, 100, 200), { timeout: 3000 })
})
