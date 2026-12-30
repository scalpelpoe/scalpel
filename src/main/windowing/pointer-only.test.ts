import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  move: (_: { x: number; y: number }) => {},
  gameFocused: () => {},
  holder: null as unknown,
  takePointer: vi.fn(),
  releasePointer: vi.fn(),
  isInside: vi.fn((win: { left: number }, x: number) => x >= win.left && x < win.left + 100),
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
vi.mock('./focus', () => ({ isInsideWindow: mock.isInside }))
import { installPointerOnlyListener, trackPointerOnly } from './pointer-only'

const makePad = (left: number) => Object.assign(new EventEmitter(), { left }) as unknown as BrowserWindow
const [left, right] = [makePad(0), makePad(200)]
const platformName = vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
installPointerOnlyListener()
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

it.each(['win32', 'darwin'] as const)('does no hit testing for a pad on %s', (os) => {
  platformName.mockReturnValue(os)
  const pad = makePad(1000)
  trackPointerOnly(pad)
  platformName.mockReturnValue('linux')
  mock.isInside.mockClear()
  mock.takePointer.mockClear()
  mock.move({ x: 1050, y: 0 })
  expect(mock.isInside).not.toHaveBeenCalledWith(pad, expect.anything(), expect.anything())
  expect(mock.takePointer).not.toHaveBeenCalled()
})
