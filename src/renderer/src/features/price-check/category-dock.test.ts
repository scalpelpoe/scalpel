import { describe, expect, it } from 'vitest'
import { DOCK_TRAVEL_PX, type DockInput, dockLayout } from './category-dock'

const BAR = 24
// Item filters (no heading), the first section (in the bar) and one further down.
const at = (scrolled: number, over: Partial<DockInput> = {}): DockInput => ({
  chips: [
    { left: 12, width: 100, y: null },
    { left: 124, width: 80, y: Math.max(0, 100 - scrolled) },
    { left: 216, width: 80, y: 200 - scrolled },
  ],
  barWidth: 400,
  barHeight: BAR,
  moreWidth: 20,
  gap: 12,
  firstY: Math.max(0, 100 - scrolled),
  scrolled,
  ...over,
})

describe('dockLayout', () => {
  it('leaves everything at rest before the list is scrolled, even right at the top', () => {
    for (const y of [100, 10, 0]) {
      const layout = dockLayout(at(0, { chips: [{ left: 12, width: 80, y }], firstY: y }))
      expect(layout.chips[0]).toMatchObject({ docked: false, travel: 0 })
      expect(layout.settled).toBe(0)
    }
  })

  it('docks each heading as it reaches the top, and the item filters with the first', () => {
    const docked = (scrolled: number) => dockLayout(at(scrolled)).chips.map((c) => c.docked)
    expect(docked(99)).toEqual([false, false, false])
    expect(docked(100)).toEqual([true, true, false])
    expect(docked(199)).toEqual([true, true, false])
    expect(docked(200)).toEqual([true, true, true])
  })

  it('lines a heading up with its place before it reaches the bar', () => {
    const third = (scrolled: number) => dockLayout(at(scrolled)).chips[2]
    expect(third(200 - BAR - DOCK_TRAVEL_PX)).toMatchObject({ travel: 0, landed: 0 })
    expect(third(200 - BAR)).toMatchObject({ travel: 1, landed: 0, docked: false })
  })

  it('grows the bar smoothly as a heading lands in it', () => {
    expect(dockLayout(at(200 - BAR)).end).toBe(204)
    expect(dockLayout(at(200 - BAR / 2)).end).toBe(250)
    expect(dockLayout(at(200)).end).toBe(296)
  })

  it('sends headings that do not fit to the "+N" place and counts them once they are there', () => {
    const early = dockLayout(at(150, { barWidth: 250 }))
    expect(early.chips.map((c) => c.fits)).toEqual([true, true, false])
    expect(early).toMatchObject({ moreCount: 0, moreLeft: 216 })
    expect(early.chips[2].slot).toBe(216)
    expect(dockLayout(at(200, { barWidth: 250 })).moreCount).toBe(1)
  })

  it('swaps headings in place, without travel, when motion is reduced', () => {
    expect(dockLayout(at(195, { still: true })).chips[2]).toMatchObject({ travel: 0, landed: 0 })
    expect(dockLayout(at(200, { still: true })).chips[2]).toMatchObject({ travel: 1, landed: 1 })
  })
})
