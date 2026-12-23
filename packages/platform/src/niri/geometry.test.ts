import { describe, expect, it } from 'vitest'
import { locateTracked, toLogical, toPhysical, trackerSpace } from './geometry'
import type { NiriOutput } from './policy'

const output = (scale: number, x = 0): NiriOutput => ({
  name: 'DP-2',
  logical: { x, y: 0, width: 2560, height: 1440, scale },
  physical: { x: x * scale, y: 0, width: 2560 * scale, height: 1440 * scale },
})

describe('the space the tracker counts in', () => {
  it('reads a tracker that counts logical pixels', () => {
    expect(trackerSpace(2560, 2560, 1)).toBe('logical')
    expect(trackerSpace(2560, 2560, 2)).toBe('logical')
  })

  it("reads a tracker that counts the output's own pixels", () => {
    expect(trackerSpace(5120, 2560, 2)).toBe('physical')
  })

  it('refuses a tracker that describes another window', () => {
    expect(trackerSpace(1920, 2560, 1)).toBeNull()
    expect(trackerSpace(1920, 2560, 2)).toBeNull()
    expect(trackerSpace(2560, 0, 1)).toBeNull()
  })
})

describe('the output a tracked window sits on', () => {
  it('finds the output and the space together', () => {
    const located = locateTracked({ x: 0, y: 0, width: 5120, height: 2160 }, 2560, [output(2)])
    expect(located?.space).toBe('physical')
    expect(located?.output.name).toBe('DP-2')
  })

  it('finds a window that is on the second monitor', () => {
    const located = locateTracked({ x: 2560, y: 0, width: 2560, height: 1440 }, 2560, [output(1, 2560)])
    expect(located?.space).toBe('logical')
  })

  it('refuses a window that is on no output', () => {
    expect(locateTracked({ x: 9000, y: 0, width: 2560, height: 1440 }, 2560, [output(1)])).toBeNull()
  })
})

describe('moving between the spaces', () => {
  it("scales a logical rectangle up to the output's pixels", () => {
    const scaled = toPhysical(output(2), { x: 100, y: 50, width: 2560, height: 1440 }, 'logical')
    expect(scaled).toEqual({ x: 200, y: 100, width: 5120, height: 2880 })
  })

  it("scales the output's pixels back down to logical ones", () => {
    const scaled = toLogical(output(2), { x: 200, y: 100, width: 5120, height: 2880 }, 'physical')
    expect(scaled).toEqual({ x: 100, y: 50, width: 2560, height: 1440 })
  })

  it('leaves a rectangle alone when it already counts in the space asked for', () => {
    const rect = { x: 100, y: 50, width: 2560, height: 1440 }
    expect(toPhysical(output(2), rect, 'physical')).toBe(rect)
    expect(toLogical(output(2), rect, 'logical')).toBe(rect)
  })
})
