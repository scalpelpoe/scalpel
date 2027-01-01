import type { StatRoll } from './resolve'

export interface Range {
  min: number
  max: number
}

/** Corruption moves a unique's roll up to this far past its range, in both games. */
const OVER_ROLL = 0.22

/**
 * Width of each end that only corruption reaches, in percent. Fixed rather than to scale: a 90-100 mod reaches 70-122,
 * which would squeeze its normal range into a fifth of the track.
 */
const END_WIDTH = 20

export interface RollScale {
  range: Range
  /** The same as `range` when corruption can't move the roll. */
  limits: Range
  decimals: number
  /** Widths of the two ends in percent, 0 for none. */
  under: number
  over: number
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  // `+ 0` turns -0 into 0.
  return Math.round(value * factor) / factor + 0
}

/** Each end moves outward by its own size, so a negative range widens too: -4 over-rolls to -5. */
function corruptionLimits({ min, max, decimals }: StatRoll): Range {
  return {
    min: Math.min(min, roundTo(min - OVER_ROLL * Math.abs(min), decimals)),
    max: Math.max(max, roundTo(max + OVER_ROLL * Math.abs(max), decimals)),
  }
}

export function rollScale(statId: string, roll: StatRoll): RollScale {
  const range = { min: roll.min, max: roll.max }
  // An implicit keeps its roll.
  const limits = statId.startsWith('explicit.') ? corruptionLimits(roll) : range
  return {
    range,
    limits,
    decimals: roll.decimals,
    under: limits.min < range.min ? END_WIDTH : 0,
    over: limits.max > range.max ? END_WIDTH : 0,
  }
}

type Point = [number, number]

/** The track's corners as [value, percent]. Between two corners it runs evenly. */
function corners({ range, limits, under, over }: RollScale): Point[] {
  return [
    ...(under ? [[limits.min, 0] as Point] : []),
    [range.min, under],
    [range.max, 100 - over],
    ...(over ? [[limits.max, 100] as Point] : []),
  ]
}

/** Moves `x` from one side of the corner pairs to the other, stopping at both ends. */
function interpolate(points: Point[], x: number): number {
  if (x <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0)
  }
  return points[points.length - 1][1]
}

export const valueToPercent = (value: number, scale: RollScale): number => interpolate(corners(scale), value)

export function percentToValue(percent: number, scale: RollScale): number {
  // The ends stay exact: 29 for an averaged 28.5 would leave out the lowest roll.
  if (percent <= 0) return scale.limits.min
  if (percent >= 100) return scale.limits.max
  const flipped = corners(scale).map(([value, at]): Point => [at, value])
  return roundTo(interpolate(flipped, percent), scale.decimals)
}

export type Bound = 'min' | 'max'

/** What a handle at `value` puts in its box: it stops at the other one. */
export function boundFor(bound: Bound, value: number, other: number | null): number {
  if (other === null) return value
  return bound === 'min' ? Math.min(value, other) : Math.max(value, other)
}
