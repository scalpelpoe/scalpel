import type { BrowserWindow } from 'electron'
import { platform } from '@scalpel/platform'
import { guardNativeListener } from '../diagnostics'
import { isInsideWindow } from './focus'

const { input, windowTracker } = platform()

/** Long enough for a paste to reach the game before it loses the pointer again. */
const RETAKE_MS = 300

const windows = new Set<BrowserWindow>()
let hovered: BrowserWindow | null = null
let retakeTimer: ReturnType<typeof setTimeout> | null = null

function cancelRetake(): void {
  if (retakeTimer) clearTimeout(retakeTimer)
  retakeTimer = null
}

function release(): void {
  cancelRetake()
  hovered = null
  windowTracker.releasePointer()
}

/** Give `win`, an overlay that never takes the keyboard, the pointer while the
 *  cursor is over it. Only Linux ever needs that, and hit testing every mouse
 *  move is not free, so other platforms track nothing. */
export function trackPointerOnly(win: BrowserWindow): void {
  if (process.platform !== 'linux') return
  windows.add(win)
  win.on('hide', () => {
    if (hovered === win) release()
  })
  win.on('closed', () => {
    windows.delete(win)
    if (hovered === win) release()
  })
}

/** Called once during startup by `installWindowingInputListeners`. */
export function installPointerOnlyListener(): void {
  input.on(
    'mousemove',
    guardNativeListener('mousemove-pointer-only', (e) => {
      if (windows.size === 0) return
      let under: BrowserWindow | null = null
      for (const win of windows) if (isInsideWindow(win, e.x, e.y)) under = win
      if (under === hovered) return
      if (hovered) release()
      hovered = under
      if (under) windowTracker.takePointer(under)
    }),
  )
}

// Clicking a preset or pressing a macro hands the game back while the cursor is
// still over the pad. Take the pointer again, or the next click hits the game.
windowTracker.events.on(
  'focus',
  guardNativeListener('focus-pointer-only', () => {
    if (!hovered) return
    cancelRetake()
    retakeTimer = setTimeout(() => {
      retakeTimer = null
      if (hovered) windowTracker.takePointer(hovered)
    }, RETAKE_MS)
  }),
)
