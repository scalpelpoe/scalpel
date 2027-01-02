import { describe, expect, it } from 'vitest'
import type { ListingMod } from '../listings/types'
import { belowTier, resolveSearchedTiers, statNumbers } from './searched'
import type { ModTiers, PackedTier } from './types'

const tier = (n: number, min: number, max: number): PackedTier => [n, `T${n}`, 1, min, max, '']

const data: ModTiers = {
  schemaVersion: 1,
  stats: ['damage', 'mana', 'requirements', 'same'],
  ladders: [
    // "Adds # to #", as averages: a tier reaches into the one above.
    { affix: 'p', tiers: [tier(1, 46, 68.5), tier(2, 36.5, 55), tier(3, 28.5, 43), tier(4, 22, 34.5)] },
    { affix: 'p', tiers: [tier(1, 60, 70), tier(2, 50, 59), tier(3, 40, 49), tier(4, 21, 39)] },
    { affix: 'p', with: 'Spell Damage', tiers: [tier(1, 41, 45), tier(2, 21, 24)] },
    { affix: 's', tiers: [tier(1, -32, -28), tier(2, -27, -18), tier(3, -17, -10)] },
    { affix: 's', tiers: [tier(1, 4, 6), tier(2, 4, 6), tier(3, 1, 3)] },
  ],
  sets: [{ 0: [0], 1: [1, 2], 2: [3], 3: [4] }],
  bases: { Wand: ['weapon.wand', 0] },
  categories: {},
}

type Numbers = { min?: number | number[]; max?: number | number[] }
const searched = ({ min = [], max = [] }: Numbers, name = 'mana') =>
  resolveSearchedTiers(data, [{ statId: `explicit.${name}`, min: [min].flat(), max: [max].flat() }], ['Wand']).Wand?.[
    `explicit.${name}`
  ]
const mod = (...affixes: Array<Array<[number, number]>>): ListingMod => {
  const all = affixes.map((ranges) => ranges.map(([min, max]) => ({ min, max })))
  return {
    text: '',
    kind: 'explicit',
    statIds: [],
    affixName: null,
    tier: null,
    ...(all.length ? { magnitudes: all[0] } : {}),
    ...(all.length > 1 ? { allMagnitudes: all } : {}),
  }
}
const below = (m: ListingMod, stat: Numbers, name?: string) => {
  const found = searched(stat, name)
  return found ? belowTier(m, found) : 'no tier searched'
}

describe('statNumbers', () => {
  const filter = (id: string, value?: unknown, more = {}) => ({ id, value, ...more })

  it('takes the numbers of the stats that are on', () => {
    const stats = [
      { type: 'and', filters: [filter('a', { min: 5 }), filter('b', { max: 9 }), filter('c'), filter('d', {})] },
      { type: 'count', filters: [filter('e', { min: 1, max: 2 }), filter('f', { min: 3 }, { disabled: true })] },
      { type: 'not', filters: [filter('g', { min: 1 })] },
      { type: 'and', disabled: true, filters: [filter('h', { min: 1 })] },
      { type: 'and', filters: [filter('a', { min: 7 })] },
    ]
    const found = [
      { statId: 'a', min: 5 },
      { statId: 'b', max: 9 },
      { statId: 'e', min: 1, max: 2 },
    ]
    expect(statNumbers({ stats })).toEqual(found)
    expect(statNumbers({ query: { stats } })).toEqual(found)
  })

  it.each([
    null,
    'x',
    {},
    { stats: 'x' },
    { stats: [7, { filters: [null, { id: 5 }, { id: 'a', value: { min: '5' } }] }] },
  ])('has none in %j', (query) => expect(statNumbers(query)).toEqual([]))
})

