import { describe, expect, it } from 'vitest'
import type { Rates } from '../background/prices'
import type { Game } from '../site/location'
import { equivalentsOf } from './equivalent-format'

const poe1: Rates = {
  game: 'poe1',
  league: 'Standard',
  chaosPerDivine: 200,
  chaosValue: { chaos: 1, divine: 200, exalted: 20, alch: 0.1, mirror: 300000 },
  fetchedAt: 0,
}
const poe2: Rates = {
  game: 'poe2',
  league: 'Standard',
  chaosPerDivine: 40,
  chaosValue: { exalted: 1, divine: 40, chaos: 1.5, aug: 0.04 },
  fetchedAt: 0,
}
const show = (amount: number, currency: string, rates: Rates = poe1, game: Game = rates.game) =>
  equivalentsOf({ amount, currency }, rates, game).map((e) => `${e.text} ${e.currency}`)

describe('equivalentsOf', () => {
  it('PoE1: the other two currencies when listed in one of the three', () => {
    expect(show(500, 'chaos')).toEqual(['= 2.5x divine', '= 25x exalted'])
    expect(show(5, 'divine')).toEqual(['= 1,000x chaos', '= 50x exalted'])
    expect(show(3, 'exalted')).toEqual(['= 0.3x divine', '= 60x chaos'])
  })
  it('PoE2: the other two, exalted before chaos', () => {
    expect(show(100, 'exalted', poe2)).toEqual(['= 2.5x divine', '= 66.7x chaos'])
    expect(show(1, 'divine', poe2)).toEqual(['= 40x exalted', '= 26.7x chaos'])
    expect(show(30, 'chaos', poe2)).toEqual(['= 1.13x divine', '= 45x exalted'])
  })
  it('all three when listed in anything else', () => {
    expect(show(1, 'mirror')).toEqual(['= 1,500x divine', '= 300,000x chaos', '= 15,000x exalted'])
    expect(show(100, 'aug', poe2)).toEqual(['= 0.1x divine', '= 4x exalted', '= 2.67x chaos'])
  })
  it('an amount that would round to 0 says so', () => {
    expect(show(1, 'aug', poe2)).toEqual(['< 0.01x divine', '= 0.04x exalted', '= 0.03x chaos'])
  })
  it('leaves out a target without a rate', () => {
    const { exalted: _, ...chaosValue } = poe1.chaosValue
    expect(show(500, 'chaos', { ...poe1, chaosValue })).toEqual(['= 2.5x divine'])
  })
  it('is empty for unknown currencies, bad amounts and the other game', () => {
    expect(show(5, 'wat')).toEqual([])
    expect(show(0, 'chaos')).toEqual([])
    expect(show(Number.NaN, 'chaos')).toEqual([])
    expect(show(500, 'chaos', poe2, 'poe1')).toEqual([])
  })
  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])('forged currency %s has no rate', (currency) => {
    expect(show(5, currency)).toEqual([])
  })
})
