import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({
  version: vi.fn(() => '{"tag":"v0.56.0"}'),
  hyprland: { warpTo: vi.fn(), capture: vi.fn(), compositorFocus: true },
  native: { warpTo: vi.fn(), capture: vi.fn(), compositorFocus: false, activateOverlay: vi.fn(), focusTarget: vi.fn() },
  controller: { events: { on: vi.fn() }, targetHasFocus: true },
  sharedInput: { on: vi.fn(), injectCombo: vi.fn(), holdsKeys: true },
  sharedClipboard: { readText: vi.fn(() => 'shared') },
  sharedShortcuts: { register: vi.fn(() => true) },
  services: undefined as Record<string, unknown> | undefined,
}))
vi.mock('node:child_process', () => ({ execFileSync: mock.version }))
vi.mock('electron-overlay-window', () => ({ OverlayController: mock.controller }))
// input.ts resolves layout keycodes and polls the pointer through user32; the native module cannot load under vite.
vi.mock('./ms-windows/keyboard-layout', () => ({ layoutKeycode: (keycode: number) => keycode }))
vi.mock('./ms-windows/pointer-fallback', () => ({ loadWindowsPointerReaders: () => null }))
vi.mock('./input', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./input')>()),
  uiohookInput: mock.sharedInput,
}))
vi.mock('./common/electron', () => ({
  electronClipboard: mock.sharedClipboard,
  electronShortcuts: mock.sharedShortcuts,
}))
vi.mock('./linux/desktops/hyprland/backend', () => ({
  createHyprlandBackend: () => ({
    traits: { compositorFocus: mock.hyprland.compositorFocus },
    cursor: { warpTo: mock.hyprland.warpTo },
    capture: { captureGame: mock.hyprland.capture },
  }),
}))
vi.mock('./overlay-window-backend', () => ({
  createOverlayWindowBackend: () => ({
    services: mock.services,
    traits: { compositorFocus: mock.native.compositorFocus },
    cursor: { warpTo: mock.native.warpTo },
    capture: { captureGame: mock.native.capture },
    windowTracker: { activateOverlay: mock.native.activateOverlay, focusTarget: mock.native.focusTarget },
  }),
}))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  mock.services = undefined
  vi.stubGlobal('process', { ...process, platform: 'linux' })
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', 'test')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('defers the compositor query until a backend member is first used', async () => {
  const { platform } = await import('./platform')
  const { cursor, traits } = platform()
  expect(mock.version).not.toHaveBeenCalled()
  cursor.warpTo({ x: 1, y: 2 })
  expect(mock.hyprland.warpTo).toHaveBeenCalledWith({ x: 1, y: 2 })
  expect(traits.compositorFocus).toBe(true)
  expect(platform().id).toBe('hyprland')
  expect(mock.version).toHaveBeenCalledOnce()
})

it('routes to the native backend outside a Hyprland session', async () => {
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', '')
  const { platform } = await import('./platform')
  platform().cursor.warpTo({ x: 1, y: 2 })
  expect(mock.native.warpTo).toHaveBeenCalledWith({ x: 1, y: 2 })
  expect(platform().traits.compositorFocus).toBe(false)
  expect(platform().id).toBe('x11')
  expect(mock.version).not.toHaveBeenCalled()
})

it('subscribes to game window events and reads target focus without a compositor query', async () => {
  const { platform } = await import('./platform')
  const listener = () => {}
  platform().windowTracker.events.on('focus', listener)
  expect(mock.controller.events.on).toHaveBeenCalledWith('focus', listener)
  expect(platform().windowTracker.targetHasFocus).toBe(true)
  expect(mock.version).not.toHaveBeenCalled()
})

it.each([
  ['test', 'hyprland'],
  ['', 'native'],
] as const)('routes capture with its options to the selected backend (signature %j)', async (signature, routed) => {
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', signature)
  const other = routed === 'hyprland' ? 'native' : 'hyprland'
  const { platform } = await import('./platform')
  await platform().capture.captureGame({ skipFocusGate: true })
  expect(mock[routed].capture).toHaveBeenCalledWith({ skipFocusGate: true })
  expect(mock[other].capture).not.toHaveBeenCalled()
})

it('routes focus handoffs through the selected backend', async () => {
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', '')
  const { platform } = await import('./platform')
  platform().windowTracker.activateOverlay()
  platform().windowTracker.focusTarget()
  expect(mock.native.activateOverlay).toHaveBeenCalledOnce()
  expect(mock.native.focusTarget).toHaveBeenCalledOnce()
})

it('uses the shared input, shortcuts and clipboard when the backend supplies none', async () => {
  vi.stubGlobal('process', { ...process, platform: 'win32' })
  const { platform } = await import('./platform')
  const { input, shortcuts, clipboard } = platform()
  const callback = () => {}
  await input.injectCombo([29, 46])
  shortcuts.register('Ctrl+D', callback)
  expect(mock.sharedInput.injectCombo).toHaveBeenCalledWith([29, 46])
  expect(input.holdsKeys).toBe(true)
  expect(mock.sharedShortcuts.register).toHaveBeenCalledWith('Ctrl+D', callback)
  expect(clipboard.readText()).toBe('shared')
})

it('lets a backend replace one service and keeps the shared others', async () => {
  vi.stubGlobal('process', { ...process, platform: 'win32' })
  const readText = vi.fn(() => 'backend')
  mock.services = { clipboard: { readText } }
  const { platform } = await import('./platform')
  const { input, clipboard } = platform()
  expect(clipboard.readText()).toBe('backend')
  expect(mock.sharedClipboard.readText).not.toHaveBeenCalled()
  input.on('keydown', () => {})
  expect(mock.sharedInput.on).toHaveBeenCalledOnce()
})

it('selects the backend on the first input listener, not when input is destructured', async () => {
  const { platform } = await import('./platform')
  const { input } = platform()
  expect(mock.version).not.toHaveBeenCalled()
  input.on('mousemove', () => {})
  expect(mock.version).toHaveBeenCalledOnce()
})
