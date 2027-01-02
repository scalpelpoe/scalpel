// Caps Lock state on Linux, read from the X server (XWayland under Wayland).
// XWayland only learns the state while one of its windows has keyboard focus,
// which is the only time wheel-click asks: the game is one of them.
import koffi from 'koffi'

const LOCK_MASK = 1 << 1

let reader: (() => boolean) | null | undefined

function open(): (() => boolean) | null {
  const lib = koffi.load('libX11.so.6')
  const XOpenDisplay = lib.func('void *XOpenDisplay(const char *name)')
  const XkbGetState = lib.func('int XkbGetState(void *display, unsigned int device, void *state)')
  const display = XOpenDisplay(null)
  if (!display) return null
  const XKB_CORE_KBD = 0x100
  // XkbStateRec is 18 bytes; locked_mods is at offset 9.
  const state = Buffer.alloc(32)
  return () => XkbGetState(display, XKB_CORE_KBD, state) === 0 && ((state[9] ?? 0) & LOCK_MASK) !== 0
}

export function capsLockOn(): boolean {
  if (reader === undefined) {
    try {
      reader = open()
    } catch {
      reader = null
    }
  }
  return reader?.() ?? false
}
