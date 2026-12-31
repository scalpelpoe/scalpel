import { type BrowserWindow, type Point, screen } from 'electron'
import { OVERLAY_WINDOW_OPTS, OverlayController } from 'electron-overlay-window'
import { controllerTracker } from './common/controller'
import type { Backend, WindowTracker } from './types'
import { captureElectronGame } from './common/electron-capture'
import { adoptMacOverlay, focusMacGame, trackContentBounds } from './macos/native'
import { electronGameWindowSource } from './common/electron-window-source'
import { identityScreenDip, type ScreenDip } from './common/screen-dip'
import { warpWindowsCursorTo } from './ms-windows/cursor'
import { windowsScreenDip } from './ms-windows/dip'
import { activeWindowHandoff } from './linux/common/x11-xwayland/active-window'
import { x11ScaleFactorAt, x11ScreenDip } from './linux/common/x11-xwayland/dip'
import { x11Pointer } from './linux/common/x11-xwayland/pointer'
import { overlayKeyboard } from './linux/common/x11-xwayland/overlay-keyboard'
import { linkX11Transient } from './linux/common/x11-xwayland/transient'
import { captureNiriGame, setNiriTargetTitles } from './linux/desktops/niri/capture'
import { niriSession } from './linux/desktops/niri/session'
import { currentEnv } from './select'

/** The pointer in Electron DIP. X11 reads it from the server and scales it like
 *  `gameBounds`, because callers compare the two. */
function screenPoint(id: OverlayWindowBackendId): Point {
  if (id !== 'x11') return screen.getCursorScreenPoint()
  let pointer: Point | null = null
  try {
    pointer = x11Pointer()
  } catch {
    // Fall back to Electron if the X11 binding is unavailable.
  }
  if (!pointer) return screen.getCursorScreenPoint()
  const { x, y } = OverlayController.targetBounds ?? { x: 0, y: 0 }
  const scaleFactor = x11ScaleFactorAt({ x, y })
  return { x: Math.floor(pointer.x / scaleFactor), y: Math.floor(pointer.y / scaleFactor) }
}

const WLROOTS_WATCH_MS = 150

/** Native X11 focus requests followed by the `_NET_ACTIVE_WINDOW` handoff that
 *  lets the overlay take clicks from a fullscreen Wine game. On wlroots, skip
 *  native `xcb_set_input_focus` so the XWM does not bounce focus back and fire
 *  an Electron blur that hides the overlay; publishing `_NET_ACTIVE_WINDOW`
 *  alone releases Wine's fullscreen pointer grab. Only the page gets focus
 *  there, and an X keyboard grab brings it the keys while it wants them. */
function x11FocusHandoff(): Pick<
  WindowTracker,
  | 'attach'
  | 'setTargetTitles'
  | 'activateOverlay'
  | 'focusTarget'
  | 'overlayActive'
  | 'takePointer'
  | 'releasePointer'
  | 'captureKeyboard'
> {
  const handoff = activeWindowHandoff()
  const keyboard = overlayKeyboard()
  let overlayWin: BrowserWindow | null = null
  let overlay = 0
  let gameTitles: string[] = []
  let wlrootsHandoff = false
  /** The handoff is for a `pointerOnly` overlay and not the main one. */
  let pointerTaken = false
  let keyboardWanted = false
  let watchTimer: ReturnType<typeof setInterval> | null = null
  let detachHooked = false

  const stopWatch = () => {
    if (!watchTimer) return
    clearInterval(watchTimer)
    watchTimer = null
  }

  const syncKeyboard = () => {
    try {
      if (wlrootsHandoff && !pointerTaken && keyboardWanted) keyboard.capture(overlay)
      else keyboard.release()
    } catch {
      // Without the X11 binding the keys stay with the game.
    }
  }

  const startWlrootsHandoff = () => {
    const starting = !wlrootsHandoff
    wlrootsHandoff = true
    startWatch()
    syncKeyboard()
    if (starting) overlayWin?.focusOnWebView()
  }

  const endWlrootsHandoff = () => {
    const ending = wlrootsHandoff && !pointerTaken
    wlrootsHandoff = false
    stopWatch()
    syncKeyboard()
    // The page then stops counting as typed in, which resumes the hotkeys.
    if (ending && overlayWin && !overlayWin.isDestroyed()) overlayWin.blurWebView()
  }

  const pollWlrootsHandoff = () => {
    let stillActive = false
    try {
      stillActive = handoff.ownsActiveWindow()
    } catch {
      stillActive = false
    }
    if (stillActive) return
    endWlrootsHandoff()
    // On wlroots the overlay never held X input focus, so switching to another
    // app fires neither an Electron blur nor a second tracker blur while
    // `targetHasFocus` was already false. Hide once the WM leaves the game.
    if (!OverlayController.targetHasFocus && overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.hide()
    }
  }

  const startWatch = () => {
    if (watchTimer) return
    watchTimer = setInterval(pollWlrootsHandoff, WLROOTS_WATCH_MS)
    watchTimer.unref?.()
  }

  const releasePointer = () => {
    if (!wlrootsHandoff || !pointerTaken) return
    endWlrootsHandoff()
    try {
      handoff.toGame()
    } catch {
      // Nothing was published if the X11 binding is unavailable.
    }
  }

  return {
    overlayActive: () => {
      if (!wlrootsHandoff) return false
      try {
        if (handoff.ownsActiveWindow()) return true
      } catch {}
      endWlrootsHandoff()
      return false
    },
    attach: (win, titles) => {
      overlayWin = win
      overlay = win.getNativeWindowHandle().readUInt32LE(0)
      gameTitles = titles
      win.once?.('closed', () => endWlrootsHandoff())
      if (!detachHooked) {
        detachHooked = true
        // Clear any wlroots handoff before OverlayController's own detach
        // listener calls hide(), so the hide is not suppressed.
        OverlayController.events?.prependListener?.('detach', () => {
          endWlrootsHandoff()
          try {
            handoff.toGame()
          } catch {}
        })
      }
      OverlayController.attachByTitles(win, titles)
    },
    setTargetTitles: (titles) => {
      gameTitles = titles
      OverlayController.setTargetTitles(titles)
    },
    activateOverlay: () => {
      let wlroots = false
      try {
        wlroots = handoff.isWlroots()
      } catch {
        // Keep the standard native focus path when the X11 binding is unavailable.
      }
      if (wlroots) {
        // The handoff starts from the game, so end one a pad holds first.
        releasePointer()
        pointerTaken = false
        if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setIgnoreMouseEvents(false)
        try {
          if (overlay && handoff.toOverlay(overlay, gameTitles)) startWlrootsHandoff()
        } catch {
          // Keep click-through disabled if the X11 binding is unavailable.
        }
        return
      }
      OverlayController.activateOverlay()
      try {
        if (overlay) handoff.toOverlay(overlay, gameTitles)
      } catch {
        // Keep the native focus request if the X11 binding is unavailable.
      }
    },
    takePointer: (win) => {
      if (wlrootsHandoff) return
      try {
        if (!handoff.isWlroots()) return
        if (!handoff.toOverlay(win.getNativeWindowHandle().readUInt32LE(0), gameTitles)) return
        wlrootsHandoff = true
        pointerTaken = true
        startWatch()
      } catch {
        // The game keeps the pointer if the X11 binding is unavailable.
      }
    },
    releasePointer,
    focusTarget: () => {
      const wasWlroots = wlrootsHandoff
      if (wasWlroots) endWlrootsHandoff()
      if (wasWlroots) {
        if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setIgnoreMouseEvents(true)
      } else {
        OverlayController.focusTarget()
      }
      try {
        handoff.toGame()
      } catch {
        // Keep the native focus request if the X11 binding is unavailable.
      }
    },
    captureKeyboard: (wanted) => {
      keyboardWanted = wanted
      syncKeyboard()
    },
  }
}

