import { describe, expect, it } from 'vitest'
import { parseCurrentUniques, parseUniques } from './lua.mjs'
import { createBaseResolver } from './sources.mjs'
import { base, mod, setup } from './test-setup.mjs'
import { findRollLosses, packRolls } from './unique-rolls.mjs'

const TEXTS = {
  'explicit.life': '# to maximum Life',
  'implicit.life': '# to maximum Life',
  'explicit.fire': '#% to Fire Resistance',
  'explicit.cost': '#% increased Mana Cost',
  'explicit.adds': 'Adds # to # Fire Damage',
  'explicit.regen': '# Life Regeneration per second',
}
const MODS = {
  Life1: mod('unique', { text: '+(40-60) to maximum Life', stats: [{ id: 's', min: 40, max: 60 }] }),
  Life2: mod('unique', { text: '+(5-10) to maximum Life' }),
  Fire1: mod('unique', { text: '+(20-30)% to Fire Resistance' }),
  Cost1: mod('unique', { text: '(10-20)% reduced Mana Cost', stats: [{ id: 's', min: -20, max: -10 }] }),
  Adds1: mod('unique', { text: 'Adds (1-4) to (6-10) Fire Damage' }),
  Regen1: mod('unique', { text: '(1.5-3) Life Regeneration per second' }),
  Fixed1: mod('unique', { text: '+50 to maximum Life' }),
  BaseLife: mod('unique', { text: '+(25-30) to maximum Life' }),
}
const BASES = { belt: base('Belt', { name: 'Plate Belt', implicits: ['BaseLife'] }) }

/** Both readings of the same blocks, as the build has them. `{unique: {stat: roll}}`. */
function pack(lua, { game = 'poe1', ...rest } = {}) {
  const resolve = createBaseResolver(['Plate Belt'])
  const { sources, index } = setup({
    game,
    texts: TEXTS,
    mods: MODS,
    baseItems: BASES,
    uniques: parseUniques(lua).map(resolve),
    currentUniques: parseCurrentUniques(lua),
    ...rest,
  })
  const { file, report } = packRolls(sources, index)
  const named = Object.entries(file.uniques).map(([name, rolls]) => [
    name,
    Object.fromEntries(Object.entries(rolls).map(([at, roll]) => [file.stats[at], roll])),
  ])
  return { rolls: Object.fromEntries(named), unread: report.unread }
}
const block = (...rows) => `[[\n${rows.join('\n')}\n]]`

