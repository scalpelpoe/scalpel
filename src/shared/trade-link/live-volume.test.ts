import { describe, expect, it } from 'vitest'
import { clampLiveVolume } from './live-volume'

describe('clampLiveVolume', () => {
  it('keeps 0 to 100, clamps the rest, and falls back to 50 for anything else', () => {
    const given = [0, 37, 100, -5, 250, undefined, null, '80', Number.NaN]
    expect(given.map(clampLiveVolume)).toEqual([0, 37, 100, 0, 100, 50, 50, 50, 50])
  })
})
