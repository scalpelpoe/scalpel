import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type ButtonStates, createPointerFallback, POLL_MS, WATCH_MS } from './windows-pointer-fallback'

function setup() {
  const state = {
    point: { x: 0, y: 0 } as { x: number; y: number } | null,
    buttons: [false, false, false] as ButtonStates,
  }
  const emit = vi.fn()
  const fallback = createPointerFallback({ position: () => state.point, buttons: () => state.buttons, emit })
  let x = 0
  const moveAndWait = (ms: number): void => {
    state.point = { x: ++x, y: 0 }
    vi.advanceTimersByTime(ms)
  }
  /** Start, then move the cursor with a silent hook until polling takes over. */
  const killHook = (): void => {
    fallback.start()
    vi.advanceTimersByTime(WATCH_MS)
    moveAndWait(WATCH_MS)
    moveAndWait(WATCH_MS)
  }
  return { state, emit, fallback, moveAndWait, killHook }
}

describe('createPointerFallback', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('stays silent while the hook delivers events', () => {
    const { fallback, moveAndWait, emit } = setup()
    fallback.start()
    for (let i = 0; i < 10; i++) {
      fallback.hookDelivered()
      moveAndWait(WATCH_MS)
    }
    expect(fallback.active()).toBe(false)
    expect(emit).not.toHaveBeenCalled()
  })

  it('does not treat a still cursor as a dead hook', () => {
    const { fallback } = setup()
    fallback.start()
    vi.advanceTimersByTime(WATCH_MS * 20)
    expect(fallback.active()).toBe(false)
  })

  it('tolerates one unseen move, such as a SetCursorPos warp', () => {
    const { fallback, moveAndWait } = setup()
    fallback.start()
    vi.advanceTimersByTime(WATCH_MS)
    moveAndWait(WATCH_MS)
    fallback.hookDelivered()
    moveAndWait(WATCH_MS)
    moveAndWait(WATCH_MS)
    expect(fallback.active()).toBe(false)
  })

  it('emits moves and button edges once the hook is dead', () => {
    const { fallback, state, emit, killHook } = setup()
    killHook()
    expect(fallback.active()).toBe(true)
    expect(emit).not.toHaveBeenCalled()

    state.point = { x: 50, y: 60 }
    vi.advanceTimersByTime(POLL_MS)
    expect(emit.mock.calls).toEqual([['mousemove', { x: 50, y: 60, button: 0 }]])

    emit.mockClear()
    state.buttons = [true, false, false]
    vi.advanceTimersByTime(POLL_MS * 3)
    state.buttons = [false, false, true]
    vi.advanceTimersByTime(POLL_MS * 2)
    expect(emit.mock.calls).toEqual([
      ['mousedown', { x: 50, y: 60, button: 1 }],
      ['mouseup', { x: 50, y: 60, button: 1 }],
      ['mousedown', { x: 50, y: 60, button: 3 }],
    ])
  })

  it('does not report a button already held when polling takes over as a press', () => {
    const { state, emit, killHook } = setup()
    state.buttons = [true, false, false]
    killHook()
    vi.advanceTimersByTime(POLL_MS * 2)
    expect(emit).not.toHaveBeenCalled()
  })

  it('hands back to the hook as soon as it delivers again', () => {
    const { fallback, state, emit, killHook } = setup()
    killHook()
    fallback.hookDelivered()
    state.buttons = [true, false, false]
    state.point = { x: 99, y: 99 }
    vi.advanceTimersByTime(WATCH_MS)
    expect(fallback.active()).toBe(false)
    expect(emit).not.toHaveBeenCalled()
  })

  it('leaves a click to the hook when both see it', () => {
    const { fallback, state, emit, killHook } = setup()
    killHook()
    state.buttons = [true, false, false]
    vi.advanceTimersByTime(POLL_MS)
    fallback.hookDelivered()
    vi.advanceTimersByTime(WATCH_MS * 2)
    expect(emit).not.toHaveBeenCalled()
  })

  it('stops, including from inside a listener', () => {
    const { fallback, state, emit, killHook } = setup()
    killHook()
    emit.mockImplementation(() => fallback.stop())
    state.point = { x: 50, y: 60 }
    vi.advanceTimersByTime(WATCH_MS * 5)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
