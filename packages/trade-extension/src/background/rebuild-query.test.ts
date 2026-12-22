import { describe, expect, it } from 'vitest'
import { queryFromTitle } from './rebuild-query'

type Q = {
  name?: string
  type?: string
  filters?: { type_filters: { filters: { category: { option: string }; rarity?: { option: string } } } }
}
const poe2 = (title: string) => queryFromTitle('poe2', title) as Q | null
const poe1 = (title: string) => queryFromTitle('poe1', title) as Q | null
const category = (q: Q | null) => q?.filters?.type_filters.filters.category.option
const rarity = (q: Q | null) => q?.filters?.type_filters.filters.rarity?.option

describe('queryFromTitle', () => {
  it('finds the unique a title names, alone or with other words', () => {
    expect(poe2('Headhunter')).toEqual({
      status: { option: 'available' },
      stats: [{ type: 'and', filters: [] }],
      name: 'Headhunter',
      type: 'Heavy Belt',
    })
    expect(poe2("Hyrri's Ire Armoured Vest")).toMatchObject({ name: "Hyrri's Ire", type: 'Adorned Coat' })
    expect(poe2('Megalomaniac Diamond')).toMatchObject({ name: 'Megalomaniac', type: 'Diamond' })
    expect(poe2('Heart of the Well Diamond [ good mods ]')).toMatchObject({ name: 'Heart of the Well' })
    expect(poe2("Ventor's Gamble Gold Ring 6 implicit 6 affixes")).toMatchObject({ name: "Ventor's Gamble" })
  })

  it('ignores case, apostrophes and accents', () => {
    expect(poe2('alphas howl')).toMatchObject({ name: "Alpha's Howl" })
    expect(poe2('Alpha\u2019s Howl')).toMatchObject({ name: "Alpha's Howl" })
    expect(poe1('mjolner')).toMatchObject({ name: 'Mj\u00f6lner' })
  })

  it('uses the name alone for a unique with more than one base', () => {
    const q = poe1('Stormblood')
    expect(q?.name).toBe('Stormblood')
    expect(q).not.toHaveProperty('type')
  })

  it('falls back to rare gear of the item kind, and never adds stats', () => {
    for (const [title, option] of [
      ['Bow T1 Good Mods Template', 'weapon.bow'],
      ['Body Armour Mods Template', 'armour.chest'],
      ['Ring (Rare)', 'accessory.ring'],
      ['Rare Jewel', 'jewel'],
    ]) {
      const q = poe2(title)
      expect(category(q), title).toBe(option)
      expect(rarity(q), title).toBe('rare')
      expect(q).toMatchObject({ stats: [{ type: 'and', filters: [] }] })
    }
  })

  it('does not ask for rares of items that are never rare gear', () => {
    expect(category(poe2('Exp magic tablets'))).toBe('map.tablet')
    expect(rarity(poe2('Exp magic tablets'))).toBeUndefined()
    expect(rarity(poe2('Flask TEMPLATE'))).toBeUndefined()
    expect(category(poe2('t16 exp maps'))).toBe('map.waystone')
  })

  it('prefers the longer item kind and keeps each game to its own', () => {
    expect(category(poe1('Abyss jewel life'))).toBe('jewel.abyss')
    expect(category(poe2('Crossbow'))).toBe('weapon.crossbow')
    expect(poe1('Crossbow')).toBeNull()
  })

  it('gives up when the title names nothing, or more than one thing', () => {
    for (const title of ['', 'Untitled search', 'Helmet, Boots Mods Template', 'Headhunter or Mageblood'])
      expect(poe2(title), title).toBeNull()
  })

  it('matches whole words only', () => {
    expect(poe2('Spring cleaning')).toBeNull()
    expect(poe2('Rainbow')).toBeNull()
  })
})
