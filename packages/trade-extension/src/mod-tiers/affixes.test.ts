import { describe, expect, it } from 'vitest'
import type { ItemRef } from '../mod-pools/resolve'
import { resolveAffixes } from './affixes'
import { MOD_TIERS_SCHEMA, type ModTiers } from './types'

const data: ModTiers = {
  schemaVersion: MOD_TIERS_SCHEMA,
  stats: [],
  ladders: [],
  sets: [{}],
  bases: { 'Iron Ring': ['accessory.ring', 0], Wand: ['weapon.wand', 0], Shared: [null, 0] },
  categories: {
    accessory: { label: 'Accessory', leaves: ['accessory.ring', 'accessory.belt'] },
    'accessory.ring': { label: 'Ring', leaves: ['accessory.ring'] },
  },
  affixes: {
    stats: ['damage', 'life', 'rarity', 'speed'],
    byLeaf: {
      'accessory.ring': { p: [1, 2], s: [2] },
      'accessory.belt': { p: [1], s: [] },
      'weapon.wand': { p: [0, 3], s: [1] },
    },
  },
}
const any: ItemRef = { name: null, type: null, category: null, rarity: null }
const resolve = (item: Partial<ItemRef>) => resolveAffixes(data, { ...any, ...item })

describe('resolveAffixes', () => {
  it('goes by the type of the base, then by the category', () => {
    expect(resolve({ type: 'Iron Ring', category: 'weapon.wand' })).toEqual({ life: 'p', rarity: 'ps' })
    expect(resolve({ type: 'Wand' })).toEqual({ damage: 'p', speed: 'p', life: 's' })
    expect(resolve({ category: 'accessory' })).toEqual({ life: 'p', rarity: 'ps' })
  })

  it('has all types without an item, so a mod can be both on two of them', () => {
    expect(resolve({})).toEqual({ damage: 'p', life: 'ps', rarity: 'ps', speed: 'p' })
    expect(resolve({ rarity: 'rare' })).toEqual(resolve({}))
  })

  it('has none for a unique', () => {
    expect(resolve({ name: 'Ventor', type: 'Iron Ring' })).toEqual({})
    expect(resolve({ rarity: 'unique' })).toEqual({})
  })

  it('has no answer for what the data does not know', () => {
    expect(resolve({ type: 'constructor' })).toBeNull()
    expect(resolve({ type: 'Shared' })).toBeNull()
    expect(resolve({ category: 'toString' })).toBeNull()
    expect(resolveAffixes({ ...data, affixes: undefined }, any)).toBeNull()
  })
})
