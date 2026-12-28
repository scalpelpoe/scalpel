import { expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ on: vi.fn() }))
vi.mock('electron', () => ({ app: { on: vi.fn() }, screen: {} }))
vi.mock('@scalpel/platform', () => ({
  platform: () => ({ windowTracker: { events: { on: vi.fn() } }, input: { on: mock.on } }),
}))
vi.mock('../desktop', () => ({ desktop: {} }))
vi.mock('../diagnostics', () => ({ guardNativeListener: (_name: string, fn: unknown) => fn }))
vi.mock('./geometry', () => ({ gameDipBounds: () => null }))
vi.mock('./focus', () => ({}))
vi.mock('./pin', () => ({}))
vi.mock('./snap-canvas', () => ({}))
vi.mock('./overlay-failure', () => ({}))
vi.mock('./linux-bounds', () => ({}))
vi.mock('./window', () => ({}))
import { installWindowingInputListeners } from './index'

// Listening selects the platform backend, which must wait for startup.
it('adds its mouse listeners once, during startup and not on import', () => {
  expect(mock.on).not.toHaveBeenCalled()
  installWindowingInputListeners()
  installWindowingInputListeners()
  expect(mock.on.mock.calls.map(([event]) => event)).toEqual(['mousemove', 'mousedown', 'mouseup'])
})
