import { beforeEach, describe, expect, it } from 'vitest'
import { createSearchedNumbers, MAX_NUMBERS, type SearchedNumbers } from './searched-numbers'

let numbers: SearchedNumbers
beforeEach(() => {
  numbers = createSearchedNumbers()
})
const query = (value: { min?: number; max?: number }, id = 'life') => ({
  stats: [{ type: 'and', filters: [{ id, value }] }],
})
const search = (value: { min?: number; max?: number }, id?: string) => numbers.of(query(value, id), 'poe1')[0]

describe('createSearchedNumbers', () => {
  it('keeps the tier that was picked when min goes up before the search', () => {
    numbers.picked('poe1', 'life', { min: 100 })
    expect(search({ min: 108 })).toEqual({ statId: 'life', min: [108, 100], max: [] })
  })

  it('keeps it over more searches, until min goes below it', () => {
    numbers.picked('poe1', 'life', { min: 100 })
    search({ min: 100 })
    expect(search({ min: 105 }).min).toEqual([105, 100])
    expect(search({ min: 110 }).min).toEqual([110, 105, 100])
    expect(search({ min: 102 }).min).toEqual([102, 100])
    expect(search({ min: 95 }).min).toEqual([95])
    expect(search({ min: 110 }).min).toEqual([110, 95])
  })

  it('does so for a number that nobody picked, as in a bookmark', () => {
    search({ min: 100 })
    expect(search({ min: 105 }).min).toEqual([105, 100])
  })

  it('goes the other way for max', () => {
    numbers.picked('poe1', 'life', { max: -18 })
    expect(search({ max: -20 }).max).toEqual([-20, -18])
    expect(search({ max: -10 }).max).toEqual([-10])
  })

  it('forgets a stat that a search is without, and everything in the other game', () => {
    search({ min: 100 })
    search({ min: 1 }, 'mana')
    expect(search({ min: 105 }).min).toEqual([105])
    expect(numbers.of(query({ min: 110 }), 'poe2')[0].min).toEqual([110])
  })

  it('gives the same for the same search, also with a pick for the next one', () => {
    const q = query({ min: 90 })
    const first = numbers.of(q, 'poe1')
    numbers.picked('poe1', 'life', { min: 100 })
    expect(numbers.of(q, 'poe1')).toBe(first)
    expect(numbers.of(null, 'poe1')).toEqual([])
    expect(search({ min: 108 }).min).toEqual([108, 100, 90])
  })

  it('keeps a limited number', () => {
    for (let min = 1; min < 200; min++) search({ min })
    expect(search({ min: 200 }).min).toHaveLength(MAX_NUMBERS)
  })
})
