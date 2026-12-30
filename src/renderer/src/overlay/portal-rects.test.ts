// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { portalRects, viewportFor } from './portal-rects'

function put(left: number, top: number, width: number, height: number, parent: Element = document.body): HTMLElement {
  const el = document.createElement('div')
  el.getBoundingClientRect = () => new DOMRect(left, top, width, height)
  parent.append(el)
  return el
}

// jsdom has no DOMRect.
globalThis.DOMRect ??= class {
  constructor(
    public left: number,
    public top: number,
    public width: number,
    public height: number,
  ) {}
} as unknown as typeof DOMRect

afterEach(() => document.body.replaceChildren())

describe('portalRects', () => {
  it('returns what is portalled to the body, not the app root or its content', () => {
    const root = put(0, 0, 300, 300)
    put(10, 10, 50, 50, root)
    put(280, 40, 200, 90)
    expect(portalRects(root)).toEqual([{ left: 280, top: 40, width: 200, height: 90 }])
  })

  it('ignores empty nodes and full-window click catchers', () => {
    put(0, 0, 0, 0)
    put(0, 0, window.innerWidth, window.innerHeight)
    const popover = put(20, 20, 180, 200)
    popover.className = 'popover'
    expect(portalRects(null)).toEqual([{ left: 20, top: 20, width: 180, height: 200 }])
  })

  it('ignores nodes parked invisible, like the price sparkline', () => {
    put(-60, 12, 120, 90).style.opacity = '0'
    put(10, 10, 20, 20).style.visibility = 'hidden'
    expect(portalRects(null)).toEqual([])
  })
})

describe('viewportFor', () => {
  const game = { gameWidth: 5120, gameHeight: 2160 }

  it('grows down and right for a floating node', () => {
    const panel = { left: 48, top: 8, width: 540, height: 300 }
    const list = { left: 80, top: 200, width: 600, height: 400 }
    expect(viewportFor({ ...game, originX: 1000, originY: 0 }, [panel], [list], 48)).toEqual({
      x: 1000,
      y: 0,
      width: 728,
      height: 648,
    })
  })

  it('does not chase a floating node that moves along with the window', () => {
    // The panel stays put in the game; the node stays put in the window.
    const floating = [{ left: -60, top: -30, width: 120, height: 90 }]
    let box = { x: 3066, y: 0, width: 771, height: 663 }
    for (let i = 0; i < 20; i++) {
      const panel = { left: 3114 - box.x, top: 8 - box.y, width: 675, height: 560 }
      box = viewportFor({ ...game, originX: box.x, originY: box.y }, [panel], floating, 48)!
    }
    expect(box).toEqual({ x: 3066, y: 0, width: 771, height: 616 })
  })

  it('asks for nothing when no panel is drawn', () => {
    expect(viewportFor({ ...game, originX: 0, originY: 0 }, [], [], 48)).toBeNull()
  })
})
