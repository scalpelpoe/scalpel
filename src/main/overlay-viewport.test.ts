import { describe, expect, it } from 'vitest'
import { IDLE_OVERLAY_VIEWPORT, nextOverlayViewport, parseOverlayViewport } from './overlay-viewport'

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

describe('nextOverlayViewport', () => {
  it('adopts the first request', () => {
    expect(nextOverlayViewport(null, rect(10, 10, 100, 100))).toEqual(rect(10, 10, 100, 100))
  })

  it('grows whenever the request escapes the current box', () => {
    const current = rect(100, 0, 500, 500)
    // One pixel past the right edge is still clipping, so it must reconfigure.
    expect(nextOverlayViewport(current, rect(100, 0, 501, 500))).toEqual(rect(100, 0, 501, 500))
    expect(nextOverlayViewport(current, rect(99, 0, 500, 500))).toEqual(rect(99, 0, 500, 500))
  })

  it('keeps the current box while the request only rattles inside it', () => {
    const current = rect(100, 0, 500, 500)
    // A slide-in animation moves the panel by a few dozen px per tick.
    expect(nextOverlayViewport(current, rect(140, 8, 440, 480))).toBe(current)
  })

  it('shrinks once the waste passes the slack', () => {
    const current = rect(0, 0, 5120, 2160)
    const settled = rect(3249, 8, 1020, 2144)
    expect(nextOverlayViewport(current, settled)).toEqual(settled)
  })

  it('collapses to the idle box when the panel closes', () => {
    const current = rect(3249, 8, 1020, 2144)
    expect(nextOverlayViewport(current, IDLE_OVERLAY_VIEWPORT)).toEqual(IDLE_OVERLAY_VIEWPORT)
  })

  it('keeps the idle box at or above the compositor floor', () => {
    // Hyprland 0.56.2 refuses to make a floating window smaller than this, so
    // a smaller constant would describe a state that never exists.
    expect(IDLE_OVERLAY_VIEWPORT.width).toBeGreaterThanOrEqual(20)
    expect(IDLE_OVERLAY_VIEWPORT.height).toBeGreaterThanOrEqual(20)
  })
})

describe('parseOverlayViewport', () => {
  it('rounds a well-formed payload', () => {
    expect(parseOverlayViewport({ x: 3248.6, y: 7.2, width: 1019.4, height: 2143.8 })).toEqual(
      rect(3249, 7, 1019, 2144),
    )
  })

  it('rejects anything that cannot become a window rect', () => {
    expect(parseOverlayViewport(null)).toBeNull()
    expect(parseOverlayViewport({ x: 0, y: 0, width: 0, height: 100 })).toBeNull()
    expect(parseOverlayViewport({ x: 0, y: 0, width: -5, height: 100 })).toBeNull()
    expect(parseOverlayViewport({ x: Number.NaN, y: 0, width: 10, height: 10 })).toBeNull()
    expect(parseOverlayViewport({ x: 0, y: 0, width: 10 })).toBeNull()
  })
})
