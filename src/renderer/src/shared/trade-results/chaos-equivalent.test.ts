import { describe, expect, it } from 'vitest'
import { formatChaos, priceTooltip, toChaosEquivalent } from './chaos-equivalent'

const RATES = { exaltedPerDivine: 150, chaosPerDivine: 25 }

describe('toChaosEquivalent', () => {
  it('converts divines at the chaos rate', () => {
    expect(toChaosEquivalent(8, 'divine', RATES)).toBe(200)
  })

  it('converts exalts through the divine rate', () => {
    expect(toChaosEquivalent(30, 'exalted', RATES)).toBe(5)
  })

  it('skips listings already priced in chaos', () => {
    expect(toChaosEquivalent(12, 'chaos', RATES)).toBeNull()
  })

  it('skips currencies without a rate', () => {
    expect(toChaosEquivalent(3, 'annul', RATES)).toBeNull()
    expect(toChaosEquivalent(1, 'mirror', RATES)).toBeNull()
  })

  it('needs the rates', () => {
    expect(toChaosEquivalent(8, 'divine', undefined)).toBeNull()
    expect(toChaosEquivalent(8, 'divine', { exaltedPerDivine: 150 })).toBeNull()
    expect(toChaosEquivalent(30, 'exalted', { chaosPerDivine: 25 })).toBeNull()
    expect(toChaosEquivalent(8, 'divine', { exaltedPerDivine: 150, chaosPerDivine: 0 })).toBeNull()
  })
})

describe('formatChaos', () => {
  it('rounds from 10 up and adds separators', () => {
    expect(formatChaos(200.4)).toBe('200')
    expect(formatChaos(3016.6)).toBe('3,017')
  })

  it('keeps one decimal below 10', () => {
    expect(formatChaos(5)).toBe('5')
    expect(formatChaos(2.46)).toBe('2.5')
  })
})

describe('priceTooltip', () => {
  it('appends the chaos equivalent when the price converts', () => {
    expect(priceTooltip(8, 'divine', RATES)).toBe('8 div \u2248 200 c')
  })

  it('is just the price otherwise', () => {
    expect(priceTooltip(12, 'chaos', RATES)).toBe('12 c')
    expect(priceTooltip(8, 'divine', undefined)).toBe('8 div')
  })
})
