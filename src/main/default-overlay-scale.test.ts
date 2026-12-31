import { describe, expect, it } from 'vitest'
import { defaultOverlayScale } from './default-overlay-scale'

describe('defaultOverlayScale', () => {
  it.each([
    [1080, 1],
    [1439, 1],
    [1440, 1.5],
    [2159, 1.5],
    [2160, 2],
  ])('%i DIP tall opens at %f', (height, scale) => {
    expect(defaultOverlayScale(height)).toBe(scale)
  })
})
