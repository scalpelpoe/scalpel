import { expect, it } from 'vitest'
import { mapPointBetweenRects, mapRectBetweenRects } from './coordinates'

it('round-trips the radial open point across fractional scaling and a negative monitor origin', () => {
  const compositor = { x: -2400, y: 100, width: 2400, height: 1350 }
  const dip = { x: -1920, y: 80, width: 1920, height: 1080 }
  const point = { x: -1800, y: 775 }
  expect(mapPointBetweenRects(point, compositor, dip)).toEqual({ x: -1440, y: 620 })
  expect(mapPointBetweenRects({ x: -1440, y: 620 }, dip, compositor)).toEqual(point)
})
it('rejects invalid coordinates and detached game geometry', () => {
  const rect = { x: 0, y: 0, width: 1920, height: 1080 }
  expect(mapPointBetweenRects({ x: NaN, y: 0 }, rect, rect)).toBeNull()
  expect(mapPointBetweenRects({ x: 0, y: 0 }, { ...rect, width: 0 }, rect)).toBeNull()
})

it('maps a rectangle between spaces with the same scale ratio as its origin', () => {
  const from = { x: -2400, y: 100, width: 2400, height: 1350 }
  const to = { x: -1920, y: 80, width: 1920, height: 1080 }
  expect(mapRectBetweenRects({ x: -1800, y: 775, width: 100, height: 50 }, from, to)).toEqual({
    x: -1440,
    y: 620,
    width: 80,
    height: 40,
  })
  expect(mapRectBetweenRects({ x: 0, y: 0, width: 1, height: 1 }, { ...from, width: 0 }, to)).toBeNull()
})
