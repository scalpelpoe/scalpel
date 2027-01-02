// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { type DropKind, dropPlaceAt, ZONE_HEAD, zoneItemProps, zoneListProps, zoneProps } from './drop-zone'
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

describe('dragging to another list', () => {
  /** Zone `one` at 0 with a1, a2; `two` at 100 with b1, b2 and the closed `sub` in it at 190. 30px each. */
  const tops = { one: 0, a1: 30, a2: 60, two: 100, b1: 130, b2: 160, sub: 190 }
  const setup = () => {
    const calls = { onDrop: vi.fn(), onHold: vi.fn(), onReorder: vi.fn() }
    const list = (zone: string, ids: string[]) => (
      <ReorderList ids={ids} handle=".grip" onReorder={calls.onReorder} transfer={{ kind: 'search', zone, ...calls }}>
        {ids.map((id) => (
          <div key={id} data-testid={id} {...zoneItemProps(id)}>
            <span className="grip" data-testid={`grip-${id}`} />
          </div>
        ))}
      </ReorderList>
    )
    const view = render(
      <>
        <section data-testid="zone-one" {...zoneProps('one', ['search'])}>
          <div data-testid="one" {...ZONE_HEAD} />
          {list('one', ['a1', 'a2'])}
        </section>
        <section data-testid="zone-two" {...zoneProps('two', ['search', 'folder'])}>
          <div data-testid="two" {...ZONE_HEAD} />
          {list('two', ['b1', 'b2'])}
          <section data-testid="zone-sub" {...zoneProps('sub', ['search'])}>
            <div data-testid="sub" {...ZONE_HEAD} />
          </section>
        </section>
      </>,
    )
    const place = (id: string, top: number, height: number) => {
      screen.getByTestId(id).getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect
    }
    for (const [id, top] of Object.entries(tops)) place(id, top, 28)
    place('zone-one', 0, 90)
    place('zone-two', 100, 150)
    place('zone-sub', 190, 28)
    fireEvent.pointerDown(screen.getByTestId('grip-a1'), { button: 0, clientY: 44, pointerId: 1 })
    return { ...calls, view }
  }
  const moveTo = (y: number) => fireEvent.pointerMove(document, { clientY: y, pointerId: 1, buttons: 1 })
  const release = () => fireEvent.pointerUp(document, { pointerId: 1 })
  const marks = () =>
    [...document.querySelectorAll('[data-drop-mark]')].map((el) => [
      el.getAttribute('data-testid'),
      el.getAttribute('data-drop-mark'),
    ])

  it.each([
    ['its header: at the end', 110, ['two', 'into'], ['a1', 'two', null]],
    ['the top half of a row: before it', 165, ['b2', 'before'], ['a1', 'two', 'b2']],
    ['under the last row: after it', 240, ['b2', 'after'], ['a1', 'two', null]],
    ['a closed folder in it', 200, ['sub', 'into'], ['a1', 'sub', null]],
  ])('on %s', (_, y, mark, drop) => {
    const { onDrop, onReorder } = setup()
    moveTo(y)
    expect(marks()).toEqual([mark])
    // The held row hangs under the pointer, and its own list stays as it was.
    expect(screen.getByTestId('a1').style.transform).toBe(`translateY(${y - tops.a1 + 18}px)`)
    expect(screen.getByTestId('a2').style.transform).toBe('')
    release()
    expect(onDrop.mock.calls).toEqual([drop])
    expect(onReorder).not.toHaveBeenCalled()
    expect(marks()).toEqual([])
  })

  it('back over its own list, it reorders', () => {
    const { onDrop, onReorder } = setup()
    moveTo(110)
    moveTo(80)
    expect(marks()).toEqual([])
    release()
    expect(onReorder).toHaveBeenCalledWith(['a2', 'a1'])
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('Escape takes the mark away and drops nothing', () => {
    const { onDrop } = setup()
    moveTo(110)
    fireEvent.keyDown(document, { key: 'Escape' })
    release()
    expect(marks()).toEqual([])
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('a rest on a header opens that one, and a pass over it does not', () => {
    vi.useFakeTimers()
    try {
      const { onHold } = setup()
      moveTo(110)
      vi.advanceTimersByTime(400)
      moveTo(200)
      vi.advanceTimersByTime(400)
      expect(onHold).not.toHaveBeenCalled()
      moveTo(204)
      vi.advanceTimersByTime(250)
      expect(onHold.mock.calls).toEqual([['sub']])
      moveTo(110)
      release()
      vi.advanceTimersByTime(2000)
      expect(onHold).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a folder goes only to a zone that takes folders, among the folders there', () => {
    const scope = document.createElement('div')
    const el = (parent: Element, attrs: object, top: number, height: number) => {
      const made = document.createElement('div')
      for (const [name, value] of Object.entries(attrs)) made.setAttribute(name, String(value))
      made.getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect
      parent.append(made)
      return made
    }
    const card = el(scope, zoneProps('card', ['search', 'folder']), 0, 120)
    el(card, ZONE_HEAD, 0, 28)
    const subs = el(card, zoneListProps({ kind: 'folder', zone: 'card' }), 30, 58)
    for (const [id, top] of [
      ['s1', 30],
      ['s2', 60],
    ] as const) {
      el(el(subs, { ...zoneProps(id, ['search']), ...zoneItemProps(id) }, top, 28), ZONE_HEAD, top, 28)
    }
    el(el(card, zoneListProps({ kind: 'search', zone: 'card' }), 90, 28), zoneItemProps('t1'), 90, 28)
    const at = (y: number, kind: DropKind, own = 'other') => {
      const place = dropPlaceAt(scope, y, kind, own)
      return place && [place.zone, place.before, place.mark]
    }
    expect(at(10, 'folder')).toEqual(['card', null, 'into'])
    expect(at(35, 'folder')).toEqual(['card', 's1', 'before'])
    expect(at(65, 'folder')).toEqual(['card', 's2', 'before'])
    expect(at(100, 'folder')).toEqual(['card', null, 'after'])
    expect(at(65, 'folder', 'card')).toBeNull()
    expect(at(65, 'search')).toEqual(['s2', null, 'into'])
    expect(at(95, 'search')).toEqual(['card', 't1', 'before'])
  })
})
