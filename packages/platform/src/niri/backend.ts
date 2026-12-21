import { screen } from 'electron'
import { OVERLAY_WINDOW_OPTS, OverlayController } from 'electron-overlay-window'
import { controllerTracker } from '../controller'
import { x11GameBounds } from '../native/bounds'
import { makeOverrideRedirect } from '../native/x11-override'
import { x11PointerRoot } from '../native/x11-pointer'
import { linkX11Transient } from '../native/x11-transient'
import { electronGameWindowSource } from '../native/window-source'
import { nameOverlayWindow } from '../overlay-identity'
import type { Backend } from '../types'
import { captureNiriGame } from './capture'
import { attachNiriOverlay, niriInputAllowed, placeOverlay, setNiriTargetTitles } from './tracker'

/** The pointer in Electron DIP.
 *
 *  Chromium's own read only moves when the pointer passes over one of our
 *  windows, and the game is an X11 client of its own - so over the game the
 *  cached position is stale, and a radial menu would open where the pointer
 *  used to be. The X server's answer is live. */
function pointerDip(): Electron.Point | null {
  const pointer = x11PointerRoot()
  if (!pointer) return null
  const display = screen.getDisplayNearestPoint({ x: pointer.x, y: pointer.y })
  const scale = display.scaleFactor || 1
  return { x: pointer.x / scale, y: pointer.y / scale }
}

/** niri over XWayland: the X11 tracker places the overlay over the game
 *  window, niri's IPC answers what X11 cannot see under a Wayland compositor
 *  - which window holds the focus and which workspace is on screen - and
 *  `grim` captures the game without a screen-sharing picker. */
export function createNiriBackend(): Backend {
  return {
    traits: { compositorFocus: false, dipCoordinates: false, commandKey: false, captureExcludesOverlays: false },
    capture: { captureGame: captureNiriGame, gameWindowSource: electronGameWindowSource },
    cursor: {
      screenPoint: () => pointerDip() ?? screen.getCursorScreenPoint(),
      trackerPoint: () => null,
      warpTo: () => {},
    },
    windowTracker: controllerTracker({
      gameBounds: () => x11GameBounds(),
      attach: (win, titles) => {
        attachNiriOverlay(win, titles)
        OverlayController.attachByTitles(win, titles)
      },
      setTargetTitles: (titles) => {
        setNiriTargetTitles(titles)
        OverlayController.setTargetTitles(titles)
      },
      focusOverlay: (win) => win.focus(),
      inputAllowed: niriInputAllowed,
      overlayWindowOptions: () => ({ ...OVERLAY_WINDOW_OPTS }),
      placeOverlay: (win, rect) => placeOverlay(win, rect),
      adoptOverlay: (win) => {
        // The compositor must not manage this window: niri tiles ordinary
        // X11 clients, so an overlay would end up wherever the layout puts
        // it instead of over the game. The main overlay window gets this
        // from the native tracker; the secondary ones have to ask for it
        // themselves, before they are first mapped.
        //
        // The name is what tells our windows apart from other X11
        // clients: under niri they all report the XWayland host's pid.
        nameOverlayWindow(win)
        try {
          makeOverrideRedirect(win.getNativeWindowHandle())
        } catch {
          // No native handle yet - the window is not created, so there is
          // nothing for the compositor to place.
        }
      },
      beforeOverlayShow: (win, gameTitle) => {
        try {
          linkX11Transient(win.getNativeWindowHandle(), gameTitle)
        } catch {
          // Keep the overlay usable if the native X11 backend is unavailable.
        }
      },
    }),
  }
}
