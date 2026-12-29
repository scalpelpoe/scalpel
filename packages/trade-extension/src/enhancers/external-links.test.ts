// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fixtureRows, location1, makeCtx } from '../content/test-helpers'
import type { Listing } from '../listings/types'
import { externalLinks } from './external-links'

const itemListing = (over: Partial<Listing['item']> = {}): Listing => ({
  id: 'id-1',
  seller: { account: 'Seller1', character: null },
  price: null,
  icon: null,
  indexed: null,
  instant: false,
  item: {
    name: 'Doom Band',
    typeLine: 'Diamond Ring',
    baseType: 'Diamond Ring',
    rarity: 'Rare',
    ilvl: 83,
    socketCount: 0,
    category: 'Rings',
    mods: [],
    ...over,
  },
})

const getLinks = (row: Element) => {
  const host = row.querySelector('.left > [data-st-external-links]')
  return host?.shadowRoot ? [...host.shadowRoot.querySelectorAll('a.st-ext-link')] : []
}

describe('externalLinks enhancer', () => {
  it('places Wiki and PoEDB links inside .left on PoE1 fixture', () => {
    const { rows } = fixtureRows('poe1', 1)
    const row = rows[0]
    externalLinks.apply(row, itemListing(), makeCtx()())

    const links = getLinks(row) as HTMLAnchorElement[]
    expect(links).toHaveLength(2)
    expect(links.map((a) => [a.getAttribute('aria-label'), a.title, a.href, a.target, a.rel])).toEqual([
      ['Open on PoE Wiki', 'Open on PoE Wiki', 'https://www.poewiki.net/wiki/Diamond%20Ring', '_blank', 'noopener noreferrer'],
      ['Open on PoEDB', 'Open on PoEDB', 'https://poedb.tw/us/Diamond_Ring', '_blank', 'noopener noreferrer'],
    ])
    for (const a of links) expect(a.querySelector('svg')).not.toBeNull()
  })

  it('places poe2wiki and poe2db links inside .left on PoE2 fixture', () => {
    const { rows } = fixtureRows('poe2', 1)
    const row = rows[0]
    externalLinks.apply(
      row,
      itemListing({
        name: '',
        typeLine: 'Wicked Sturdy Crossbow of Menace',
        baseType: 'Sturdy Crossbow',
        rarity: 'Magic',
        category: 'Weapons/TwoHandWeapons/Crossbows',
      }),
      makeCtx({ location: { ...location1, game: 'poe2' } })(),
    )

    const links = getLinks(row) as HTMLAnchorElement[]
    expect(links).toHaveLength(2)
    expect(links.map((a) => a.href)).toEqual([
      'https://www.poe2wiki.net/wiki/Sturdy%20Crossbow',
      'https://poe2db.tw/us/Sturdy_Crossbow',
    ])
  })

  it('is idempotent on re-apply and cleans up cleanly', () => {
    const { rows } = fixtureRows('poe1', 1)
    const row = rows[0]
    const ctx = makeCtx()()

    externalLinks.apply(row, itemListing(), ctx)
    externalLinks.apply(row, itemListing(), ctx)
    expect(row.querySelectorAll('[data-st-external-links]')).toHaveLength(1)

    externalLinks.cleanup?.(row)
    expect(row.querySelectorAll('[data-st-external-links]')).toHaveLength(0)
  })

  it('does nothing when the item has no name or baseType', () => {
    const { rows } = fixtureRows('poe1', 1)
    const row = rows[0]
    externalLinks.apply(row, itemListing({ name: '', typeLine: '', baseType: '' }), makeCtx()())
    expect(row.querySelectorAll('[data-st-external-links]')).toHaveLength(0)
  })

  it('stops click propagation on links', () => {
    const { rows } = fixtureRows('poe1', 1)
    const row = rows[0]
    const onRowClick = vi.fn()
    row.addEventListener('click', onRowClick)

    externalLinks.apply(row, itemListing(), makeCtx()())
    const links = getLinks(row) as HTMLAnchorElement[]
    links[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(onRowClick).not.toHaveBeenCalled()
  })
})
