import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { asRecord, hiddenOn, type ListingRecord, rawItemIds, toRecord } from './listings'
import type { ModPools } from './types'

const fixture = (game: 'poe1' | 'poe2'): { id: string; item: Record<string, unknown> }[] =>
  JSON.parse(readFileSync(new URL(`../../test/fixtures/${game}/fetch-response.json`, import.meta.url), 'utf8')).result

describe('rawItemIds', () => {
  it('reads the granted skill of a wand, which the listing store drops', () => {
    const ids = fixture('poe2').flatMap((r) => rawItemIds(r.item))
    expect(ids).toContain('skill.mana_drain')
    expect(ids).toContain('explicit.stat_1600707273')
    expect(ids.filter((id) => id === 'skill.mana_drain')).toHaveLength(1)
  })

  it('takes any array with stat hashes, plus extended.hashes', () => {
    const item = {
      newMods: [{ hash: 'stat.explicit.stat_1' }, { hash: 'other.x' }, 'text', null],
      extended: { hashes: { explicit: [['explicit.stat_2', [0]], 'junk'] } },
    }
    expect(rawItemIds(item)).toEqual(['explicit.stat_1', 'explicit.stat_2'])
    expect(rawItemIds(null)).toEqual([])
  })

  it('caps what a forged item can carry', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ hash: `stat.explicit.stat_${i}` }))
    expect(rawItemIds({ explicitMods: many })).toHaveLength(100)
    expect(rawItemIds({ explicitMods: [{ hash: `stat.${'x'.repeat(500)}` }] })).toEqual([])
  })
})

describe('toRecord', () => {
  const item = { name: 'Doom Band', baseType: 'Diamond Ring', rarity: 'Rare', explicitMods: [{ hash: 'stat.a' }] }

  it('keeps only the listed fields, and a name only for uniques', () => {
    const listing = { account: { name: 'Seller' }, price: { amount: 1, currency: 'chaos' } }
    expect(toRecord({ id: 'x', listing, item })).toEqual({
      id: 'x',
      name: null,
      type: 'Diamond Ring',
      rarity: 'rare',
      identified: true,
      ids: ['a'],
    })
    expect(toRecord({ id: 'x', item: { ...item, rarity: 'Unique' } })?.name).toBe('Doom Band')
  })

  it('notes that an item is unidentified', () => {
    expect(toRecord({ id: 'x', item: { ...item, identified: false } })?.identified).toBe(false)
  })

  it('refuses what has no id, base or rarity', () => {
    expect(toRecord(null)).toBeNull()
    expect(toRecord({ item })).toBeNull()
    expect(toRecord({ id: 'x', item: { ...item, baseType: undefined } })).toBeNull()
    expect(toRecord({ id: 'x', item: { ...item, rarity: undefined } })).toBeNull()
    expect(toRecord({ id: 'x', item: { ...item, baseType: 'b'.repeat(500) } })).toBeNull()
  })
})

const IDS = [
  'cobalt',
  'crimson',
  'cobaltUnique',
  'eye',
  'mystery',
  'option|1',
  'option|2',
  'crimsonOption|1',
  'crimsonOption|2',
]

/** Sets are delta-encoded. */
const pools: ModPools = {
  schemaVersion: 1,
  ids: IDS,
  unexplained: [IDS.indexOf('mystery')],
  // empty, cobalt, crimson and crimsonOption|1, cobaltUnique, eye
  sets: [[], [0], [1, 6], [2], [3]],
  bases: {
    'Cobalt Jewel': ['jewel.base', 1, 3],
    'Crimson Jewel': ['jewel.base', 2, 0],
    'Twin Jewel': [null, 1, 0],
    'Chaos Orb': ['currency', 0, 0],
  },
  uniques: { "Watcher's Eye": { 'Cobalt Jewel': 4 } },
  categories: {
    'jewel.base': { label: 'Base Jewel', leaves: ['jewel.base'] },
    currency: { label: 'Currency', leaves: ['currency'] },
  },
  unmatched: 0,
}

const record = (over: Partial<ListingRecord> = {}): ListingRecord => ({
  id: 'x',
  name: null,
  type: 'Cobalt Jewel',
  rarity: 'rare',
  identified: true,
  ids: ['cobalt', 'crimson', 'cobaltUnique', 'eye'],
  ...over,
})
const unique = (over: Partial<ListingRecord> = {}) => record({ name: "Watcher's Eye", rarity: 'unique', ...over })

describe('asRecord', () => {
  it('copies the known fields of a well-formed record', () => {
    expect(asRecord({ ...record(), price: 1 })).toEqual(record())
  })

  it.each([
    null,
    { ...record(), id: '' },
    { ...record(), name: 1 },
    { ...record(), type: 'x'.repeat(129) },
    { ...record(), identified: 'yes' },
    { ...record(), ids: [1] },
    { ...record(), ids: Array(101).fill('a') },
  ])('refuses %o', (v) => expect(asRecord(v)).toBeNull())
})

