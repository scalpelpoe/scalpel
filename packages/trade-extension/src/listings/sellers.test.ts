import { describe, expect, it } from 'vitest'
import type { Rates } from '../background/prices'
import { listing } from '../content/test-helpers'
import { groupSellers, totalOf } from './sellers'
import type { Listing } from './types'

const L = (id: string, account: string, amount?: number, currency = 'chaos'): Listing => ({
  ...listing(id),
  seller: { account, character: null },
  price: amount === undefined ? null : { amount, currency },
})

const rates: Rates = {
  game: 'poe1',
  league: 'Standard',
  chaosPerDivine: 200,
  chaosValue: { chaos: 1, divine: 200, alch: 0.5 },
  fetchedAt: 0,
}
const rates2: Rates = { ...rates, game: 'poe2', chaosValue: { exalted: 1, divine: 200 } }

describe('totalOf', () => {
  it('sums one currency exactly, without float noise', () => {
    expect(totalOf([L('a', 'x', 0.1, 'divine'), L('b', 'x', 0.2, 'divine')], rates, 'poe1')).toEqual({
      amounts: [{ amount: 0.3, currency: 'divine' }],
      approx: false,
      unpriced: 0,
      value: 60,
    })
  })

  it('converts several currencies to divine from 1 divine up', () => {
    expect(totalOf([L('a', 'x', 1, 'divine'), L('b', 'x', 100)], rates, 'poe1')).toEqual({
      amounts: [{ amount: 1.5, currency: 'divine' }],
      approx: true,
      unpriced: 0,
      value: 300,
    })
    expect(totalOf([L('a', 'x', 100, 'alch'), L('b', 'x', 150)], rates, 'poe1').amounts).toEqual([
      { amount: 1, currency: 'divine' },
    ])
  })

  it('converts to the base currency of the game below 1 divine', () => {
    expect(totalOf([L('a', 'x', 10, 'alch'), L('b', 'x', 3)], rates, 'poe1').amounts).toEqual([
      { amount: 8, currency: 'chaos' },
    ])
    expect(totalOf([L('a', 'x', 0.5, 'divine'), L('b', 'x', 3, 'exalted')], rates2, 'poe2').amounts).toEqual([
      { amount: 103, currency: 'exalted' },
    ])
  })

  it.each([
    ['a currency has no rate', rates],
    ['there are no rates', null],
    ['the rates are for the other game', rates2],
  ])('keeps one amount per currency when %s', (_, r) => {
    const total = totalOf(
      [L('a', 'x', 2, 'mirror'), L('b', 'x', 3), L('c', 'x', 1, 'mirror'), L('d', 'x', 4)],
      r,
      'poe1',
    )
    expect(total).toEqual({
      amounts: [
        { amount: 3, currency: 'mirror' },
        { amount: 7, currency: 'chaos' },
      ],
      approx: false,
      unpriced: 0,
      value: null,
    })
  })

  it('counts listings without a price and then has no sorting value', () => {
    expect(totalOf([L('a', 'x', 2), L('b', 'x')], rates, 'poe1')).toEqual({
      amounts: [{ amount: 2, currency: 'chaos' }],
      approx: false,
      unpriced: 1,
      value: null,
    })
    expect(totalOf([L('a', 'x'), L('b', 'x')], rates, 'poe1')).toEqual({
      amounts: [],
      approx: false,
      unpriced: 2,
      value: null,
    })
  })

  it('takes Object.prototype names as currencies without a rate', () => {
    const total = totalOf([L('a', 'x', 1, 'constructor'), L('b', 'x', 2, '__proto__')], rates, 'poe1')
    expect(total.value).toBeNull()
    expect(total.amounts).toEqual([
      { amount: 1, currency: 'constructor' },
      { amount: 2, currency: '__proto__' },
    ])
  })
})

describe('groupSellers', () => {
  const accounts = (ls: Listing[], sort: 'count' | 'total') =>
    groupSellers(ls, rates, 'poe1', sort).map((s) => s.account)

  it('keeps sellers with two or more listings, with their listings and total', () => {
    const ls = [L('a', 'x', 1), L('b', 'y', 1), L('c', 'x', 2)]
    expect(groupSellers(ls, rates, 'poe1', 'count')).toEqual([
      { account: 'x', listings: [ls[0], ls[2]], total: totalOf([ls[0], ls[2]], rates, 'poe1') },
    ])
  })

  it('takes Object.prototype names as accounts', () => {
    const ls = [L('a', 'constructor', 1), L('b', '__proto__', 1), L('c', 'constructor', 1), L('d', '__proto__', 1)]
    expect(accounts(ls, 'count')).toEqual(['constructor', '__proto__'])
  })

  it('sorts by count, ties in search order', () => {
    const ls = ['x', 'y', 'z', 'z', 'z', 'y', 'x'].map((a, i) => L(`${i}`, a, 1))
    expect(accounts(ls, 'count')).toEqual(['z', 'x', 'y'])
  })

  it('sorts by total without rates only when all prices are in one currency', () => {
    const order = (ls: Listing[]) => groupSellers(ls, null, 'poe1', 'total').map((s) => s.account)
    const one = [L('1', 'dear', 5), L('2', 'dear', 5), L('3', 'cheap', 1), L('4', 'cheap', 1)]
    expect(order(one)).toEqual(['cheap', 'dear'])
    expect(order([...one, L('5', 'other', 1, 'divine'), L('6', 'other', 1, 'divine')])).toEqual([
      'dear',
      'cheap',
      'other',
    ])
    expect(order([L('7', 'gap', 1, 'divine'), L('8', 'gap'), ...one])).toEqual(['cheap', 'dear', 'gap'])
  })

  it('sorts by total, lowest first, unknown last, ties by count then search order', () => {
    const ls = [
      L('1', 'unknown', 1, 'mirror'),
      L('2', 'unknown', 1, 'mirror'),
      L('3', 'dear', 5),
      L('4', 'dear', 5),
      L('5', 'pair', 2),
      L('6', 'pair', 2),
      L('7', 'later', 2),
      L('8', 'later', 2),
      L('9', 'three', 1),
      L('10', 'three', 1),
      L('11', 'three', 2),
      L('12', 'unpriced', 1),
      L('13', 'unpriced'),
      L('14', 'unpriced'),
    ]
    expect(accounts(ls, 'total')).toEqual(['three', 'pair', 'later', 'dear', 'unpriced', 'unknown'])
  })
})
