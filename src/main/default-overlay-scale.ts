/** Overlay scale for a first run on a display `height` DIP tall.
 *
 *  Pass the full height of the display, not its work area. The taskbar is not
 *  part of the work area, so a 1440p screen reports 1392 there and would miss
 *  its own step. */
export function defaultOverlayScale(height: number): number {
  if (height >= 2160) return 2
  if (height >= 1440) return 1.5
  return 1
}
