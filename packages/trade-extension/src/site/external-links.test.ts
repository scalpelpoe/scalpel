import { describe, expect, it } from 'vitest'
import type { Listing } from '../listings/types'
import { listingExternalLinks } from './external-links'

const item = (over: Partial<Listing['item']> = {}): Listing['item'] => ({
  name: '',
  typeLine: '',
  baseType: '',
  ilvl: 80,
  socketCount: 0,
  category: null,
  mods: [],
  ...over,
})

describe('listingExternalLinks', () => {
  it('returns empty for an item with no name or baseType', () => {
    expect(listingExternalLinks(item(), 'poe1')).toEqual([])
  })

  it('uses baseType for PoE1 Rare', () => {
    const links = listingExternalLinks(
      item({ name: 'Doom Band', typeLine: 'Diamond Ring', baseType: 'Diamond Ring', rarity: 'Rare', category: 'Rings' }),
      'poe1',
    )
    expect(links.map((l) => l.target)).toEqual(['wiki', 'poedb'])
    expect(links[0].url).toBe('https://www.poewiki.net/wiki/Diamond%20Ring')
    expect(links[1].url).toBe('https://poedb.tw/us/Diamond_Ring')
  })

  it('uses baseType for PoE2 Magic and links to poe2 wiki/db', () => {
    const links = listingExternalLinks(
      item({
        name: '',
        typeLine: 'Wicked Sturdy Crossbow of Menace',
        baseType: 'Sturdy Crossbow',
        rarity: 'Magic',
        category: 'Weapons/TwoHandWeapons/Crossbows',
      }),
      'poe2',
    )
    expect(links.map((l) => l.target)).toEqual(['wiki', 'poedb'])
    expect(links[0].url).toBe('https://www.poe2wiki.net/wiki/Sturdy%20Crossbow')
    expect(links[1].url).toBe('https://poe2db.tw/us/Sturdy_Crossbow')
  })

  it('strips apostrophes on poedb and Foulborn prefix on Uniques', () => {
    const dialla = listingExternalLinks(
      item({
        name: "Dialla's Malefaction",
        typeLine: "Sage's Robe",
        baseType: "Sage's Robe",
        rarity: 'Unique',
        category: 'Armours/BodyArmours',
      }),
      'poe1',
    )
    expect(dialla[0].url).toBe("https://www.poewiki.net/wiki/Dialla's%20Malefaction")
    expect(dialla[1].url).toBe('https://poedb.tw/us/Diallas_Malefaction')

    const foulborn = listingExternalLinks(
      item({
        name: 'Foulborn Headhunter',
        typeLine: 'Leather Belt',
        baseType: 'Leather Belt',
        rarity: 'Unique',
        category: 'Belts',
      }),
      'poe1',
    )
    expect(foulborn[0].url).toBe('https://www.poewiki.net/wiki/Headhunter')
    expect(foulborn[1].url).toBe('https://poedb.tw/us/Headhunter')
  })

  it('falls back to baseType when name is empty (Gems, Currency, Divination Cards)', () => {
    const gem = listingExternalLinks(
      item({ name: '', typeLine: 'Vaal Haste', baseType: 'Vaal Haste', rarity: 'Gem', category: 'Gems' }),
      'poe1',
    )
    expect(gem[0].url).toBe('https://www.poewiki.net/wiki/Vaal%20Haste')
    expect(gem[1].url).toBe('https://poedb.tw/us/Vaal_Haste')

    const currency = listingExternalLinks(
      item({ name: '', typeLine: 'Divine Orb', baseType: 'Divine Orb', rarity: 'Currency', category: 'Currency' }),
      'poe1',
    )
    expect(currency[0].url).toBe('https://www.poewiki.net/wiki/Divine%20Orb')
    expect(currency[1].url).toBe('https://poedb.tw/us/Divine_Orb')

    const card = listingExternalLinks(
      item({
        name: '',
        typeLine: 'The Doctor',
        baseType: 'The Doctor',
        rarity: 'Divination Card',
        category: 'Divination',
      }),
      'poe1',
    )
    expect(card[0].url).toBe('https://www.poewiki.net/wiki/The%20Doctor')
    expect(card[1].url).toBe('https://poedb.tw/us/The_Doctor')
  })

  it('links PoE2 Uniques to poe2wiki and poe2db', () => {
    const weapon = listingExternalLinks(
      item({
        name: 'Tangletongue',
        typeLine: 'Forked Spear',
        baseType: 'Forked Spear',
        rarity: 'Unique',
        category: 'Weapons/TwoHandWeapons/Spears',
      }),
      'poe2',
    )
    expect(weapon.map((l) => l.target)).toEqual(['wiki', 'poedb'])
    expect(weapon[0].url).toBe('https://www.poe2wiki.net/wiki/Tangletongue')
    expect(weapon[1].url).toBe('https://poe2db.tw/us/Tangletongue')
  })
})