/** Overlays as non-activating panels: they take clicks and typing while the game
 *  stays the active app, and can be shown over a fullscreen game. */
function macOverlay(): Pick<
  WindowTracker,
  'attach' | 'overlayWindowOptions' | 'adoptOverlay' | 'focusOverlay' | 'focusTarget'
> {
  return {
    attach: (win, titles) => {
      trackContentBounds()
      OverlayController.attachByTitles(win, titles)
    },
    overlayWindowOptions: () => ({ ...OVERLAY_WINDOW_OPTS, type: 'panel' }),
    adoptOverlay: adoptMacOverlay,
    focusOverlay: (win) => win.focus(),
    focusTarget: focusMacGame,
  }
}

/** Electron-capture overlay backends: the native tracker with per-OS DIP/cursor. */
export type OverlayWindowBackendId = 'windows' | 'macos' | 'x11'

/** electron-overlay-window's native tracker with Electron capture. OS-only
 *  details are supplied by the per-OS modules. Cursor warping is implemented on
 *  Windows only. */
export function createOverlayWindowBackend(id: OverlayWindowBackendId): Backend {
  const dip: ScreenDip = id === 'windows' ? windowsScreenDip : id === 'x11' ? x11ScreenDip : identityScreenDip
  const niri = id === 'x11' && niriSession(currentEnv())
  const windowTracker = controllerTracker({
    gameBounds: (win = null) => {
      const tb = OverlayController.targetBounds
      if (!tb || tb.width <= 0 || tb.height <= 0) return null
      return dip.rect(tb, win)
    },
    attach: (win, titles) => OverlayController.attachByTitles(win, titles),
    focusOverlay: (win) => win.focus(),
    inputAllowed: () => true,
    overlayWindowOptions: () => ({ ...OVERLAY_WINDOW_OPTS }),
    adoptOverlay: () => {},
    beforeOverlayShow: (win, gameTitle, pointerOnly) => {
      if (id !== 'x11') return
      try {
        linkX11Transient(win.getNativeWindowHandle(), gameTitle, pointerOnly)
      } catch {
        // Keep the overlay usable if the native X11 backend is unavailable.
      }
    },
    ...(id === 'x11' ? x11FocusHandoff() : {}),
    ...(id === 'macos' ? macOverlay() : {}),
  })
  if (niri) {
    const attach = windowTracker.attach
    const setTargetTitles = windowTracker.setTargetTitles
    windowTracker.attach = (win, titles) => {
      setNiriTargetTitles(titles)
      attach(win, titles)
    }
    windowTracker.setTargetTitles = (titles) => {
      setNiriTargetTitles(titles)
      setTargetTitles(titles)
    }
  }
  return {
    traits: { compositorFocus: false, dipCoordinates: id === 'macos', commandKey: id === 'macos' },
    capture: {
      captureGame: niri ? captureNiriGame : (opts) => captureElectronGame(opts, dip),
      gameWindowSource: electronGameWindowSource,
    },
    cursor: {
      screenPoint: () => screenPoint(id),
      trackerPoint: () => null,
      warpTo: (point) => {
        if (id === 'windows') warpWindowsCursorTo(point)
      },
    },
    windowTracker,
  }
}
