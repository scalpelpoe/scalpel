import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const x = vi.hoisted(() => ({
  grabStatus: 0,
  events: [] as Buffer[],
  calls: [] as string[],
  sent: [] as Array<{ to: number; mask: number; detail: number }>,
  lost: 0,
  close: vi.fn(),
}))
vi.mock('./xcb', () => ({ openXcb: () => ({ handle: {}, close: x.close }) }))
vi.mock('koffi', () => {
  const functions: Record<string, (...args: never[]) => unknown> = {
    xcb_grab_keyboard_reply: () => {
      x.calls.push('grab')
      return Buffer.from([1, x.grabStatus])
    },
    xcb_ungrab_keyboard_checked: () => void x.calls.push('ungrab'),
    xcb_request_check: () => null,
    xcb_send_event_checked: (_connection: unknown, _propagate: number, to: number, mask: number, event: Buffer) =>
      void x.sent.push({ to, mask, detail: event[1] }),
    xcb_poll_for_event: () => x.events.shift() ?? null,
    xcb_connection_has_error: () => x.lost,
  }
  const func = (declaration: string) => functions[declaration.match(/xcb_\w+/)![0]] ?? (() => null)
  return {
    default: {
      load: () => ({ func }),
      struct: () => ({}),
      free: vi.fn(),
      decode: (value: Buffer, offset: number | string) => (typeof offset === 'number' ? value[offset] : value),
    },
  }
})
import { overlayKeyboard } from './overlay-keyboard'

const event = (type: number, detail: number) => {
  const value = Buffer.alloc(32)
  value[0] = type
  value[1] = detail
  return value
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(x, { grabStatus: 0, events: [], calls: [], sent: [], lost: 0 })
  x.close.mockClear()
})
afterEach(() => vi.useRealTimers())

it('passes keys to the overlay alone and always gives the keyboard back', () => {
  const keyboard = overlayKeyboard()
  // Another client, such as a hotkey that is still held, has the keyboard.
  x.grabStatus = 1
  keyboard.capture(7)
  keyboard.capture(7)
  vi.advanceTimersByTime(20)
  x.grabStatus = 0
  vi.advanceTimersByTime(10)
  const grabs = x.calls.length

  // A key press, its release and an unrelated MappingNotify.
  x.events.push(event(2, 38), event(3, 38), event(34, 0))
  vi.advanceTimersByTime(10)
  expect(x.calls).toHaveLength(grabs)
  // Mask 0 addresses the overlay's own client, so the window manager and the game see nothing.
  expect(x.sent).toEqual([
    { to: 7, mask: 0, detail: 38 },
    { to: 7, mask: 0, detail: 38 },
  ])

  keyboard.release()
  keyboard.release()
  expect(x.calls.at(-1)).toBe('ungrab')
  expect(x.close).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)

  // Losing the X connection lets go as well, and a later field can capture again.
  keyboard.capture(7)
  x.lost = 1
  vi.advanceTimersByTime(10)
  expect(x.close).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})
