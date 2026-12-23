import { afterEach, describe, expect, it, vi } from 'vitest'
import { newWheelPager, SCROLL_IDLE_MS, stepPage, wheelNotches } from './wheel-paging'

/** Total pages turned by `count` equal events, `gap` ms apart. */
function scroll(count: number, notches: number, gap: number, pager = newWheelPager(), start = 1000): number {
  let pages = 0
  for (let i = 0; i < count; i++) pages += stepPage(pager, 1, notches, start + i * gap)
  return pages
}

describe('stepPage', () => {
  it('turns one page per notch of an ordinary wheel, however fast it spins', () => {
    expect(scroll(4, 1, 20)).toBe(4)
    expect(scroll(4, 1, SCROLL_IDLE_MS + 1)).toBe(4)
  })

  it('turns one page for a notch or a nudge split into small events', () => {
    expect(scroll(8, 0.125, 10)).toBe(1)
    expect(scroll(6, 0.04, 16)).toBe(1)
  })

  it('keeps paging through a long smooth scroll', () => {
    expect(scroll(25, 0.125, 10)).toBe(4)
  })

  it('answers a reversal or a new scroll at once, without the old carry', () => {
    const pager = newWheelPager()
    scroll(4, 0.25, 10, pager)
    expect(stepPage(pager, -1, 0.25, 1040)).toBe(-1)
    expect(stepPage(pager, -1, 0.5, 1050)).toBe(0)
    expect(stepPage(pager, -1, 0.1, 1051 + SCROLL_IDLE_MS)).toBe(-1)
    expect(stepPage(pager, 0, 0, 2000)).toBe(0)
  })
})

describe('wheelNotches', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads a full notch whatever the Windows scroll speed', () => {
    vi.stubGlobal('navigator', { platform: 'Win32' })
    expect(wheelNotches({ deltaY: 33, wheelDeltaY: -120 })).toBe(1)
    expect(wheelNotches({ deltaY: 100 })).toBe(1)
  })

  it('measures Mac scrolling in pixels', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' })
    expect(wheelNotches({ deltaY: 40, wheelDeltaY: -120 })).toBe(0.4)
  })
})
