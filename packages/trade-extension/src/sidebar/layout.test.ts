// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyPageOffset,
  clampSidebarWidth,
  MAX_WIDTH,
  MIN_WIDTH,
  OVERLAY_SCROLLBAR,
  offsetFor,
  RAIL_WIDTH,
  scrollbarRoom,
} from './layout'

const doc = () => document

describe('applyPageOffset', () => {
  beforeEach(() => {
    document.body.removeAttribute('style')
  })

  it('reserves the panel width on the docked side, so the page resizes', () => {
    applyPageOffset(doc(), 'right', 340, false)
    expect(document.body.style.marginRight).toBe('340px')
    expect(document.body.style.marginLeft).toBe('')
  })

  it('reserves only the rail when collapsed', () => {
    applyPageOffset(doc(), 'left', 340, true)
    expect(document.body.style.marginLeft).toBe(`${RAIL_WIDTH}px`)
    expect(document.body.style.marginRight).toBe('')
  })

  it('wins over page CSS with an important inline value', () => {
    applyPageOffset(doc(), 'right', 300, false)
    expect(document.body.style.getPropertyPriority('margin-right')).toBe('important')
  })

  it('undo removes the style attribute it added', () => {
    const undo = applyPageOffset(doc(), 'right', 340, false)
    undo()
    expect(document.body.hasAttribute('style')).toBe(false)
  })

  it('undo restores the exact previous inline style, priority included', () => {
    const attr = 'color: red; margin-right: 5px !important; margin-left: 2px'
    document.body.setAttribute('style', attr)
    const undo = applyPageOffset(doc(), 'right', 340, false)
    expect(document.body.style.marginRight).toBe('340px')
    undo()
    expect(document.body.getAttribute('style')).toBe(attr)
    expect(document.body.style.getPropertyPriority('margin-right')).toBe('important')
    expect(document.body.style.marginLeft).toBe('2px')
  })

  it('undo keeps unrelated inline changes the page made meanwhile', () => {
    const undo = applyPageOffset(doc(), 'left', 340, false)
    document.body.style.overflow = 'hidden'
    undo()
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.body.style.marginLeft).toBe('')
  })

  it('after a page change, still restores the previous value and priority of the margin', () => {
    document.body.style.setProperty('margin-left', '3px', 'important')
    const undo = applyPageOffset(doc(), 'left', 340, false)
    document.body.style.overflow = 'hidden'
    undo()
    expect(document.body.style.marginLeft).toBe('3px')
    expect(document.body.style.getPropertyPriority('margin-left')).toBe('important')
  })

  it('re-applying after undo moves the offset to the other side', () => {
    applyPageOffset(doc(), 'left', 340, false)()
    applyPageOffset(doc(), 'right', 400, false)
    expect(document.body.style.marginLeft).toBe('')
    expect(document.body.style.marginRight).toBe('400px')
  })

  it('undo is idempotent', () => {
    document.body.style.marginRight = '7px'
    const undo = applyPageOffset(doc(), 'right', 340, false)
    undo()
    document.body.style.marginRight = '9px'
    undo()
    expect(document.body.style.marginRight).toBe('9px')
  })
})

describe('sizes', () => {
  it('clamps the width and repairs junk', () => {
    expect(clampSidebarWidth(100)).toBe(MIN_WIDTH)
    expect(clampSidebarWidth(5000)).toBe(MAX_WIDTH)
    expect(clampSidebarWidth(333.6)).toBe(334)
    expect(clampSidebarWidth(Number.NaN)).toBe(MIN_WIDTH)
  })

  it('offsetFor is the rail when collapsed, the clamped width otherwise', () => {
    expect(offsetFor(340, true)).toBe(RAIL_WIDTH)
    expect(offsetFor(340, false)).toBe(340)
    expect(offsetFor(10, false)).toBe(MIN_WIDTH)
  })
  it('scrollbarRoom is needed only when the scrollbar takes no space of its own', () => {
    const inner = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(50)
    const client = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(50)
    expect(scrollbarRoom(document)).toBe(OVERLAY_SCROLLBAR)
    client.mockReturnValue(33)
    expect(scrollbarRoom(document)).toBe(0)
    expect(document.body.childElementCount).toBe(0)
    inner.mockRestore()
    client.mockRestore()
  })
})
