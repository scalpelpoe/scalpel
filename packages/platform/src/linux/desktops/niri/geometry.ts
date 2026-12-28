/** How many pixels the tracker and the compositor may disagree by. */
export const SIZE_TOLERANCE_PX = 2

/** The space the X11 tracker counts in.
 *
 *  The tracker counts the X root's pixels, niri counts its logical ones, and
 *  a compositor that leaves its XWayland clients unscaled makes the two
 *  differ by the output's scale. Which one the tracker reports cannot be read
 *  up front, but the game's own size settles it: the tracker and niri have to
 *  describe the same window, and only one of the two readings does. */
export type TrackerSpace = 'logical' | 'physical'

export function trackerSpace(trackerWidth: number, gameWidth: number, scale: number): TrackerSpace | null {
  if (gameWidth <= 0 || !Number.isFinite(scale) || scale <= 0) return null
  if (Math.abs(trackerWidth - gameWidth) <= SIZE_TOLERANCE_PX) return 'logical'
  if (Math.abs(trackerWidth - gameWidth * scale) <= SIZE_TOLERANCE_PX) return 'physical'
  return null
}
