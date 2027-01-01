import { describe, expect, it } from 'vitest'
import type { ExchangeDetails } from '@shared/contracts/exchange'
import { defaultPairIndex, shouldAutoBulkSearch, shouldShowExchangePanel } from './exchange-view'

const DETAILS: ExchangeDetails = {
  name: 'Chaos Orb',
  pairs: [{ currency: 'divine', rate: 0.0048, volumePerHour: 500000, history: [] }],
}

describe('shouldShowExchangePanel', () => {
  it('shows the panel for a bulk item with resolved details', () => {
    expect(shouldShowExchangePanel({ isBulk: true, details: DETAILS })).toBe(true)
  })

  it('hides it when details did not resolve', () => {
    expect(shouldShowExchangePanel({ isBulk: true, details: null })).toBe(false)
  })

  it('hides it while the details request is still in flight', () => {
    expect(shouldShowExchangePanel({ isBulk: true, details: undefined })).toBe(false)
  })

  it('hides it for a non-bulk item even with details', () => {
    expect(shouldShowExchangePanel({ isBulk: false, details: DETAILS })).toBe(false)
  })

  it('hides it while the bulk check is still pending', () => {
    expect(shouldShowExchangePanel({ isBulk: null, details: DETAILS })).toBe(false)
  })
})

describe('shouldAutoBulkSearch', () => {
  it('skips the auto search when the panel will take over', () => {
    expect(shouldAutoBulkSearch({ isBulk: true, details: DETAILS })).toBe(false)
  })

  it('still auto-searches a bulk item whose details did not resolve', () => {
    expect(shouldAutoBulkSearch({ isBulk: true, details: null })).toBe(true)
  })

  it('waits rather than searching while details are in flight', () => {
    expect(shouldAutoBulkSearch({ isBulk: true, details: undefined })).toBe(false)
  })

  it('is irrelevant for non-bulk items', () => {
    expect(shouldAutoBulkSearch({ isBulk: false, details: null })).toBe(false)
  })
})

describe('defaultPairIndex', () => {
  /** Pairs in poe.ninja's order, as [currency, rate, volume]. */
  const opensOn = (version: 1 | 2, name: string, pairs: Array<[string, number, number]>): string => {
    const details: ExchangeDetails = {
      name,
      pairs: pairs.map(([currency, rate, volumePerHour]) => ({ currency, rate, volumePerHour, history: [] })),
    }
    return details.pairs[defaultPairIndex(details, version)].currency
  }

  it('opens on divine when the item is worth at least one', () => {
    expect(
      opensOn(1, 'Prismatic Oil', [
        ['chaos', 910.3, 1062],
        ['divine', 3.79, 2459],
      ]),
    ).toBe('divine')
    expect(
      opensOn(2, 'Fracturing Orb', [
        ['divine', 3.42, 16264],
        ['exalted', 1100, 150],
        ['chaos', 63, 12238],
      ]),
    ).toBe('divine')
  })

  it('opens a PoE2 item between one chaos and one divine on chaos', () => {
    expect(
      opensOn(2, "Perfect Jeweller's Orb", [
        ['divine', 0.2997, 3422],
        ['exalted', 96.46, 530],
        ['chaos', 5.4, 4306],
      ]),
    ).toBe('chaos')
  })

  it('opens a PoE2 item under one chaos on exalted', () => {
    expect(
      opensOn(2, 'Vaal Orb', [
        ['divine', 0.01299, 1987],
        ['exalted', 5.21, 412],
        ['chaos', 0.24, 1767],
      ]),
    ).toBe('exalted')
  })

  it('opens on the least valuable currency when the item is worth less than one of anything', () => {
    expect(
      opensOn(1, 'Vaal Orb', [
        ['chaos', 0.3403, 1996],
        ['divine', 0.003653, 2937],
      ]),
    ).toBe('chaos')
    expect(
      opensOn(2, 'Scroll of Wisdom', [
        ['divine', 0.00008331, 3],
        ['exalted', 0.00807, 2],
        ['chaos', 0.0007137, 5],
      ]),
    ).toBe('exalted')
  })

  it('opens a cheap item on the least valuable currency even when divine trades far more', () => {
    expect(
      opensOn(1, 'Primal Crystallised Lifeforce', [
        ['chaos', 0.0279, 8271],
        ['divine', 0.000163, 114672],
      ]),
    ).toBe('chaos')
  })

  it('keeps the currency order when an untraded item has nonsense rates', () => {
    expect(
      opensOn(2, 'Uncut Support Gem (Level 1)', [
        ['divine', 0.333, 0],
        ['exalted', 0.165, 0],
        ['chaos', 0.0787, 0],
      ]),
    ).toBe('exalted')
  })

  it("prices a game's primary currencies in each other", () => {
    expect(
      opensOn(2, 'Exalted Orb', [
        ['divine', 0.002944, 13754],
        ['chaos', 0.05398, 4183],
      ]),
    ).toBe('divine')
    expect(
      opensOn(2, 'Divine Orb', [
        ['exalted', 339.7, 13754],
        ['chaos', 18.5, 447603],
      ]),
    ).toBe('exalted')
  })

  it('ignores the primary swap when that pair is not priced', () => {
    expect(opensOn(2, 'Exalted Orb', [['chaos', 0.05398, 4183]])).toBe('chaos')
  })
})
