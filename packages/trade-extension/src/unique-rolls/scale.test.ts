import { describe, expect, it } from 'vitest'
import { boundFor, percentToValue, rollScale, valueToPercent } from './scale'

const explicit = (min: number, max: number, decimals = 0) => rollScale('explicit.stat_1', { min, max, decimals })

describe('rollScale', () => {
  it('moves each end outward by 22% of itself, as corruption does', () => {
    expect(explicit(90, 100)).toMatchObject({ limits: { min: 70, max: 122 }, under: 20, over: 20 })
    expect(explicit(1.5, 3, 1)).toMatchObject({ limits: { min: 1.2, max: 3.7 } })
    expect(explicit(-15, -5)).toMatchObject({ limits: { min: -18, max: -4 } })
    expect(explicit(-40, 40)).toMatchObject({ limits: { min: -49, max: 49 } })
  })
  it('has no end where that moves nothing', () => {
    expect(explicit(0, 60)).toMatchObject({ limits: { min: 0, max: 73 }, under: 0, over: 20 })
    expect(explicit(1, 2)).toMatchObject({ limits: { min: 1, max: 2 }, under: 0, over: 0 })
  })
  it('has none on an implicit', () => {
    const scale = rollScale('implicit.stat_1', { min: 90, max: 100, decimals: 0 })
    expect(scale).toMatchObject({ limits: { min: 90, max: 100 }, under: 0, over: 0 })
  })
})

describe('valueToPercent and percentToValue', () => {
  const scale = explicit(90, 100)
  it.each([
    [70, 0],
    [80, 10],
    [90, 20],
    [95, 50],
    [100, 80],
    [122, 100],
  ])('has %d at %d%%', (value, percent) => {
    expect(valueToPercent(value, scale)).toBeCloseTo(percent)
    expect(percentToValue(percent, scale)).toBe(value)
  })
  it('stops at the ends', () => {
    expect(valueToPercent(10, scale)).toBe(0)
    expect(valueToPercent(500, scale)).toBe(100)
    expect(percentToValue(-5, scale)).toBe(70)
    expect(percentToValue(105, scale)).toBe(122)
  })
  it('keeps an end that is an average as it is', () => {
    const averaged = rollScale('implicit.stat_1', { min: 26.5, max: 30.5, decimals: 0 })
    expect(percentToValue(0, averaged)).toBe(26.5)
    expect(percentToValue(100, averaged)).toBe(30.5)
    expect(percentToValue(50, averaged)).toBe(29)
  })
  it('gives decimals where the item has them', () => {
    expect(percentToValue(50, explicit(1.5, 3, 1))).toBe(2.3)
  })
})

describe('boundFor', () => {
  it('stops at the other one', () => {
    expect(boundFor('min', 99, 95)).toBe(95)
    expect(boundFor('min', 90, 95)).toBe(90)
    expect(boundFor('max', 91, 95)).toBe(95)
    expect(boundFor('max', 99, 95)).toBe(99)
  })
  it('takes any value without another one', () => expect(boundFor('min', 122, null)).toBe(122))
})
