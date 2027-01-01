// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import type { FilterBlock, StackSizeBreakpoint } from '@shared/types'
import { useBreakpointHoming } from './useBreakpointHoming'
import { useStackSizeSelection } from './useStackSizeSelection'

afterEach(cleanup)

function block(tier: string, typePath = 'currency'): FilterBlock {
  return {
    id: tier,
    visibility: 'Show',
    conditions: [],
    actions: [],
    continue: false,
    lineStart: 1,
    lineEnd: 2,
    tierTag: { typePath, tier },
  }
}

const bp = (min: number, max: number, typePath = 'currency'): StackSizeBreakpoint => ({
  min,
  max,
  activeMatch: {
    block: block('t1', typePath),
    blockIndex: min,
    isFirstMatch: true,
    evaluatedConditions: [],
    hasUnknowns: false,
  },
})

const before = [bp(1, Infinity)]
const after = [bp(1, 9), bp(10, Infinity, 'currency->scalpelstacks->exalted-orb')]

/** The callback of the newest render. An edit keeps the one it started with. */
let latest: (size: number) => void = () => {}

/** The panel's hook order, for a single item in hand. */
function Panel({ breakpoints, size }: { breakpoints: StackSizeBreakpoint[]; size?: number }): JSX.Element {
  const [selected, setSelected] = useState<number | null>(null)
  useBreakpointHoming(breakpoints.length > 1, breakpoints, 1, setSelected)
  const onAdded = useStackSizeSelection('Exalted Orb', breakpoints, setSelected)
  latest = onAdded
  return (
    <button type="button" onClick={() => onAdded(size ?? 10)}>
      selected {selected ?? 'none'}
    </button>
  )
}

describe('useStackSizeSelection', () => {
  it('selects the new size when the reply comes before the fresh data', () => {
    const { rerender } = render(<Panel key={1} breakpoints={before} />)
    fireEvent.click(screen.getByRole('button'))
    // The overlay remounts the panel for every data push.
    rerender(<Panel key={2} breakpoints={after} />)
    expect(screen.getByRole('button').textContent).toBe('selected 1')
  })

  it('selects the new size when the fresh data comes before the reply', () => {
    const { rerender } = render(<Panel key={1} breakpoints={before} />)
    const reply = latest
    rerender(<Panel key={2} breakpoints={after} />)
    expect(screen.getByRole('button').textContent).toBe('selected 0')
    act(() => reply(10))
    expect(screen.getByRole('button').textContent).toBe('selected 1')
  })

  it('stays on the size after a look change, whichever comes first', () => {
    const restyled = [...after]
    const { rerender } = render(<Panel key={1} breakpoints={after} />)
    const early = latest
    act(() => early(10))
    rerender(<Panel key={2} breakpoints={restyled} />)
    expect(screen.getByRole('button').textContent).toBe('selected 1')

    const late = latest
    rerender(<Panel key={3} breakpoints={[...after]} />)
    act(() => late(10))
    expect(screen.getByRole('button').textContent).toBe('selected 1')
  })

  it('selects once, then leaves homing alone', () => {
    const { rerender } = render(<Panel key={1} breakpoints={before} />)
    fireEvent.click(screen.getByRole('button'))
    rerender(<Panel key={2} breakpoints={after} />)
    rerender(<Panel key={3} breakpoints={after} />)
    expect(screen.getByRole('button').textContent).toBe('selected 0')
  })
})
