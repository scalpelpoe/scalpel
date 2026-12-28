import { BrowserWindow, desktopCapturer, type Rectangle, screen, systemPreferences } from 'electron'
import {
  type AttachEvent,
  type FullscreenEvent,
  type MoveresizeEvent,
  OverlayController,
} from 'electron-overlay-window'

// ─── Accessibility ────────────────────────────────────────────────────────────

const ACCESSIBILITY_POLL_MS = 2000

/** Wraps a hook that cannot start until the user grants Accessibility. The
 *  overlay library shows the system prompt on attach, so this only waits for
 *  the answer: `start` runs as soon as the permission is there, without a
 *  relaunch. */
export function gateOnAccessibility(
  hook: { start: () => void; stop: () => void },
  trusted: () => boolean = () => systemPreferences.isTrustedAccessibilityClient(false),
): { start: () => void; stop: () => void } {
  let running = false
  let timer: ReturnType<typeof setInterval> | null = null
  const clear = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }
  const begin = (): void => {
    hook.start()
    running = true
  }
  return {
    start: () => {
      if (running || timer) return
      if (trusted()) {
        begin()
        return
      }
      console.warn('[input] waiting for Accessibility permission')
      timer = setInterval(() => {
        if (!trusted()) return
        clear()
        try {
          begin()
        } catch (error) {
          console.error('[input] hook failed to start after Accessibility was granted:', error)
        }
      }, ACCESSIBILITY_POLL_MS)
    },
    stop: () => {
      clear()
      if (!running) return
      running = false
      hook.stop()
    },
  }
}

// ─── Screen Recording ─────────────────────────────────────────────────────────

let askedForScreenRecording = false

/** Whether game pixels can be read. Without the permission macOS returns frames
 *  with the game missing, and every capture attempt may prompt, so ask once per
 *  run and report failure until it is granted. */
export function screenRecordingAllowed(): boolean {
  if (process.platform !== 'darwin') return true
  if (systemPreferences.getMediaAccessStatus('screen') === 'granted') return true
  if (!askedForScreenRecording) {
    askedForScreenRecording = true
    void desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {})
  }
  return false
}

// ─── Title bar ────────────────────────────────────────────────────────────────

/** The part of a game window the game draws into. The accessibility API reports
 *  the whole window. A fullscreen window has no title bar, and neither does a
 *  borderless one that covers its display. Fullscreen can't be told from the
 *  bounds alone: below a camera notch they match a maximized window's. */
export function contentBounds(
  win: Rectangle,
  display: Rectangle,
  titleBarHeight: number,
  fullscreen: boolean,
): Rectangle {
  const coversDisplay = win.y <= display.y && win.height >= display.height
  if (fullscreen || coversDisplay || win.height <= titleBarHeight) return win
  return { x: win.x, y: win.y + titleBarHeight, width: win.width, height: win.height - titleBarHeight }
}

function measureTitleBar(): number {
  const probe = new BrowserWindow({ width: 400, height: 300, show: false })
  const height = probe.getSize()[1] - probe.getContentSize()[1]
  probe.destroy()
  return height
}

/** Reports tracker events with content bounds, to the controller itself and to
 *  every listener. The library's own `hasTitleBarOnMac` moves only the main
 *  overlay window, and does so in fullscreen too, leaving `targetBounds` and
 *  every hit test that reads it a title bar out of step. The native events are
 *  read-only, so each is replaced rather than edited.
 *
 *  On a fullscreen change the library also moves the overlay to the primary
 *  display, so the game's bounds are reported again after it. */
export function trackContentBounds(titleBarHeight = measureTitleBar()): void {
  const { events } = OverlayController
  const emit = events.emit.bind(events)
  let fullscreen = false
  let bounds: Rectangle | null = null
  const content = (win: Rectangle): Rectangle =>
    contentBounds(win, screen.getDisplayMatching(win).bounds, titleBarHeight, fullscreen)
  events.emit = (name: string | symbol, ...args: unknown[]): boolean => {
    if (name === 'fullscreen') {
      fullscreen = (args[0] as FullscreenEvent).isFullscreen
      const handled = emit(name, ...args)
      if (bounds) emit('moveresize', content(bounds))
      return handled
    }
    if (name !== 'attach' && name !== 'moveresize') return emit(name, ...args)
    const event = args[0] as MoveresizeEvent & Partial<AttachEvent>
    if (name === 'attach') fullscreen = event.isFullscreen === true
    bounds = { x: event.x, y: event.y, width: event.width, height: event.height }
    return emit(name, { ...event, ...content(bounds) })
  }
}

// ─── Overlay windows ──────────────────────────────────────────────────────────

const overlays = new WeakSet<BrowserWindow>()

/** Lets an overlay appear in the game's fullscreen space. */
export function adoptMacOverlay(win: BrowserWindow): void {
  overlays.add(win)
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
}

/** Returns keyboard input to the game. Overlays are panels, which take keys
 *  while the game stays the active app, so activating the game is not enough. */
export function focusMacGame(): void {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && overlays.has(focused)) focused.blur()
  OverlayController.focusTarget()
}
