import { describe, expect, it } from 'vitest'
import { trackerSpace } from './geometry'

describe('the space the tracker counts in', () => {
  it('reads a tracker that counts logical pixels', () => {
    expect(trackerSpace(1280, 1280, 1)).toBe('logical')
    expect(trackerSpace(1280, 1280, 2)).toBe('logical')
  })

  it("reads a tracker that counts the output's own pixels", () => {
    expect(trackerSpace(2560, 1280, 2)).toBe('physical')
  })

  it('accepts a fractional scale within pixel tolerance', () => {
    expect(trackerSpace(2559, 1706, 1.5)).toBe('physical')
  })

  it('refuses a tracker that describes another window', () => {
    expect(trackerSpace(999, 1280, 1)).toBeNull()
    expect(trackerSpace(999, 1280, 2)).toBeNull()
    expect(trackerSpace(1280, 0, 1)).toBeNull()
    expect(trackerSpace(1280, 1280, 0)).toBeNull()
  })
})
