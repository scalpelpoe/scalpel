// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { OverlayData, StackSizeBreakpoint } from '@shared/types'
import { STACK_FAMILY } from '@shared/stack-tiers'
import { BreakpointEditor } from './BreakpointEditor'
import { splitSizes } from './split-sizes'
import { tierAbove } from './tier-above'

afterEach(cleanup)

const ranges = (...mins: number[]): StackSizeBreakpoint[] =>
  mins.map((min, i) => ({ min, max: (mins[i + 1] ?? Infinity) - 1, activeMatch: null }))

function setup(mins: number[], selected: number | null, own: number[] = [], max?: number) {
  const onSplit = vi.fn()
  const onRemove = vi.fn()
  const onHideSmall = vi.fn()
  const breakpoints = ranges(...mins)
  if (own.includes(0)) {
    breakpoints[0].activeMatch = {
      block: { visibility: 'Hide', tierTag: { typePath: `${STACK_FAMILY}->exalted-orb`, tier: 'small' } },
    } as StackSizeBreakpoint['activeMatch']
  }
  render(
    <BreakpointEditor
      breakpoints={breakpoints}
      selectedBpIndex={selected}
      onSelectBp={() => {}}
      onPendingChange={() => {}}
      label="Stacks"
      thresholdType="stack"
      startValue={1}
      minBoundary={2}
      split={{ held: 1, max, onSplit, canRemove: (i) => own.includes(i), onRemove, onHideSmall }}
    />,
  )
  return { onSplit, onRemove, onHideSmall }
}
const splits = (): HTMLElement[] => screen.queryAllByRole('button', { name: /their own tier/ })
const at = (el: HTMLElement, x: number): void => {
  el.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect
  // jsdom has no PointerEvent, so the position is set by hand.
  const move = new MouseEvent('pointermove', { bubbles: true, clientX: x })
  fireEvent(el, move)
}

describe('splitting a stack range', () => {
  it('starts as one closed row when the filter has no sizes yet', () => {
    const { onSplit } = setup([1], null)
    expect(splits()).toHaveLength(0)
    fireEvent.click(screen.getByText('Set tiers by stack size'))
    expect(screen.getByText('1+')).toBeTruthy()
    // The button says what it does, so there is no tip.
    expect(screen.getByText('Add a tier for bigger stacks')).toBeTruthy()
    expect(screen.queryByText(/^Tip:/)).toBeNull()
    fireEvent.click(splits()[0])
    expect(onSplit).toHaveBeenCalledWith(0, 10)
  })

  it('splits where the pointer is', () => {
    const { onSplit } = setup([1, 10], 0)
    at(splits()[1], 1)
    expect(screen.getByText('15+')).toBeTruthy()
    at(splits()[1], 99)
    fireEvent.click(splits()[1])
    expect(onSplit).toHaveBeenCalledWith(1, 75)
  })

  it('uses the position of the click, not the last one hovered', () => {
    const { onSplit } = setup([1, 10], 0, [], 20)
    at(splits()[1], 99)
    fireEvent.click(splits()[1], { detail: 1, clientX: 1 })
    expect(onSplit).toHaveBeenCalledWith(1, 11)
  })

  it('has nothing to split in a range of one', () => {
    setup([1, 2, 10], 0)
    expect(splits()).toHaveLength(2)
  })

  it('waits while a dragged boundary is unsaved', () => {
    setup([1, 10], 0)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '12' } })
    expect(splits()).toHaveLength(0)
  })
})

describe('small stacks', () => {
  it('defaults to singles and only applies a whole number below the first added tier', () => {
    const { onHideSmall } = setup([1, 10], 1, [1], 20)
    const input = screen.getByRole('spinbutton', { name: 'Hide stacks up to' })
    const apply = screen.getByRole('button', { name: 'Apply' })
    fireEvent.click(apply)
    expect(onHideSmall).toHaveBeenCalledWith(1)
    for (const value of ['0', '1.5', '10', '']) {
      fireEvent.change(input, { target: { value } })
      fireEvent.click(apply)
    }
    expect(onHideSmall).toHaveBeenCalledOnce()
    fireEvent.change(input, { target: { value: '9' } })
    fireEvent.click(apply)
    expect(onHideSmall).toHaveBeenLastCalledWith(9)
  })

  it('can add a 2+ tier after hiding singles without moving a shared threshold', () => {
    const { onSplit, onRemove } = setup([1, 2], 0, [0], 20)
    expect(screen.queryByRole('textbox')).toBeNull()
    at(splits()[0], 0)
    fireEvent.click(splits()[0])
    expect(onSplit).toHaveBeenCalledWith(1, 2)
    fireEvent.click(screen.getByRole('button', { name: 'Remove this stack size' }))
    expect(onRemove).toHaveBeenCalledWith(0)
  })

  it('protects the lower range while dragging the adjacent upper tier', () => {
    setup([1, 5], 1, [0, 1], 20)
    expect(splits()).toHaveLength(1)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: '3' } })
    expect(input.value).toBe('5')
    fireEvent.change(input, { target: { value: '10' } })
    expect(input.value).toBe('10')
    expect((screen.getByRole('spinbutton') as HTMLInputElement).disabled).toBe(true)
  })
})

describe('the largest stack', () => {
  it('ends the last range and limits where it can be split', () => {
    const { onSplit } = setup([1, 10], 0, [], 20)
    expect(screen.getByText('10-20')).toBeTruthy()
    at(splits()[1], 99)
    fireEvent.click(splits()[1])
    expect(onSplit).toHaveBeenCalledWith(1, 20)
  })

  it('stops a dragged boundary', () => {
    setup([1, 10], 0, [], 20)
    const box = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(box, { target: { value: '21' } })
    expect(box.value).toBe('10')
    fireEvent.change(box, { target: { value: '20' } })
    expect(box.value).toBe('20')
  })

  it('leaves a boundary the item never reaches as it is', () => {
    setup([1, 50], 0, [], 20)
    expect(screen.getByText('50+')).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '60' } })
    expect(screen.getByText('60+')).toBeTruthy()
  })
})

describe('removing a stack size', () => {
  const remove = (): HTMLElement | null => screen.queryByRole('button', { name: 'Remove this stack size' })

  it('is on the selected range, when the player made it', () => {
    const { onRemove } = setup([1, 10], 1, [1])
    fireEvent.click(remove() as HTMLElement)
    expect(onRemove).toHaveBeenCalledWith(1)
  })

  it("is not on FilterBlade's ranges, or on one that is not selected", () => {
    setup([1, 10], 1)
    expect(remove()).toBeNull()
    cleanup()
    setup([1, 10], 0, [1])
    expect(remove()).toBeNull()
  })
})

describe('splitSizes', () => {
  it('offers every size in a short range', () => {
    expect(splitSizes(1, 9, 1)).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
    expect(splitSizes(4, 4, 1)).toEqual([])
  })

  it('offers round numbers in a long range, and the stack in hand', () => {
    expect(splitSizes(1, Infinity, 12)).toEqual([2, 3, 5, 10, 12, 15, 20, 25])
    expect(splitSizes(20, 100, 1)).toEqual([25, 30, 40, 50, 75, 100])
  })
})

describe('tierAbove', () => {
  const looks = ['s', 'a', 'b', 'c', 'd'].map((tier) => ({ tier })) as NonNullable<OverlayData['stackLooks']>

  it('is one step up, and stays at the top', () => {
    expect(tierAbove(looks, 'c')).toBe('b')
    expect(tierAbove(looks, 's')).toBe('s')
    expect(tierAbove(looks, 'restex')).toBe('b')
  })
})
