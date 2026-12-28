// Mouse events for Windows sessions where uiohook's hook thread has died (#648).
//
// uiohook's low-level hooks live on one thread. On some machines that thread
// goes away after a successful start: no event ever arrives, stop() throws "An
// unknown hook error occurred", and start() is a no-op because the addon still
// believes it is running. The overlay then stays click-through and never sees a
// click outside it, so read the cursor and buttons directly instead.
//
// Wheel events have no polled equivalent, so stash scrolling stays unavailable.
import koffi from 'koffi'

export type PointerEventName = 'mousemove' | 'mousedown' | 'mouseup'

/** Pressed state of the left, right and middle buttons, in uiohook's 1-2-3 order. */
export type ButtonStates = readonly [boolean, boolean, boolean]

export interface PointerFallbackDeps {
  /** Cursor position in physical pixels, or null when it can't be read. */
  position(): { x: number; y: number } | null
  buttons(): ButtonStates
  emit(event: PointerEventName, payload: { x: number; y: number; button: number }): void
}

export interface PointerFallback {
  start(): void
  stop(): void
  /** Tell the watchdog the hook delivered a mouse event, so it is alive. */
  hookDelivered(): void
  /** Whether mouse events currently come from polling. */
  active(): boolean
}

/** How often to compare the cursor with the hook while the hook looks healthy. */
export const WATCH_MS = 500
/** How often to sample the pointer once the hook looks dead. */
export const POLL_MS = 16
/** Consecutive checks where the cursor moved unseen before the hook counts as
 *  dead. One is not enough: SetCursorPos moves the cursor without a hook event,
 *  and after a main-thread stall the timer can run before queued hook events. */
const MISSES_UNTIL_DEAD = 2

export function createPointerFallback(deps: PointerFallbackDeps): PointerFallback {
  let timer: ReturnType<typeof setTimeout> | null = null
  let last: { x: number; y: number } | null = null
  let seen: ButtonStates = [false, false, false]
  let reported: ButtonStates = seen
  let misses = 0
  let sawHookEvent = false
  let polling = false

  const schedule = (): void => {
    timer = setTimeout(tick, polling ? POLL_MS : WATCH_MS)
    timer.unref?.()
  }

  function watch(moved: boolean): void {
    if (sawHookEvent) misses = 0
    else if (moved) misses++
    sawHookEvent = false
    if (misses < MISSES_UNTIL_DEAD) return
    polling = true
    seen = deps.buttons()
    reported = seen
    console.warn('[input] mouse hook is not delivering events; polling the pointer instead')
  }

  function poll(point: { x: number; y: number }, moved: boolean): void {
    if (moved) deps.emit('mousemove', { ...point, button: 0 })
    // Report a button change one tick after it is seen. If the hook is alive
    // after all, its own event lands in between, ends polling, and the click
    // is not delivered twice.
    const before = reported
    const now = seen
    reported = now
    seen = deps.buttons()
    now.forEach((down, i) => {
      if (down !== before[i]) deps.emit(down ? 'mousedown' : 'mouseup', { ...point, button: i + 1 })
    })
  }

  function sample(): void {
    const point = deps.position()
    if (!point) return
    const moved = last !== null && (point.x !== last.x || point.y !== last.y)
    last = point
    if (polling) poll(point, moved)
    else watch(moved)
  }

  function tick(): void {
    try {
      sample()
    } finally {
      // A throwing listener must not end the loop, but one that called stop() must.
      if (timer) schedule()
    }
  }

  function reset(): void {
    if (timer) clearTimeout(timer)
    timer = null
    last = null
    misses = 0
    sawHookEvent = false
    polling = false
  }

  return {
    start: () => {
      if (!timer) schedule()
    },
    stop: reset,
    hookDelivered: () => {
      sawHookEvent = true
      misses = 0
      polling = false
    },
    active: () => polling,
  }
}

const VK_LBUTTON = 0x01
const VK_RBUTTON = 0x02
const VK_MBUTTON = 0x04
const SM_SWAPBUTTON = 23

/** GetCursorPos/GetAsyncKeyState readers, or null off Windows or when user32
 *  can't be bound. The process is per-monitor DPI aware, so positions are the
 *  same physical pixels the hook reports. */
export function loadWindowsPointerReaders(): Pick<PointerFallbackDeps, 'position' | 'buttons'> | null {
  if (process.platform !== 'win32') return null
  try {
    const user32 = koffi.load('user32.dll')
    const POINT = koffi.struct({ x: 'int32', y: 'int32' })
    const getCursorPos = user32.func('__stdcall', 'GetCursorPos', 'bool', [koffi.out(koffi.pointer(POINT))]) as (
      point: object,
    ) => boolean
    const getAsyncKeyState = user32.func('int16 GetAsyncKeyState(int vk)') as (vk: number) => number
    const getSystemMetrics = user32.func('int GetSystemMetrics(int index)') as (index: number) => number
    const down = (vk: number): boolean => getAsyncKeyState(vk) < 0
    return {
      position: () => {
        const point = { x: 0, y: 0 }
        return getCursorPos(point) ? point : null
      },
      buttons: () => {
        // GetAsyncKeyState reads physical buttons; the hook reports them after
        // the "swap primary and secondary buttons" setting.
        const swapped = getSystemMetrics(SM_SWAPBUTTON) !== 0
        const left = down(VK_LBUTTON)
        const right = down(VK_RBUTTON)
        return [swapped ? right : left, swapped ? left : right, down(VK_MBUTTON)]
      },
    }
  } catch {
    return null
  }
}
