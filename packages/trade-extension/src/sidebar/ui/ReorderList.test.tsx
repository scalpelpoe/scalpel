// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { dropIndex, moved, ReorderList, slideFor } from './ReorderList'

describe('reorder math', () => {
  const mids = [10, 40, 70, 100] // 4 rows of 30px

  it('drops past the midpoints it crosses', () => {
    expect(dropIndex(mids, 0, 10)).toBe(0)
    expect(dropIndex(mids, 0, 45)).toBe(1)
    expect(dropIndex(mids, 0, 200)).toBe(3)
    expect(dropIndex(mids, 3, 35)).toBe(1)
    expect(dropIndex(mids, 3, -5)).toBe(0)
  })

  it('slides only the rows between, toward the gap', () => {
    expect([0, 1, 2, 3].map((k) => slideFor(k, 0, 2, 30))).toEqual([0, -30, -30, 0])
    expect([0, 1, 2, 3].map((k) => slideFor(k, 3, 1, 30))).toEqual([0, 30, 30, 0])
  })

  it('moves an item', () => {
    expect(moved(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moved(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c'])
  })
})

describe('ReorderList', () => {
  const ids = ['a', 'b', 'c']
  const rows = (onReorder = vi.fn(), disabled = false) => {
    const view = render(
      <ReorderList ids={ids} handle=".grip" onReorder={onReorder} disabled={disabled}>
        {ids.map((id) => (
          <div key={id} data-testid={id}>
            <span className="grip" data-testid={`grip-${id}`} />
            {id}
          </div>
        ))}
      </ReorderList>,
    )
    ids.forEach((id, i) => {
      screen.getByTestId(id).getBoundingClientRect = () =>
        ({ top: i * 30, bottom: i * 30 + 28, height: 28, left: 0, right: 100, width: 100 }) as DOMRect
    })
    return Object.assign(onReorder, { view })
  }
  const press = (id: string, y: number) =>
    fireEvent.pointerDown(screen.getByTestId(`grip-${id}`), { button: 0, clientY: y, pointerId: 1 })
  const moveTo = (y: number) => fireEvent.pointerMove(document, { clientY: y, pointerId: 1, buttons: 1 })
  const release = () => fireEvent.pointerUp(document, { pointerId: 1 })

  it('drag a row by its grip and drop it lower', () => {
    const onReorder = rows()
    press('a', 14)
    moveTo(80)
    expect(screen.getByTestId('a').style.transform).toBe('translateY(66px)')
    expect(screen.getByTestId('b').style.transform).toBe('translateY(-30px)')
    release()
    expect(onReorder).toHaveBeenCalledWith(['b', 'c', 'a'])
    expect(screen.getByTestId('a').style.transform).toBe('')
  })

  it('Escape cancels; a drop in place and a disabled list do nothing', () => {
    const onReorder = rows()
    press('c', 74)
    moveTo(0)
    fireEvent.keyDown(document, { key: 'Escape' })
    release()
    press('b', 44)
    moveTo(46)
    release()
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('ignores presses outside the grip and when disabled', () => {
    const onReorder = rows(vi.fn(), true)
    press('a', 14)
    moveTo(90)
    release()
    fireEvent.pointerDown(screen.getByTestId('b'), { button: 0, clientY: 44, pointerId: 1 })
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('pointercancel ends the drag without reordering and clears the transforms', () => {
    const onReorder = rows()
    press('a', 14)
    moveTo(80)
    fireEvent.pointerCancel(document, { pointerId: 1 })
    expect(screen.getByTestId('a').style.transform).toBe('')
    expect(screen.getByTestId('b').style.transform).toBe('')
    release()
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('unmounting mid-drag drops the drag and its document listeners', () => {
    const onReorder = rows()
    const el = screen.getByTestId('a')
    press('a', 14)
    moveTo(80)
    cleanup()
    expect(el.style.transform).toBe('')
    expect(el.classList.contains('st-dragging')).toBe(false)
    moveTo(90)
    release()
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('a pointermove with no buttons held means the release was missed: the drag is cancelled', () => {
    const onReorder = rows()
    press('a', 14)
    moveTo(80)
    fireEvent.pointerMove(document, { clientY: 80, pointerId: 1, buttons: 0 })
    expect(screen.getByTestId('a').style.transform).toBe('')
    release()
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('window blur cancels the drag', () => {
    const onReorder = rows()
    press('a', 14)
    moveTo(80)
    fireEvent.blur(window)
    expect(screen.getByTestId('a').style.transform).toBe('')
    release()
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('cancels the drop when the ids changed during the drag', () => {
    const onReorder = rows()
    press('a', 14)
    moveTo(80)
    act(() => {
      onReorder.view.rerender(
        <ReorderList ids={['a', 'c']} handle=".grip" onReorder={onReorder}>
          {['a', 'c'].map((id) => (
            <div key={id} data-testid={id}>
              <span className="grip" data-testid={`grip-${id}`} />
              {id}
            </div>
          ))}
        </ReorderList>,
      )
    })
    release()
    expect(onReorder).not.toHaveBeenCalled()
  })
})
