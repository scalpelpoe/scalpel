// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAnimatedSize } from './use-animated-size'

let measure: () => void
const cancel = vi.fn()
const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({ cancel }))

const SIZES = {
  gear: { width: 396, height: 567 },
  skills: { width: 396, height: 700 },
  // As big as the gear tab.
  jewels: { width: 396, height: 567 },
  tree: { width: 600, height: 620 },
}
type Tab = keyof typeof SIZES

function Panel({ tab }: { tab: Tab }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  measure = useAnimatedSize(ref, tab)
  return <div ref={ref} style={SIZES[tab]} />
}

beforeEach(() => {
  Object.assign(HTMLElement.prototype, { animate })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'animate')
})

const flip = (rerender: (ui: JSX.Element) => void, tab: Tab): void =>
  act(() => {
    measure()
    rerender(<Panel tab={tab} />)
  })

describe('useAnimatedSize', () => {
  it('animates from the size on screen to the new one, and drops the old animation on a quick switch back', () => {
    const { rerender } = render(<Panel tab="gear" />)
    expect(animate).not.toHaveBeenCalled()

    flip(rerender, 'tree')
    expect(animate.mock.calls[0]?.[0]).toMatchObject([
      { width: '396px', height: '567px' },
      { width: '600px', height: '620px' },
    ])

    flip(rerender, 'gear')
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(animate.mock.calls[1]?.[0]).toMatchObject([{ width: '600px' }, { width: '396px' }])
  })

  it('animates between tabs of the same width', () => {
    const { rerender } = render(<Panel tab="gear" />)
    flip(rerender, 'skills')
    expect(animate.mock.calls[0]?.[0]).toMatchObject([{ height: '567px' }, { height: '700px' }])
  })

  it("stays still when the size doesn't change, and with reduced motion", () => {
    const { rerender } = render(<Panel tab="gear" />)
    flip(rerender, 'jewels')
    rerender(<Panel tab="gear" />)
    expect(animate).not.toHaveBeenCalled()

    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    flip(rerender, 'tree')
    expect(animate).not.toHaveBeenCalled()
  })
})
