import { screen } from 'electron'
import { OverlayController } from 'electron-overlay-window'

/** The tracked game window in Electron DIP on X11.
 *
 *  Electron 32 exposes neither screenToDipPoint nor screenToDipRect on Linux,
 *  so the conversion matches the native overlay tracker's Linux one: the
 *  tracker's bounds are X11 root pixels, and the display's scale factor
 *  turns them into CSS pixels. */
export function x11GameBounds(): Electron.Rectangle | null {
  const tb = OverlayController.targetBounds
  if (!tb || tb.width <= 0 || tb.height <= 0) return null
  const display = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y })
  const scaleFactor = display.scaleFactor || 1
  return {
    x: Math.round(tb.x / scaleFactor),
    y: Math.round(tb.y / scaleFactor),
    width: Math.round(tb.width / scaleFactor),
    height: Math.round(tb.height / scaleFactor),
  }
}
