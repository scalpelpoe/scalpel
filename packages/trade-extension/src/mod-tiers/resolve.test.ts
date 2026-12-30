import { describe, expect, it } from 'vitest'
import type { ItemRef } from '../mod-pools/resolve'
import { resolveStatTiers, type TierGroup } from './resolve'
import type { ModTiers, PackedLadder } from './types'

const LIFE = 'explicit.stat_life'

/** One tier, whose name says which ladder it is. */
const ladder = (name: string, over: Partial<PackedLadder> = {}): PackedLadder => ({
  affix: 'p',
  tiers: [[1, name, 80, 100, 119, '100-119']],
  ...over,
})

const LADDERS = [
  ladder('wide'),
  ladder('cuirass'),
  ladder('robe'),
  ladder('hybrid', { with: '+# to Armour' }),
  ladder('shaper', { source: 'Shaper' }),
  ladder('suffix', { affix: 's' }),
]

const SETS: ModTiers['sets'] = [{}, { 0: [0] }, { 0: [0, 4, 5] }, { 0: [1] }, { 0: [2] }, { 0: [0, 3] }, { 1: [0] }]

const many = (name: string, count: number, category: string, set: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i): [string, [string, number]] => [
      `${name} ${String(i + 1).padStart(2, '0')}`,
      [category, set],
    ]),
  )

const BASES: ModTiers['bases'] = {
  'Silk Gloves': ['armour.gloves', 1],
  'Iron Gauntlets': ['armour.gloves', 5],
  'Iron Ring': ['accessory.ring', 2],
  'Plain Ring': ['accessory.ring', 6],
  'Broad Quiver': ['armour.quiver', 1],
  'Odd Thing': [null, 2],
}

const data = (over: Partial<ModTiers> = {}): ModTiers => ({
  schemaVersion: 1,
  stats: ['stat_life', 'stat_fire'],
  ladders: LADDERS,
  sets: SETS,
  bases: BASES,
  categories: {
    armour: { label: 'Armour', leaves: ['armour.chest', 'armour.gloves'] },
    'armour.chest': { label: 'Body Armour', leaves: ['armour.chest'] },
    'armour.gloves': { label: 'Gloves', leaves: ['armour.gloves'] },
    'armour.quiver': { label: 'Quiver', leaves: ['armour.quiver'] },
    'accessory.ring': { label: 'Ring', leaves: ['accessory.ring'] },
    'monster.beast': { label: 'Beast', leaves: ['monster.beast'] },
  },
  ...over,
})

const CHESTS = data({
  bases: {
    ...BASES,
    'Iron Cuirass': ['armour.chest', 3],
    'Fur Plate': ['armour.chest', 3],
    ...many('Robe', 12, 'armour.chest', 4),
  },
})

const item = (over: Partial<ItemRef> = {}): ItemRef => ({
  name: null,
  type: null,
  category: null,
  rarity: null,
  ...over,
})

function groups(over: Partial<ItemRef> = {}, from = data(), stat = LIFE): TierGroup[] {
  const reply = resolveStatTiers(from, stat, item(over))
  if (reply.status !== 'tiers') throw new Error(reply.status)
  return reply.groups
}

/** Each group as `[label, names of its sections' ladders]`. */
const summary = (all: TierGroup[]) => all.map((g) => [g.label, g.sections.map((s) => s.tiers[0].name).join()])

