// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAnimatedWidth } from './use-animated-width'

let measure: () => void
const cancel = vi.fn()
const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({ cancel }))

function Panel({ wide }: { wide: boolean }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  measure = useAnimatedWidth(ref, wide)
  return <div ref={ref} style={wide ? { width: 600, height: 620 } : { width: 396, height: 567 }} />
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

const flip = (rerender: (ui: JSX.Element) => void, wide: boolean): void =>
  act(() => {
    measure()
    rerender(<Panel wide={wide} />)
  })

describe('useAnimatedWidth', () => {
  it('animates from the size on screen to the new one, and drops the old animation on a quick switch back', () => {
    const { rerender } = render(<Panel wide={false} />)
    expect(animate).not.toHaveBeenCalled()

    flip(rerender, true)
    expect(animate.mock.calls[0]?.[0]).toMatchObject([
      { width: '396px', height: '567px' },
      { width: '600px', height: '620px' },
    ])

    flip(rerender, false)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(animate.mock.calls[1]?.[0]).toMatchObject([{ width: '600px' }, { width: '396px' }])
  })

  it("stays still when the width doesn't change, and with reduced motion", () => {
    const { rerender } = render(<Panel wide={false} />)
    flip(rerender, false)
    rerender(<Panel wide={false} />)
    expect(animate).not.toHaveBeenCalled()

    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    flip(rerender, true)
    expect(animate).not.toHaveBeenCalled()
  })
})
