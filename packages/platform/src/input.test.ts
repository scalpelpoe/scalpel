import { beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ calls: [] as string[], tap: vi.fn() }))
vi.mock('uiohook-napi', () => ({
  EventType: {},
  UiohookKey: { Ctrl: 29, Shift: 42, C: 46 },
  uIOhook: {
    on: vi.fn(),
    keyTap: mock.tap,
    keyToggle: (key: number, state: string) => mock.calls.push(`${key} ${state}`),
  },
}))
vi.mock('./macos/native', () => ({ gateOnAccessibility: (hook: unknown) => hook }))
vi.mock('./macos/keys', () => ({ syncGameModifiers: (keys: unknown) => keys }))
vi.mock('./ms-windows/keyboard-layout', () => ({ layoutKeycode: (keycode: number) => keycode }))
vi.mock('./ms-windows/pointer-fallback', () => ({ loadWindowsPointerReaders: () => null }))
import { uiohookInput } from './input'

beforeEach(() => {
  mock.calls.length = 0
  mock.tap.mockReset().mockImplementation((key: number) => mock.calls.push(`${key} tap`))
})

it('holds the modifiers around the main key of a combo', async () => {
  await uiohookInput.injectCombo([29, 42, 46])
  expect(mock.calls).toEqual(['29 down', '42 down', '46 tap', '42 up', '29 up'])
})

it('releases the modifiers when the main key fails', async () => {
  mock.tap.mockImplementation(() => {
    throw new Error('hook failed')
  })
  await expect(uiohookInput.injectCombo([29, 42, 46])).rejects.toThrow('hook failed')
  expect(mock.calls).toEqual(['29 down', '42 down', '42 up', '29 up'])
})
