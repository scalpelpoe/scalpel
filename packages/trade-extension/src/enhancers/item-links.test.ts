// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { fixtureRows, listing, location1, makeCtx } from '../content/test-helpers'
import type { Listing } from '../listings/types'
import { createPinsStore } from '../pins/store'
import { createMemoryStorage } from '../storage/memory-kv'
import { createPinnable } from './pinnable'
import { createItemLinks, itemLinks, pageName } from './item-links'

const item = (over: Partial<Listing['item']>): Listing['item'] => ({ ...listing('a').item, name: '', ...over })
const anchors = (row: Element) => [
  ...(row.querySelector('[data-st-links]')?.shadowRoot?.querySelectorAll<HTMLAnchorElement>('a') ?? []),
]

afterEach(() => {
  document.body.innerHTML = ''
})

describe('pageName', () => {
  it.each<[string, Partial<Listing['item']>, string]>([
    [
      'a unique',
      { name: 'Headhunter', typeLine: 'Leather Belt', baseType: 'Leather Belt', rarity: 'Unique' },
      'Headhunter',
    ],
    [
      'an unidentified unique',
      { typeLine: 'Leather Belt', baseType: 'Leather Belt', rarity: 'Unique' },
      'Leather Belt',
    ],
    [
      'a rare',
      { name: 'Doom Band', typeLine: 'Diamond Ring', baseType: 'Diamond Ring', rarity: 'Rare' },
      'Diamond Ring',
    ],
    [
      'a magic item',
      { typeLine: 'Sanguine Ruby Ring of the Fox', baseType: 'Ruby Ring', rarity: 'Magic' },
      'Ruby Ring',
    ],
    [
      'a magic item with only a suffix',
      { typeLine: 'Ruby Ring of the Fox', baseType: 'Ruby Ring', rarity: 'Magic' },
      'Ruby Ring',
    ],
    [
      'a transfigured gem',
      { typeLine: 'Blade Vortex of the Scythe', baseType: 'Blade Vortex' },
      'Blade Vortex of the Scythe',
    ],
    ['currency', { typeLine: 'Divine Orb' }, 'Divine Orb'],
  ])('%s', (_, over, name) => {
    expect(pageName(item(over))).toBe(name)
  })
})

describe('item links', () => {
  it('share one line with Pin, which stays first, and take the line away with them', () => {
    const mem = createMemoryStorage()
    const pin = createPinnable(createPinsStore({ kv: mem.kv, hub: mem.hub }))
    const links = createItemLinks()
    const [row] = fixtureRows('poe1', 1).rows
    const ctx = makeCtx()()
    const l = { ...listing('a'), item: item({ typeLine: 'Ruby Ring' }) }
    const line = () => row.querySelectorAll('.btns > [data-st-actions]')
    const order = () => [...line()[0].children].map((e) => (e.matches('[data-st-pin]') ? 'pin' : 'links'))
    links.apply(row, l, ctx)
    pin.apply(row, l, ctx)
    expect(line()).toHaveLength(1)
    expect(order()).toEqual(['pin', 'links'])
    links.apply(row, l, ctx)
    expect(order()).toEqual(['pin', 'links'])
    pin.cleanup?.(row)
    expect(order()).toEqual(['links'])
    links.cleanup?.(row)
    expect(line()).toHaveLength(0)
  })

  it('go to the pages of the right game', () => {
    const ring = item({ typeLine: 'Diamond Ring', baseType: 'Diamond Ring', rarity: 'Rare' })
    expect(itemLinks(ring, 'poe1')?.wiki).toContain('poewiki.net')
    expect(itemLinks(ring, 'poe1')?.poedb).toContain('poedb.tw')
    expect(itemLinks(ring, 'poe2')?.wiki).toContain('poe2wiki.net')
    expect(itemLinks(ring, 'poe2')?.poedb).toContain('poe2db.tw')
    expect(itemLinks(item({ typeLine: '' }), 'poe1')).toBeNull()
  })

  it.each(['poe1', 'poe2'] as const)('sit beside the buttons of a %s listing, and follow a reused row', (game) => {
    const e = createItemLinks()
    const { rows } = fixtureRows(game, 1)
    const ctx = makeCtx({ location: { ...location1, game } })()
    const l = listing('a')
    e.apply(rows[0], { ...l, item: item({ typeLine: 'Ruby Ring' }) }, ctx)
    e.apply(rows[0], { ...l, item: item({ typeLine: 'Gold Ring' }) }, ctx)
    const links = anchors(rows[0])
    expect(links).toHaveLength(2)
    for (const a of links) {
      expect(a.href).toMatch(/Gold(%20|_)Ring/)
      expect(a.target).toBe('_blank')
      expect(a.rel).toContain('noopener')
    }
    e.cleanup?.(rows[0])
    expect(rows[0].querySelector('[data-st-links]')).toBeNull()
  })
})
