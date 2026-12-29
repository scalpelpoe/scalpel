import type { Point } from 'electron'
import { withXcb } from './xcb'

/** The pointer in physical pixels, asked from the X server on every call.
 *
 *  Chromium's X11 `getCursorScreenPoint` answers from a cache that only pointer
 *  events on Scalpel's own windows refresh, so it goes stale while the pointer
 *  is over the game. */
export function x11Pointer(): Point | null {
  return withXcb((session) => session.pointer())
}
