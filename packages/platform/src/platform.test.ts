import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({
  version: vi.fn(() => '{"tag":"v0.56.0"}'),
  hyprland: { warpTo: vi.fn(), capture: vi.fn(), compositorFocus: true },
  niri: { warpTo: vi.fn(), capture: vi.fn(), compositorFocus: false },
  native: { warpTo: vi.fn(), capture: vi.fn(), compositorFocus: false, activateOverlay: vi.fn(), focusTarget: vi.fn() },
  controller: { events: { on: vi.fn() }, targetHasFocus: true },
}))
vi.mock('node:child_process', () => ({ execFileSync: mock.version }))
vi.mock('electron-overlay-window', () => ({ OverlayController: mock.controller }))
// input.ts resolves layout keycodes through user32; the native module cannot load under vite.
vi.mock('./native/windows-keyboard-layout', () => ({ layoutKeycode: (keycode: number) => keycode }))
vi.mock('./hyprland/backend', () => ({
  createHyprlandBackend: () => ({
    traits: { compositorFocus: mock.hyprland.compositorFocus },
    cursor: { warpTo: mock.hyprland.warpTo },
    capture: { captureGame: mock.hyprland.capture },
  }),
}))
vi.mock('./native/backend', () => ({
  createNativeBackend: () => ({
    traits: { compositorFocus: mock.native.compositorFocus },
    cursor: { warpTo: mock.native.warpTo },
    capture: { captureGame: mock.native.capture },
    windowTracker: { activateOverlay: mock.native.activateOverlay, focusTarget: mock.native.focusTarget },
  }),
}))
vi.mock('./niri/backend', () => ({
  createNiriBackend: () => ({
    traits: { compositorFocus: mock.niri.compositorFocus },
    cursor: { warpTo: mock.niri.warpTo },
    capture: { captureGame: mock.niri.capture },
  }),
}))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal('process', { ...process, platform: 'linux' })
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', 'test')
  // The runtime directory is where niri's socket lives: an empty one keeps
  // the selection independent of the machine the suite runs on.
  vi.stubEnv('XDG_RUNTIME_DIR', '')
  vi.stubEnv('NIRI_SOCKET', '')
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

it('routes to the niri backend inside a niri session', async () => {
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', '')
  vi.stubEnv('NIRI_SOCKET', '/run/user/1000/niri.wayland-2')
  const { platform } = await import('./platform')
  platform().cursor.warpTo({ x: 1, y: 2 })
  expect(mock.niri.warpTo).toHaveBeenCalledWith({ x: 1, y: 2 })
  expect(mock.native.warpTo).not.toHaveBeenCalled()
  expect(platform().id).toBe('niri')
  expect(mock.version).not.toHaveBeenCalled()
})
