import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  move: (_: { x: number; y: number }) => {},
  gameFocused: () => {},
  holder: null as unknown,
  takePointer: vi.fn(),
  releasePointer: vi.fn(),
}))
vi.mock('@scalpel/platform', () => ({
  platform: () => ({
    input: { on: (_: string, fn: typeof mock.move) => (mock.move = fn) },
    windowTracker: {
      events: { on: (_: string, fn: () => void) => (mock.gameFocused = fn) },
      takePointer: mock.takePointer,
      releasePointer: mock.releasePointer,
    },
  }),
}))
vi.mock('../diagnostics', () => ({ guardNativeListener: (_: string, fn: unknown) => fn }))
vi.mock('./focus', () => ({
  isInsideWindow: (win: { left: number }, x: number) => x >= win.left && x < win.left + 100,
}))
import { trackPointerOnly } from './pointer-only'

const makePad = (left: number) => Object.assign(new EventEmitter(), { left }) as unknown as BrowserWindow
const [left, right] = [makePad(0), makePad(200)]
trackPointerOnly(left)
trackPointerOnly(right)

beforeEach(() => {
  vi.useFakeTimers()
  mock.takePointer.mockImplementation((win) => (mock.holder = win))
  // The tracker reports the game focused once it has the pointer back.
  mock.releasePointer.mockImplementation(() => {
    mock.holder = null
    mock.gameFocused()
  })
})
afterEach(() => {
  mock.move({ x: 500, y: 0 })
  vi.useRealTimers()
})

it('gives the pointer to the pad under the cursor and back to the game when it leaves', () => {
  mock.move({ x: 50, y: 0 })
  mock.move({ x: 60, y: 0 })
  expect(mock.takePointer).toHaveBeenCalledOnce()
  expect(mock.holder).toBe(left)
  mock.move({ x: 250, y: 0 })
  expect(mock.holder).toBe(right)
  mock.move({ x: 150, y: 0 })
  expect(mock.holder).toBeNull()
  vi.runAllTimers()
  expect(mock.holder).toBeNull()
})

it('takes the pointer again after a paste, unless the pad is gone by then', () => {
  mock.move({ x: 50, y: 0 })
  mock.releasePointer()
  expect(mock.holder).toBeNull()
  vi.runAllTimers()
  expect(mock.holder).toBe(left)

  mock.releasePointer()
  left.emit('hide')
  vi.runAllTimers()
  expect(mock.holder).toBeNull()
})