describe('packRolls', () => {
  it('tells an implicit from an explicit of the same stat', () => {
    expect(pack(block('U', 'Plate Belt', 'Implicits: 1', 'BaseLife', 'Life1', 'Fire1')).rolls.U).toEqual({
      'explicit.life': [40, 60],
      'explicit.fire': [20, 30],
      'implicit.life': [25, 30],
    })
  })

  it('has the roll of today, also where an old one was wider', () => {
    const versions = ['Variant: Pre 3.0', 'Variant: Current', '{variant:1}Life1[10,90]', '{variant:2}Life1']
    expect(pack(block('U', 'Plate Belt', ...versions)).rolls.U).toEqual({ 'explicit.life': [40, 60] })
  })

  it('does not have a stat that only old ones have', () => {
    const versions = ['Variant: Pre 3.0', 'Variant: Current', '{variant:1}Fire1', 'Life1']
    expect(pack(block('U', 'Plate Belt', ...versions)).rolls.U).toEqual({ 'explicit.life': [40, 60] })
  })

  it('adds up the lines of one stat, and a fixed one to a roll', () => {
    expect(pack(block('U', 'Plate Belt', 'Life1', 'Life2', 'Fixed1')).rolls.U).toEqual({ 'explicit.life': [95, 120] })
  })

  it('covers the variants that drop, each with the lines that all have', () => {
    const variants = ['Variant: A', 'Variant: B', 'Life2', '{variant:1}Life1', '{variant:2}Fixed1', '{variant:2}Fire1']
    expect(pack(block('U', 'Plate Belt', ...variants)).rolls.U).toEqual({
      'explicit.life': [45, 70],
      'explicit.fire': [20, 30],
    })
  })

  it('covers a variant that only has the line that all have', () => {
    const variants = ['Variant: A', 'Variant: B', 'Life1', '{variant:1}Life2']
    expect(pack(block('U', 'Plate Belt', ...variants)).rolls.U).toEqual({ 'explicit.life': [40, 70] })
  })

  it('adds up what two groups of variants can have', () => {
    const names = ['A', 'B', 'C', 'D'].map((name) => `Variant: ${name}`)
    const rows = [
      '{variant:1}{group:1}Life1',
      '{variant:2}{group:1}Fire1',
      '{variant:3}{group:2}Life2',
      '{variant:4}{group:2}Regen1',
    ]
    expect(pack(block('U', 'Plate Belt', ...names, ...rows)).rolls.U['explicit.life']).toEqual([5, 70])
  })

  it('does not give an item the same variant twice', () => {
    const rows = ['Variant: A', 'Variant: B', '{variant:1}{group:1,2}Life1', '{variant:2}{group:1,2}Fire1']
    expect(pack(block('U', 'Plate Belt', ...rows)).rolls.U['explicit.life']).toEqual([40, 60])
  })

  it('has no implicit that another mod of the item scales', () => {
    const mods = { ...MODS, Scale: mod('unique', { text: '(80-100)% increased Implicit Modifier magnitudes' }) }
    const lua = block('U', 'Plate Belt', 'Implicits: 1', 'BaseLife', 'Scale', 'Life1')
    expect(pack(lua, { mods }).rolls.U).toEqual({ 'explicit.life': [40, 60] })
  })

  it('covers the blocks of one name', () => {
    const lua = `${block('U', 'Plate Belt', 'Life1')},\n${block('U', 'Plate Belt', 'Life2')}`
    expect(pack(lua).rolls.U).toEqual({ 'explicit.life': [5, 60] })
  })

  it('takes the roll that the block gives in place of the mod, in the words of the site', () => {
    expect(pack(block('U', 'Plate Belt', 'Life1[70,80]', 'Cost1[-15,-5]')).rolls.U).toEqual({
      'explicit.life': [70, 80],
      'explicit.cost': [-15, -5],
    })
  })

  it('leaves out a stat with a line that it cannot read, and says so', () => {
    const { rolls, unread } = pack(block('U', 'Plate Belt', 'Life1', 'Life2[1,2]', 'Fire1'))
    expect(rolls.U).toEqual({ 'explicit.fire': [20, 30] })
    expect(unread).toEqual(['U: # to maximum Life'])
  })

  it('says how fine a roll is, by the numbers on the item and not by their average', () => {
    expect(pack(block('U', 'Plate Belt', 'Regen1', 'Adds1')).rolls.U).toEqual({
      'explicit.regen': [1.5, 3, 1],
      'explicit.adds': [3.5, 7],
    })
  })

  it('reads a line that is a text', () => {
    expect(pack(block('U', 'Plate Belt', '+(7-9)% to Fire Resistance')).rolls.U).toEqual({ 'explicit.fire': [7, 9] })
  })

  it('has no unique without a roll', () => expect(pack(block('U', 'Plate Belt', 'Fixed1')).rolls).toEqual({}))

  it('takes the implicits of a PoE2 base, unless the block says no', () => {
    const poe2 = { game: 'poe2' }
    expect(pack(block('U', 'Plate Belt', 'Fire1'), poe2).rolls.U['implicit.life']).toEqual([25, 30])
    expect(pack(block('U', 'Plate Belt', 'Base Implicits: false', 'Fire1'), poe2).rolls.U).toEqual({
      'explicit.fire': [20, 30],
    })
    // Some blocks list it as well
    const both = block('U', 'Plate Belt', 'Implicits: 1', 'BaseLife', 'Fire1')
    expect(pack(both, poe2).rolls.U['implicit.life']).toEqual([25, 30])
    // PoE1's blocks list them
    expect(pack(block('U', 'Plate Belt', 'Fire1')).rolls.U).toEqual({ 'explicit.fire': [20, 30] })
  })

  it('has the mods of a unique without a block', () => {
    const uniques = [{ name: "Watcher's Eye", bases: [], lines: ['Life1', 'Fire1'] }]
    expect(pack('', { uniques }).rolls["Watcher's Eye"]).toEqual({
      'explicit.life': [40, 60],
      'explicit.fire': [20, 30],
    })
  })

  it('takes a Foulborn mod only for a stat that the unique does not have itself', () => {
    const mods = {
      ...MODS,
      MutatedUniqueLife: mod('unique', { text: '+(200-300) to maximum Life' }),
      MutatedUniqueFire: mod('unique', { text: '+(1-3)% to Fire Resistance' }),
    }
    const foulborn = new Map([['U', ['+(200-300) to maximum Life', '+(1-3)% to Fire Resistance']]])
    expect(pack(block('U', 'Plate Belt', 'Life1'), { mods, foulborn }).rolls.U).toEqual({
      'explicit.life': [40, 60],
      'explicit.fire': [1, 3],
    })
  })
})

describe('findRollLosses', () => {
  const file = (count) => ({
    stats: ['a'],
    uniques: Object.fromEntries(Array.from({ length: count }, (_, i) => [i, { 0: [1, 2] }])),
  })
  it('is quiet about a small loss and without a last file', () => {
    expect(findRollLosses(file(10), file(9))).toEqual([])
    expect(findRollLosses(undefined, file(1))).toEqual([])
  })
  it('has a line for each count that fell', () => {
    expect(findRollLosses(file(10), file(8))).toEqual(['uniques: 10 last time, 8 now', 'rolls: 10 last time, 8 now'])
  })
})
