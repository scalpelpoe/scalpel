import { describe, expect, it } from 'vitest'
import type { FilterBlock, FilterCondition, TierSibling } from '@shared/types'
import { batchTargets, defaultTarget, sliderToValue, valueToSlider, zoneOf } from './audit-split'
import type { AuditItem } from './constants'

const item = (chaosValue: number | null, dustValue: number | null = null): AuditItem => ({
  name: 'x',
  chaosValue,
  dustValue,
  iconUrl: null,
})

const cond = (type: string, operator: string, ...values: string[]): FilterCondition =>
  ({ type, operator, values, explicitOperator: true }) as FilterCondition

function sib(tier: string, ...extra: FilterCondition[]): TierSibling {
  const block = {
    visibility: 'Show',
    conditions: [cond('Rarity', '=', 'Unique'), ...extra, cond('BaseType', '==', 'Some Base')],
  } as FilterBlock
  return { tier, block, blockIndex: 0, visibility: 'Show' } as TierSibling
}

describe('zoneOf', () => {
  it('puts nothing on either side until the slider is touched', () => {
    expect(zoneOf(item(5), { price: null, dust: null }, 'price')).toBe('middle')
    expect(zoneOf(item(5, 10), { price: 2, dust: null }, 'both')).toBe('middle')
  })

  it('never moves an item that has no value for the active mode', () => {
    const split = { price: 10, dust: 5000 }
    expect(zoneOf(item(4600, null), split, 'dust')).toBe('missing')
    expect(zoneOf(item(null, 9000), split, 'price')).toBe('missing')
    expect(zoneOf(item(1, null), split, 'both')).toBe('missing')
  })

  it('splits by the active mode', () => {
    const split = { price: 10, dust: 5000 }
    expect(zoneOf(item(10, 1), split, 'price')).toBe('above')
    expect(zoneOf(item(10, 1), split, 'dust')).toBe('below')
    expect(zoneOf(item(10, 1), split, 'both')).toBe('middle')
    expect(zoneOf(item(10, 5000), split, 'both')).toBe('above')
    expect(zoneOf(item(9, 1), split, 'both')).toBe('below')
  })
})

describe('slider scale', () => {
  it('is off at 0 and includes the top item at the far end', () => {
    expect(sliderToValue(0, 1, 100)).toBeNull()
    expect(sliderToValue(1000, 1, 100)).toBe(100)
    expect(valueToSlider(null, 1, 100)).toBe(0)
  })

  it('can split every pair of neighbours in a real currency tier', () => {
    const prices = [10, 6.4, 3.8, 3, 2.2, 1.9, 1.7, 1.6, 1.4, 1.1, 1, 0.77, 0.44, 0.09]
    const counts = new Set<number>()
    for (let pos = 1; pos <= 1000; pos++) {
      const v = sliderToValue(pos, 0.09, 10)!
      counts.add(prices.filter((p) => p >= v).length)
    }
    for (let n = 1; n < prices.length; n++) expect(counts).toContain(n)
  })

  it('round-trips and never reads as off for a saved value', () => {
    for (const pos of [1, 250, 500, 999]) expect(valueToSlider(sliderToValue(pos, 8000, 3.5e6), 8000, 3.5e6)).toBe(pos)
    expect(valueToSlider(0.01, 1, 100)).toBe(1)
  })
})

describe('batchTargets', () => {
  it('leaves out tiers with a rule the audited tier lacks, and exception tiers', () => {
    const from = sib('t1').block
    const tiers = [
      sib('exkaom', cond('Sockets', '<', '1')),
      sib('exjewels'),
      sib('3xabyss', cond('Sockets', '>=', 'AAA')),
      sib('t2'),
      sib('t3boss'),
    ]
    expect(batchTargets(tiers, from).map((s) => s.tier)).toEqual(['t2', 't3boss'])
  })

  it('allows tiers that share the audited tier’s own rules', () => {
    const stack = cond('StackSize', '>=', '3')
    expect(batchTargets([sib('t2', stack)], sib('t1', stack).block)).toHaveLength(1)
  })

  it('defaults to the nearest numbered tier', () => {
    expect(defaultTarget([sib('multispecial'), sib('t2'), sib('t1')])?.tier).toBe('t2')
    expect(defaultTarget([sib('hideable2'), sib('hideable')])?.tier).toBe('hideable2')
    expect(defaultTarget([])).toBeNull()
  })
})
