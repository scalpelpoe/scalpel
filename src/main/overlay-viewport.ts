import type { OverlayViewport } from '@scalpel/platform'

export type { OverlayViewport }

/** What the overlay asks for while it draws nothing. In practice the window is
 *  unmapped by then, so this only ever seeds the box before the first map --
 *  measured on Hyprland 0.56.2, which floors a floating window at 20x20 and
 *  centres it on the monitor until the first reconcile moves it. Asking for
 *  less than the floor just makes the code disagree with the compositor. */
export const IDLE_OVERLAY_VIEWPORT: OverlayViewport = { x: 0, y: 0, width: 20, height: 20 }

/** How much bigger than requested the overlay may stay before it is worth
 *  reconfiguring. Every change costs an `hyprctl` subprocess, and the renderer
 *  re-reports every 100 ms, so slide-in animations would otherwise fire a
 *  resize per frame. One grow on open, one shrink once the panel settles. */
export const VIEWPORT_SLACK = 96

function contains(outer: OverlayViewport, inner: OverlayViewport): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

/** Decide the viewport to apply, given what is applied today and what the
 *  renderer just asked for. Returns `current` when the change is not worth a
 *  compositor round trip; the caller only reconfigures on a new object. */
export function nextOverlayViewport(
  current: OverlayViewport | null,
  requested: OverlayViewport,
  slack: number = VIEWPORT_SLACK,
): OverlayViewport {
  if (!current) return requested
  // Growing is never optional: anything drawn outside the window is clipped.
  if (!contains(current, requested)) return requested
  // Shrinking is, up to the slack -- an overlay slightly larger than its panel
  // costs a few transparent pixels, a resize costs a subprocess.
  const waste = Math.max(
    requested.x - current.x,
    requested.y - current.y,
    current.x + current.width - (requested.x + requested.width),
    current.y + current.height - (requested.y + requested.height),
  )
  return waste > slack ? requested : current
}

/** Validate an IPC viewport payload. The renderer is trusted, but the numbers
 *  end up interpolated into a Lua script and handed to `win.setBounds`, so a
 *  NaN or a negative size must be rejected here rather than downstream. */
export function parseOverlayViewport(payload: unknown): OverlayViewport | null {
  if (!payload || typeof payload !== 'object') return null
  const { x, y, width, height } = payload as Record<string, unknown>
  if (![x, y, width, height].every((v) => typeof v === 'number' && Number.isFinite(v))) return null
  if ((width as number) <= 0 || (height as number) <= 0) return null
  return {
    x: Math.round(x as number),
    y: Math.round(y as number),
    width: Math.round(width as number),
    height: Math.round(height as number),
  }
}