describe('resolveStatTiers', () => {
  it('gives the sections of a base in one group, in the order of its set', () => {
    const [group, ...rest] = groups({ type: 'Iron Ring' })
    expect(rest).toEqual([])
    expect(group.label).toBeNull()
    expect(summary([group])).toEqual([[null, 'wide,shaper,suffix']])
  })

  it('unpacks the tiers, the affix and what is missing', () => {
    expect(groups({ type: 'Iron Ring' })[0].sections.slice(0, 2)).toEqual([
      {
        affix: 'prefix',
        with: null,
        source: null,
        tiers: [{ tier: 1, name: 'wide', ilvl: 80, min: 100, max: 119, text: '100-119' }],
      },
      expect.objectContaining({ affix: 'prefix', with: null, source: 'Shaper' }),
    ])
    expect(groups({ type: 'Iron Ring' })[0].sections[2].affix).toBe('suffix')
    expect(groups({ type: 'Iron Gauntlets' })[0].sections[1].with).toBe('+# to Armour')
  })

  it('gives one group per ladder without a base: plain ones, then hybrids, then those with a source', () => {
    const all = groups()
    expect(all.every((g) => g.sections.length === 1)).toBe(true)
    // 'Odd Thing' has no category, 'Plain Ring' no tiers for the stat.
    expect(summary(all)).toEqual([
      ['Gloves, Quiver, Ring', 'wide'],
      ['Ring', 'suffix'],
      ['Gloves', 'hybrid'],
      ['Ring', 'shaper'],
    ])
  })

  it('puts the ladder with the most bases first, then goes by label', () => {
    const from = data({
      sets: [{ 0: [0] }, { 0: [1] }, { 0: [2] }],
      bases: {
        Ring: ['accessory.ring', 0],
        Quiver: ['armour.quiver', 1],
        'Glove 1': ['armour.gloves', 2],
        'Glove 2': ['armour.gloves', 2],
      },
    })
    expect(summary(groups({}, from))).toEqual([
      ['Gloves', 'robe'],
      ['Quiver', 'cuirass'],
      ['Ring', 'wide'],
    ])
  })

  it('gives only the leaves of a category', () => {
    expect(summary(groups({ category: 'armour' }))).toEqual([['Gloves', 'wide,hybrid']])
    expect(summary(groups({ category: 'armour.quiver' }))).toEqual([['Quiver', 'wide']])
  })

  it('gives one group when all lists are of the same types, in the order they had', () => {
    expect(summary(groups({ category: 'accessory.ring' }))).toEqual([['Ring', 'wide,suffix,shaper']])
  })

  it('merges nothing when the labels differ, not even those that are the same', () => {
    const from = data({ bases: { ...BASES, 'Iron Boots': ['armour.boots', 1] } })
    expect(summary(groups({}, from))).toEqual([
      ['Gloves, Quiver, Ring, armour.boots', 'wide'],
      ['Ring', 'suffix'],
      ['Gloves', 'hybrid'],
      ['Ring', 'shaper'],
    ])
  })

  it('names a type with two ladders of one kind by its bases: two or fewer all, more by the first', () => {
    expect(summary(groups({ category: 'armour.chest' }, CHESTS))).toEqual([
      ['Robe 01 and 11 more', 'robe'],
      ['Fur Plate, Iron Cuirass', 'cuirass'],
    ])
  })

  it('names whole types first, then the parts with the most bases', () => {
    const from = data({
      bases: {
        ...CHESTS.bases,
        'Zed Vest': ['armour.chest', 1],
        'Amber Band': ['accessory.ring', 1],
        'Bone Band': ['accessory.ring', 1],
        'Coral Band': ['accessory.ring', 3],
      },
    })
    expect(groups({}, from).find((g) => g.sections[0].tiers[0].name === 'wide')?.label).toBe(
      'Gloves, Quiver, Amber Band and 2 more, Zed Vest',
    )
  })

  it('answers a fractured stat like an explicit one', () => {
    expect(resolveStatTiers(data(), 'fractured.stat_life', item())).toEqual(resolveStatTiers(data(), LIFE, item()))
  })

  it.each([
    'pseudo.stat_life',
    'crafted.stat_life',
    'implicit.stat_life',
    'desecrated.stat_life',
    'explicit.stat_new',
    'stat_life',
    '',
  ])('answers none for the stat "%s"', (statId) => {
    expect(resolveStatTiers(data(), statId, item())).toEqual({ status: 'none' })
  })

  it('answers none where the stat has no tiers on a known base or category', () => {
    expect(resolveStatTiers(data(), LIFE, item({ type: 'Plain Ring' }))).toEqual({ status: 'none' })
    expect(resolveStatTiers(data(), 'explicit.stat_fire', item({ category: 'armour.quiver' }))).toEqual({
      status: 'none',
    })
  })

  it('answers a base without a category that is selected', () => {
    expect(summary(groups({ type: 'Odd Thing' }))).toEqual([[null, 'wide,shaper,suffix']])
  })

  it.each([
    { name: 'Headhunter' },
    { name: 'Headhunter', type: 'Iron Ring' },
    { rarity: 'unique' },
    { type: 'Iron Ring', rarity: 'uniquefoil' },
  ])('answers unique for %o', (ref) => {
    expect(resolveStatTiers(data(), LIFE, item(ref))).toEqual({ status: 'unique' })
  })

  it('answers unavailable for a base or category that the file does not have', () => {
    for (const ref of [{ type: 'New Base' }, { category: 'new.category' }])
      expect(resolveStatTiers(data(), LIFE, item(ref))).toEqual({ status: 'unavailable' })
  })

  it('answers none for a category that it knows and that has no bases', () => {
    expect(resolveStatTiers(data(), LIFE, item({ category: 'monster.beast' }))).toEqual({ status: 'none' })
  })

  it.each(['__proto__', 'constructor', 'toString'])('takes nothing from the prototype for "%s"', (key) => {
    expect(resolveStatTiers(data(), LIFE, item({ type: key }))).toEqual({ status: 'unavailable' })
    expect(resolveStatTiers(data(), LIFE, item({ category: key }))).toEqual({ status: 'unavailable' })
    for (const statId of [key, `explicit.${key}`, `${key}.stat_life`])
      for (const ref of [{}, { type: 'Iron Ring' }])
        expect(resolveStatTiers(data(), statId, item(ref))).toEqual({ status: 'none' })
  })
})
