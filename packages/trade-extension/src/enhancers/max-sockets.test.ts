// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fixtureRows, listing, location1, makeCtx } from '../content/test-helpers'
import { normalizeListing, type RawListing } from '../listings/normalize'
import type { Listing } from '../listings/types'
import { bundledSelectors } from '../site/selectors'
import { maxRuneSocketsFor, maxSockets, maxSocketsFor } from './max-sockets'

const L = (over: Partial<Listing['item']>): Listing => ({ ...listing('x'), item: { ...listing('x').item, ...over } })
const body = (ilvl: number, sockets: number) => L({ category: 'Armours/BodyArmours', ilvl, socketCount: sockets })
const poe2Ctx = makeCtx({ location: { ...location1, game: 'poe2' }, selectors: bundledSelectors.games.poe2 })
const deco = (r: Element) => r.querySelectorAll('[data-st-max-sockets]')
const text = (r: Element) => deco(r)[0]?.shadowRoot?.querySelector('.st-chip')?.textContent

afterEach(() => {
  document.body.innerHTML = ''
})

describe('maxSockets', () => {
  it('warns on a 3-socket ilvl 40 PoE1 body armour', () => {
    const { rows } = fixtureRows('poe1', 2)
    maxSockets.apply(rows[0], body(40, 3), makeCtx()())
    expect(deco(rows[0])).toHaveLength(1)
    expect(text(rows[0])).toBe('3/5 sockets')
  })

  it('PoE2: shows rune sockets from the captured listings, by class and not item level', () => {
    const { result } = JSON.parse(readFileSync(join(__dirname, '../../test/fixtures/poe2/fetch-response.json'), 'utf8'))
    const listings = (result as RawListing[]).map(normalizeListing)
    const { rows } = fixtureRows('poe2', listings.length)
    const shown = listings.map((l, i) => {
      maxSockets.apply(rows[i], l, poe2Ctx())
      return [l.item.baseType, text(rows[i])]
    })
    expect(shown).toEqual([
      ['Sturdy Crossbow', '0/2 sockets'],
      ['Attuned Wand', '0/1 sockets'],
      ['Galvanic Wand', '1/1 sockets'],
      ['Siphoning Wand', '0/1 sockets'],
    ])
  })

  it('PoE2: full, over-max and corrupted items show their count in the plain color', () => {
    const { rows } = fixtureRows('poe2', 5)
    const chest = (over: Partial<Listing['item']>) => L({ category: 'Armours/BodyArmours', ...over })
    const badge = (r: Element) => deco(r)[0]?.shadowRoot?.querySelector<HTMLElement>('.st-chip')
    const show = (i: number, l: Listing) => {
      maxSockets.apply(rows[i], l, poe2Ctx())
      const b = badge(rows[i])
      return b && [b.textContent, b.hasAttribute('data-room'), b.title.includes('corrupted')]
    }
    expect(show(0, chest({ socketCount: 1 }))).toEqual(['1/2 sockets', true, false])
    expect(show(1, chest({ socketCount: 2 }))).toEqual(['2/2 sockets', false, false])
    expect(show(2, chest({ socketCount: 3, corrupted: true }))).toEqual(['3/2 sockets', false, false])
    expect(show(3, chest({ socketCount: 1, corrupted: true }))).toEqual(['1/2 sockets', false, true])
    expect(show(4, L({ category: 'Rings/Basetypes' }))).toBeUndefined()
  })

  it('PoE2: caps by art folder, with fixed counts by name', () => {
    const max = (category: string | null, name = '', baseType = '') => maxRuneSocketsFor({ category, name, baseType })
    expect(max('Weapons/TwoHandWeapons/WarStaves')).toBe(2)
    expect(max('Offhand/Talismans')).toBe(2)
    expect(max('Weapons/OneHandWeapons/OneHandSpears')).toBe(1)
    expect(max('Offhand/Shields')).toBe(1)
    expect(max('Offhand/Foci/Basetypes')).toBe(1)
    expect(max('Weapons/TwoHandWeapons/FishingRods')).toBe(0)
    expect(max('Quivers/Basetypes')).toBe(0)
    expect(max(null)).toBe(0)
    expect(max('Armours/BodyArmours', 'Morior Invictus')).toBe(4)
    expect(max('Amulets/Basetypes', '', 'Corona Amulet')).toBe(1)
  })

  it('is silent at the max, without a category, for jewellery, and for uniques', () => {
    const { rows } = fixtureRows('poe1', 4)
    const ctx = makeCtx()()
    maxSockets.apply(rows[0], body(40, 5), ctx)
    maxSockets.apply(rows[1], L({ category: null, ilvl: 40, socketCount: 3 }), ctx)
    maxSockets.apply(rows[2], L({ category: 'Rings', ilvl: 80, socketCount: 1 }), ctx)
    rows[3].querySelector('.item-popup')?.classList.add('item-popup--unique')
    maxSockets.apply(rows[3], body(80, 4), ctx)
    expect(document.querySelectorAll('[data-st-max-sockets]')).toHaveLength(0)
  })

  it('applies the BT thresholds capped by the base class', () => {
    // [maxSockets, ilvl] boundaries: <=1 -> 2, <=24 -> 3, <=34 -> 4, <=49 -> 5, else 6
    expect([1, 2, 24, 25, 34, 35, 49, 50].map((i) => maxSocketsFor('Armours/BodyArmours', i))).toEqual([
      2, 3, 3, 4, 4, 5, 5, 6,
    ])
    expect(maxSocketsFor('Armours/Helmets', 80)).toBe(4)
    expect(maxSocketsFor('Armours/Boots', 30)).toBe(4)
    expect(maxSocketsFor('Armours/Gloves', 10)).toBe(3)
    expect(maxSocketsFor('Armours/Shields', 80)).toBe(3)
    expect(maxSocketsFor('Weapons/OneHandWeapons/Daggers', 80)).toBe(3)
    expect(maxSocketsFor('Weapons/TwoHandWeapons/Bows', 80)).toBe(6)
    expect(maxSocketsFor('Armours/Quivers', 80)).toBeNull()
    expect(maxSocketsFor('Rings', 80)).toBeNull()
  })

  it('is idempotent and cleanup removes the badge', () => {
    const { rows } = fixtureRows('poe1', 1)
    const ctx = makeCtx()()
    maxSockets.apply(rows[0], body(40, 3), ctx)
    maxSockets.apply(rows[0], body(40, 3), ctx)
    expect(deco(rows[0])).toHaveLength(1)
    maxSockets.cleanup?.(rows[0])
    expect(deco(rows[0])).toHaveLength(0)
  })
})
