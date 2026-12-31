import { describe, expect, it } from 'vitest'
import { isCurrentHover, panelLayout, resizePanel, SISTER_WIDTH } from './size'

const hd = { gameWidth: 1280, gameHeight: 720, sidebarWidth: 444 }
const full = { gameWidth: 1920, gameHeight: 1080, sidebarWidth: 666 }
const dock = { x: 0, y: 0 }

describe('price check marker', () => {
  const hover = (width: number, height: number) => ({ x: 100, y: 100, width, height })
  const game = (gameWidth: number, gameHeight: number) => ({ gameWidth, gameHeight, sidebarWidth: 0 })

  // Sizes Electron 32 reports on Windows, next to the overlay's own rounding.
  it.each([
    ['4K at 175%', hover(2195, 1235), game(2194, 1234)],
    ['1080p at 175%', hover(1098, 618), game(1097, 617)],
    ['3440x1440 at 150%', hover(2294, 960), game(2293, 960)],
    ['1440p at 100%', hover(2560, 1440), game(2560, 1440)],
  ])('shows when only the rounding differs: %s', (_name, at, now) => {
    expect(isCurrentHover(at, now)).toBe(true)
  })

  it('is dropped once the game window has another size', () => {
    expect(isCurrentHover(hover(2560, 1440), game(1920, 1440))).toBe(false)
    expect(isCurrentHover(hover(2560, 1440), game(2560, 1400))).toBe(false)
  })
})

