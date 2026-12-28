// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { PoeVersionProvider } from '../../shared/poe-version-context'

vi.mock('../../shared/currency-icons', () => ({
  getCurrencyIconMap: () => ({ chaos: 'chaos.png', divine: 'divine.png', exalted: 'exalted.png' }),
}))

import { ExchangeRateChip, type ExchangeRate } from './ExchangeRateChip'

const EXALTED = { currency: 'exalted', perDivine: 92.89 }
const CHAOS = { currency: 'chaos', perDivine: 20.55 }

function renderChip(rates: ExchangeRate[]) {
  const { container } = render(
    <PoeVersionProvider version={2}>
      <ExchangeRateChip rates={rates} />
    </PoeVersionProvider>,
  )
  return {
    chip: container.querySelector('.exchange-rate-chip')!,
    shown: () => container.querySelector('[aria-hidden="false"]')?.textContent,
    tooltip: () => container.querySelector('.exchange-rate-tooltip')?.textContent,
  }
}

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

describe('ExchangeRateChip', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('rotates through the rates every 3s and wraps', () => {
    const { shown } = renderChip([EXALTED, CHAOS])
    expect(shown()).toBe('93=1')
    advance(2999)
    expect(shown()).toBe('93=1')
    advance(1)
    expect(shown()).toBe('21=1')
    advance(3000)
    expect(shown()).toBe('93=1')
  })

  it('holds the current rate while hovered, with every rate in the table', () => {
    const { chip, shown, tooltip } = renderChip([EXALTED, CHAOS])
    advance(3000)
    fireEvent.mouseEnter(chip)
    advance(9000)
    expect(shown()).toBe('21=1')
    expect(tooltip()).toContain('0.1=9.3=2.1')
    expect(tooltip()).toContain('1.0=93=21')
    fireEvent.mouseLeave(chip)
    advance(3000)
    expect(shown()).toBe('93=1')
  })

  it('keeps hidden rates out of the reading order and lets keyboard users dismiss the table', () => {
    const { chip, tooltip } = renderChip([CHAOS])
    const trigger = chip.querySelector('button')!
    expect(tooltip()).toBeUndefined()
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(tooltip()).toContain('0.1=2.1')
    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(tooltip()).toBeUndefined()
    fireEvent.mouseEnter(chip)
    fireEvent.blur(trigger)
    expect(tooltip()).toBeUndefined()
  })

  it('stays open when the hovered pill is clicked with the mouse', () => {
    const { chip, tooltip } = renderChip([CHAOS])
    const trigger = chip.querySelector('button')!
    fireEvent.mouseEnter(chip)
    fireEvent.click(trigger, { detail: 1 })
    expect(tooltip()).toContain('0.1=2.1')
    // Enter and Space arrive as clicks with no detail, and still toggle.
    fireEvent.click(trigger, { detail: 0 })
    expect(tooltip()).toBeUndefined()
  })

  it('stays put with a single rate', () => {
    const { shown } = renderChip([CHAOS])
    advance(9000)
    expect(shown()).toBe('21=1')
    expect(vi.getTimerCount()).toBe(0)
  })
})