describe('resolveSearchedTiers', () => {
  it('knows a tier by its lowest roll only', () => {
    expect(searched({ min: 40 })?.ladders.map((l) => l.wanted)).toEqual([3, null])
    expect(searched({ min: 45 })).toBeUndefined()
    expect(searched({ max: 49 })).toBeUndefined()
    expect(searched({})).toBeUndefined()
  })

  it('goes by the max where low is best', () => {
    expect(searched({ max: -18 }, 'requirements')?.ladders[0].wanted).toBe(2)
    expect(searched({ min: -27 }, 'requirements')).toBeUndefined()
  })

  it('takes an earlier number when the one of now is no limit', () => {
    expect(searched({ min: [45, 42, 40] })).toMatchObject({ limit: 40, ladders: [{ wanted: 3 }, {}] })
    expect(searched({ min: [50, 40] })).toMatchObject({ limit: 50, ladders: [{ wanted: 2 }, {}] })
    expect(searched({ max: [-20, -18] }, 'requirements')?.limit).toBe(-18)
  })

  it('leaves out bases and stats it has no tiers for', () => {
    const stats = [
      { statId: 'explicit.mana', min: [40], max: [] },
      { statId: 'pseudo.mana', min: [40], max: [] },
    ]
    const reply = resolveSearchedTiers(data, stats, ['Wand', 'Nothing', '__proto__', 'constructor'])
    expect(Object.keys(reply)).toEqual(['Wand'])
    expect(Object.keys(reply.Wand)).toEqual(['explicit.mana'])
  })
})

describe('belowTier', () => {
  it('finds a lower tier that overlaps with the searched one', () => {
    const t4 = mod([
      [17, 27],
      [27, 42],
    ])
    const t3 = mod([
      [21, 32],
      [36, 54],
    ])
    expect(below(t4, { min: 28.5 }, 'damage')).toEqual({ wanted: 3, isSameList: true })
    expect(below(t3, { min: 28.5 }, 'damage')).toBeNull()
  })

  it('leaves the searched tier and the better ones alone', () => {
    expect(below(mod([[40, 49]]), { min: 40 })).toBeNull()
    expect(below(mod([[60, 70]]), { min: 40 })).toBeNull()
    expect(below(mod([[21, 39]]), { min: 40 })).toEqual({ wanted: 3, isSameList: true })
  })

  it('marks two mods in one line when neither is good enough', () => {
    expect(below(mod([[21, 24]], [[21, 39]]), { min: 40 })).toEqual({ wanted: 3, isSameList: false })
    expect(below(mod([[21, 24]], [[40, 49]]), { min: 40 })).toBeNull()
  })

  it('compares a mod from another list by its rolls', () => {
    expect(below(mod([[41, 45]]), { min: 40 })).toBeNull()
    expect(below(mod([[21, 24]]), { min: 40 })).toEqual({ wanted: 3, isSameList: false })
  })

  it('works where low is best, whichever sign the site gives the rolls', () => {
    for (const range of [
      [-17, -10],
      [10, 17],
      [-10, -17],
    ] as Array<[number, number]>)
      expect(below(mod([range]), { max: -18 }, 'requirements')).toEqual({ wanted: 2, isSameList: true })
    expect(below(mod([[-27, -18]]), { max: -18 }, 'requirements')).toBeNull()
    expect(below(mod([[-32, -28]]), { max: -18 }, 'requirements')).toBeNull()
  })

  it('does not tell tiers with the same rolls apart', () => {
    expect(below(mod([[4, 6]]), { min: 4 }, 'same')).toBeNull()
    expect(below(mod([[1, 3]]), { min: 4 }, 'same')).toEqual({ wanted: 2, isSameList: true })
  })

  it('says nothing when the rolls are not those of a known tier', () => {
    expect(below(mod(), { min: 40 })).toBeNull()
    expect(below(mod([[20, 39]]), { min: 40 })).toBeNull()
    expect(below(mod([[21, 39]], [[1, 2]]), { min: 40 })).toBeNull()
    expect(below({ ...mod([[21, 39]]), allMagnitudes: [] }, { min: 40 })).toBeNull()
  })
})