describe('hiddenOn', () => {
  it('judges a unique in the data as that unique, also under its Foulborn name', () => {
    const answer = [{ key: "unique:Watcher's Eye", ids: ['cobalt', 'crimson', 'cobaltUnique'] }]
    expect(hiddenOn(pools, unique(), null)).toEqual(answer)
    expect(hiddenOn(pools, unique({ name: "Foulborn Watcher's Eye" }), null)).toEqual(answer)
  })

  it('judges a unique not in the data as a unique of its base', () => {
    expect(hiddenOn(pools, unique({ name: 'New Unique' }), 'jewel.base')).toEqual([
      { key: 'uniques:Cobalt Jewel', ids: ['cobalt', 'crimson', 'eye'] },
    ])
  })

  it('takes the first unique of a base for wrongly hidden, as a search for the category hides its stats', () => {
    expect(hiddenOn(pools, unique({ name: 'New Unique', type: 'Crimson Jewel', ids: ['eye'] }), null)).toEqual([
      { key: 'uniques:Crimson Jewel', ids: ['eye'] },
    ])
  })

  it('corrects the name and the base of a unique on a base that the file does not list for it', () => {
    // The name is judged by the sets of its listed bases, the base by the set of its uniques.
    expect(hiddenOn(pools, unique({ type: 'Crimson Jewel', ids: ['eye', 'crimson'] }), null)).toEqual([
      { key: "unique:Watcher's Eye", ids: ['crimson'] },
      { key: 'uniques:Crimson Jewel', ids: ['eye', 'crimson'] },
    ])
  })

  it.each(['New Jewel', 'Twin Jewel'])('keeps such a unique under its name only on a %s', (type) => {
    expect(hiddenOn(pools, unique({ type, ids: ['crimson'] }), null)).toEqual([
      { key: "unique:Watcher's Eye", ids: ['crimson'] },
    ])
  })

  it('judges any other item as its base and rarity', () => {
    expect(hiddenOn(pools, record(), null)).toEqual([
      { key: 'base:Cobalt Jewel', ids: ['crimson', 'cobaltUnique', 'eye'] },
    ])
  })

  it('judges an item whose base is not in the data as the searched category and its rarity', () => {
    expect(hiddenOn(pools, record({ type: 'New Jewel' }), 'jewel.base')).toEqual([
      { key: 'category:jewel.base', ids: ['cobaltUnique', 'eye'] },
    ])
    expect(hiddenOn(pools, unique({ name: 'New Unique', type: 'New Jewel' }), 'jewel.base')).toEqual([
      { key: 'category:jewel.base', ids: ['cobalt', 'crimson', 'eye'] },
    ])
  })

  it('answers nothing when there is nothing to judge by', () => {
    expect(hiddenOn(pools, record({ type: 'New Jewel' }), null)).toEqual([])
    expect(hiddenOn(pools, record({ type: 'New Jewel' }), 'new.category')).toEqual([])
    // The filter is never on for these: a base it can't place, and what has no stats at all.
    expect(hiddenOn(pools, record({ type: 'Twin Jewel' }), 'jewel.base')).toEqual([])
    expect(hiddenOn(pools, record({ type: 'Chaos Orb' }), null)).toEqual([])
    expect(hiddenOn(pools, record({ type: 'New Orb' }), 'currency')).toEqual([])
  })

  it.each(['__proto__', 'constructor'])('treats "%s" as an unknown name', (name) => {
    expect(hiddenOn(pools, record({ type: name }), name)).toEqual([])
    expect(hiddenOn(pools, unique({ name }), null)?.map((j) => j.key)).toEqual(['uniques:Cobalt Jewel'])
  })

  it('finds nothing on an unidentified item or one without stats', () => {
    expect(hiddenOn(pools, record({ identified: false }), null)?.[0].ids).toEqual([])
    expect(hiddenOn(pools, record({ ids: [] }), null)?.[0].ids).toEqual([])
  })

  it('takes an option stat for hidden only when all its options are', () => {
    const on = (type: string) => hiddenOn(pools, record({ type, ids: ['option', 'crimsonOption'] }), null)?.[0].ids
    expect(on('Cobalt Jewel')).toEqual(['option', 'crimsonOption'])
    expect(on('Crimson Jewel')).toEqual(['option'])
  })

  it('never counts a stat that is unexplained or not in the file', () => {
    expect(hiddenOn(pools, record({ ids: ['mystery', 'nothing', '__proto__', 'constructor'] }), null)?.[0].ids).toEqual(
      [],
    )
  })

  it('goes by the file alone, also when it is behind', () => {
    const behind = { ...pools, unmatched: 301 }
    expect(hiddenOn(behind, record({ ids: ['crimson'] }), null)?.[0].ids).toEqual(['crimson'])
  })
})

const dataFile = (game: 'poe1' | 'poe2') => new URL(`../../data/mod-pools-${game}.json`, import.meta.url)
const realData = (game: 'poe1' | 'poe2'): ModPools => JSON.parse(readFileSync(dataFile(game), 'utf8'))

describe.skipIf(!existsSync(dataFile('poe1')) || !existsSync(dataFile('poe2')))('the real data files', () => {
  it.each(['poe1', 'poe2'] as const)('%s: no listing of the fixtures has a hidden stat', (game) => {
    const data = realData(game)
    const judged = fixture(game).map((r) => hiddenOn(data, toRecord(r) as ListingRecord, null))
    expect(judged).toHaveLength(4)
    expect(judged.map((j) => j.length)).toEqual([1, 1, 1, 1])
    expect(judged.flatMap((j) => j.flatMap((k) => k.ids))).toEqual([])
  })

  // The data has these two only as `id|N`, one per passive or grant.
  it.each([
    ['a cluster jewel enchantment on a cluster jewel', 'Large Cluster Jewel', 'enchant.stat_3948993189', false],
    ['an anointment on an amulet', 'Agate Amulet', 'enchant.stat_2954116742', false],
    ['an anointment on a ring', 'Diamond Ring', 'enchant.stat_2954116742', true],
  ])('judges a bare option stat by all its variants: %s', (_, type, id, hidden) => {
    const data = realData('poe1')
    expect(data.ids).not.toContain(id)
    expect(data.ids.some((known) => known.startsWith(`${id}|`))).toBe(true)
    expect(hiddenOn(data, record({ type, ids: [id] }), null)?.[0].ids).toEqual(hidden ? [id] : [])
  })
})