describe('overlay layout', () => {
  it('snaps a wide panel exactly where it docks when the sides have different room', () => {
    const small = { gameWidth: 1280, gameHeight: 720, sidebarWidth: 444 }
    for (const inset of [{ left: 300, right: 0 }, { left: 0, right: 300 }, {}]) {
      for (const width of [440, 805]) {
        const at = (side: 'left' | 'right') => panelLayout(small, side, { width }, 1, 1, dock, true, inset)
        for (const from of [at('left'), at('right')]) {
          expect([from.leftMountX, from.leftMountWidth]).toEqual([at('left').basePanelLeft, at('left').visualWidth])
          expect([from.rightMountX, from.rightMountWidth]).toEqual([at('right').basePanelLeft, at('right').visualWidth])
        }
      }
    }
  })

  it('docks each side further in for the controller UI, scaled with the game height', () => {
    const uhd = { gameWidth: 3840, gameHeight: 2160, sidebarWidth: 1332 }
    const inset = { left: 312, right: 160 }
    const right = panelLayout(uhd, 'right', {}, 2, 1, dock, false, inset)
    expect(right.basePanelLeft + right.visualWidth).toBe(3840 - 1331 - 240)
    // Both snap targets move, whichever side the panel is on.
    expect(right.leftMountX).toBe(1331 + 468)
    const left = panelLayout(uhd, 'left', {}, 2, 1, dock, false, inset)
    expect(left.basePanelLeft).toBe(right.leftMountX)
    expect(left.rightMountX).toBe(right.rightMountX)
    expect(panelLayout(uhd, 'left', {}, 2, 1, dock, false, { left: NaN }).basePanelLeft).toBe(1331)
  })
  it('keeps the default width across game sizes, grows it with text scale, but preserves a custom width', () => {
    const small = panelLayout(hd, 'right', {}, 1, 1, dock)
    expect(small.width).toBe(540)
    expect(small.maxHeight).toBe(small.fitHeight)
    expect(panelLayout(full, 'right', {}, 1, 1, dock).width).toBe(540)
    expect(panelLayout(hd, 'right', {}, 1, 2, dock).width).toBeGreaterThan(small.width)
    expect(panelLayout(hd, 'right', { width: 550 }, 1, 2, dock).width).toBe(550)
  })

  it.each(['left', 'right'] as const)('resizes from the free edge on the %s dock at 150%% zoom', (side) => {
    const start = panelLayout(full, side, {}, 1.5, 1, dock)
    const dx = side === 'left' ? 150 : -150
    const size = resizePanel({}, start, side, 750, dx, 0)
    expect(size).toEqual({ width: start.width + 100 })
    expect(resizePanel({}, start, side, 750, 0, -75)).toEqual({ height: 450 })
    expect(resizePanel({}, start, side, 750, dx, -75)).toEqual({ ...size, height: 450 })
    const next = panelLayout(full, side, size, 1.5, 1, dock)
    expect(next.zoom).toBe(start.zoom)
    expect(next.visualWidth - start.visualWidth).toBe(150)
    const anchor = (panel: typeof start) => panel.basePanelLeft + (side === 'right' ? panel.visualWidth : 0)
    expect(anchor(next)).toBe(anchor(start))
  })

  it('fits to a smaller window without persisting the temporary limits', () => {
    const size = { width: 940, height: 850 }
    const fit = panelLayout(hd, 'left', size, 1, 1, { x: 120, y: 75 })
    expect(fit.width + fit.basePanelLeft + fit.offset.x).toBe(hd.gameWidth)
    expect(fit.maxHeight + fit.offset.y).toBe(681)
    expect(resizePanel(size, fit, 'left', fit.maxHeight, -50, 0).height).toBe(850)
    expect(resizePanel(size, fit, 'left', fit.maxHeight, 0, 50).height).toBe(850)
    expect(panelLayout(full, 'left', size, 1, 1, dock)).toMatchObject({ width: 940, maxHeight: 850 })
  })

  it('raises the height limit only when a drag goes past it', () => {
    const size = { height: 600 }
    const limited = panelLayout(full, 'left', size, 1, 1, dock)
    expect(limited).toMatchObject({ maxHeight: 600, fitHeight: 1041 })
    // A short view, such as a price check with few modifiers.
    expect(resizePanel(size, limited, 'left', 420, 0, 50)).toEqual(size)
    expect(resizePanel({}, panelLayout(full, 'left', {}, 1, 1, dock), 'left', 420, 0, 50)).toEqual({})
    expect(resizePanel(size, limited, 'left', 420, 0, 250)).toEqual({ height: 670 })
    expect(resizePanel(size, limited, 'left', 420, 0, -50)).toEqual({ height: 370 })
    expect(resizePanel(size, limited, 'left', 600, 0, 50)).toEqual({ height: 650 })
  })

  it('ignores small upward drift when a corner drag widens a short view', () => {
    const size = { width: 540, height: 850 }
    const layout = panelLayout(full, 'left', size, 1, 1, dock)
    expect(resizePanel(size, layout, 'left', 362, 100, -3)).toEqual({ width: 640, height: 850 })
    expect(resizePanel({}, panelLayout(full, 'left', {}, 1, 1, dock), 'left', 362, 100, -3)).toEqual({ width: 640 })
    // A clear upward drag still lowers the limit, and a panel at its limit follows the pointer.
    expect(resizePanel(size, layout, 'left', 362, 100, -40)).toEqual({ width: 640, height: 322 })
    expect(resizePanel(size, layout, 'left', 850, 100, -3)).toEqual({ width: 640, height: 847 })
  })

  it('preserves the floating anchor when the panel grows wider than its dock', () => {
    const offset = { x: -300, y: 120 }
    const first = panelLayout(hd, 'left', {}, 1, 1, offset)
    const next = panelLayout(hd, 'left', { width: 1050 }, 1, 1, offset)
    expect(next.basePanelLeft + next.offset.x).toBe(first.basePanelLeft + first.offset.x)
    expect(next.leftMountX + next.leftMountWidth).toBeLessThanOrEqual(hd.gameWidth)
  })

  it.each(['left', 'right'] as const)('keeps room for a scaled companion on the %s dock', (side) => {
    const layout = panelLayout(full, side, { width: 2000 }, 1.25, 1, dock, true)
    const width = SISTER_WIDTH * layout.zoom
    const left = layout.sisterLeft - (side === 'left' ? width - SISTER_WIDTH : 0)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(left + width).toBeLessThanOrEqual(full.gameWidth)
    const gap = side === 'left' ? left - layout.basePanelLeft - layout.visualWidth : layout.basePanelLeft - left - width
    expect(gap).toBe(6)
  })

  it.each(['left', 'right'] as const)('stops a %s-dock drag at the companion without narrowing the panel', (side) => {
    for (const hasSister of [false, true]) {
      const start = panelLayout(hd, side, {}, 1.25, 1, dock, hasSister)
      const space = hasSister ? SISTER_WIDTH * start.zoom + 6 : 0
      const x = side === 'left' ? start.maxOffsetX : start.minOffsetX
      const end = panelLayout(hd, side, {}, 1.25, 1, { x, y: 0 }, hasSister)
      expect(end.width).toBe(start.width)
      expect(end.offset.x).toBeCloseTo(x)
      const left = end.basePanelLeft + end.offset.x
      expect(side === 'left' ? hd.gameWidth - left - end.visualWidth : left).toBeCloseTo(space)
      expect(side === 'left' ? end.maxOffsetX : end.minOffsetX).toBeCloseTo(x)
    }
  })

  it('limits dragging and extreme zoom even when the game is smaller than the minimum panel', () => {
    const tiny = { gameWidth: 400, gameHeight: 260, sidebarWidth: 300 }
    const fit = panelLayout(tiny, 'right', {}, 3, 2, { x: 560, y: 700 })
    expect(fit.visualWidth).toBeLessThanOrEqual(tiny.gameWidth)
    expect(fit.maxHeight * fit.zoom + fit.offset.y).toBeLessThanOrEqual(tiny.gameHeight - 39)
    expect(resizePanel({}, fit, 'right', 200, 1000, -500)).toEqual({ width: 440, height: 300 })
  })
})
