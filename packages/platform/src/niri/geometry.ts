import { mapRectBetweenRects } from '../coordinates'
import type { NiriOutput } from './policy'

/** A rectangle in one pixel space. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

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

/** The space the tracker counts in, or null when neither reading fits the
 *  game's size - which means the tracker is looking at another window. */
export function trackerSpace(trackerWidth: number, gameWidth: number, scale: number): TrackerSpace | null {
  if (gameWidth <= 0) return null
  if (Math.abs(trackerWidth - gameWidth) <= SIZE_TOLERANCE_PX) return 'logical'
  if (Math.abs(trackerWidth - gameWidth * scale) <= SIZE_TOLERANCE_PX) return 'physical'
  return null
}

/** The output a tracked rectangle sits on, and the space the tracker counts
 *  in. The rectangle is the game's, in the tracker's pixels. */
export function locateTracked(
  tracked: Rect,
  gameWidth: number,
  outputs: NiriOutput[],
): { output: NiriOutput; space: TrackerSpace } | null {
  for (const output of outputs) {
    const space = trackerSpace(tracked.width, gameWidth, output.logical.scale)
    if (!space) continue
    const area = space === 'logical' ? output.logical : output.physical
    if (contains(area, tracked)) return { output, space }
  }
  return null
}

/** The rectangle in the output's physical pixels, which is what a screen grab
 *  takes. */
export function toPhysical(output: NiriOutput, rect: Rect, space: TrackerSpace): Rect {
  if (space === 'physical') return rect
  return mapRectBetweenRects(rect, output.logical, output.physical) ?? rect
}

/** The rectangle in niri's logical pixels, which is what the compositor moves
 *  windows to. */
export function toLogical(output: NiriOutput, rect: Rect, space: TrackerSpace): Rect {
  if (space === 'logical') return rect
  return mapRectBetweenRects(rect, output.physical, output.logical) ?? rect
}

function contains(area: Rect, rect: Rect): boolean {
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  return cx >= area.x && cx < area.x + area.width && cy >= area.y && cy < area.y + area.height
}
