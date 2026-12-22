import poe1Icons from '@scalpel/item-data/poe1.json'
import poe2Icons from '@scalpel/item-data/poe2.json'
import { describe, expect, it, vi } from 'vitest'
import { encodeQuerySlug } from '../site/slug'
import { CATEGORY_ART, createIconLoader, type ItemIcons, pickIcon, resolveSearchIcons } from './search-icons'

const poe1: ItemIcons = poe1Icons
const poe2: ItemIcons = poe2Icons
const category = (option: string) => ({ filters: { type_filters: { filters: { category: { option } } } } })

describe('pickIcon', () => {
  it('every category stand-in has art', () => {
    for (const [game, icons] of [
      ['poe1', poe1],
      ['poe2', poe2],
    ] as const)
      for (const base of Object.values(CATEGORY_ART[game])) expect(icons[base], `${game} ${base}`).toBeTruthy()
  })

  it('uses what the query searches for: the unique, then the base, then the category', () => {
    expect(pickIcon('poe2', poe2, 'x', { name: 'Headhunter', type: 'Heavy Belt' })).toBe(poe2.Headhunter)
    expect(pickIcon('poe2', poe2, 'x', { name: 'No Such Unique', type: 'Utility Belt' })).toBe(poe2['Utility Belt'])
    expect(pickIcon('poe2', poe2, 'x', { type: { option: 'Emerald', discriminator: 'd' } })).toBe(poe2.Emerald)
    expect(pickIcon('poe2', poe2, 'x', category('weapon.bow'))).toBe(poe2['Gemini Bow'])
  })

  it('the query wins over the title', () => {
    expect(pickIcon('poe2', poe2, 'Headhunter', category('accessory.ring'))).toBe(poe2['Amethyst Ring'])
  })

  it('falls back to the title', () => {
    expect(pickIcon('poe2', poe2, "Hyrri's Ire Armoured Vest", null)).toBe(poe2["Hyrri's Ire"])
    expect(pickIcon('poe2', poe2, 'ABYSS tablet 2 rares', null)).toBe(poe2['Abyss Tablet'])
    expect(pickIcon('poe1', poe1, 'Opal Ring, 80+ life', null)).toBe(poe1['Opal Ring'])
    expect(pickIcon('poe1', poe1, 't16 maps, 100+ quant', null)).toBe(poe1['Map (Tier 16)'])
    expect(pickIcon('poe1', poe1, 'x', { type: { option: 'Map', discriminator: 'map' } })).toBe(poe1['Map (Tier 16)'])
    expect(pickIcon('poe2', poe2, 'Ring Mods Template', {})).toBe(poe2['Amethyst Ring'])
  })

  it('returns null when nothing fits, and never reads the prototype', () => {
    for (const title of ['', 'stuff', 'Helmet, Boots Mods Template', 'constructor'])
      expect(pickIcon('poe2', poe2, title, null), title).toBeNull()
    expect(pickIcon('poe2', poe2, 'x', { name: 'constructor', type: 'toString', ...category('valueOf') })).toBeNull()
    for (const query of [7, 'x', [], { filters: null }]) expect(pickIcon('poe2', poe2, 'x', query)).toBeNull()
  })
})

describe('resolveSearchIcons', () => {
  it('reads the query out of a query slug', async () => {
    const slug = await encodeQuerySlug({ name: 'Headhunter', type: 'Heavy Belt' })
    const deps = { loadIcons: async () => poe2 }
    const s = { game: 'poe2' as const, title: 'big upgrade', query: null }
    expect(
      await resolveSearchIcons(
        [
          { ...s, slug },
          { ...s, slug: 'Old1' },
        ],
        deps,
      ),
    ).toEqual([poe2.Headhunter, null])
  })
})

describe('createIconLoader', () => {
  it('reads each game once, and again after a failure', async () => {
    const read = vi.fn(async (): Promise<unknown> => ({}))
    read.mockRejectedValueOnce(new Error('no file'))
    const load = createIconLoader(read)
    await expect(load('poe1')).rejects.toThrow('no file')
    await load('poe1')
    await load('poe1')
    expect(read).toHaveBeenCalledTimes(2)
  })
})
