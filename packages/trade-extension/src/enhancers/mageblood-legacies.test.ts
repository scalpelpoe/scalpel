// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { listing, location1, makeCtx } from '../content/test-helpers'
import type { Listing, ListingMod } from '../listings/types'
import { bundledSelectors } from '../site/selectors'
import {
  countDuplicates,
  MAGEBLOOD_LEGACIES,
  magebloodLegacies,
  parsePerDuplicateEffect,
  scaleValue,
} from './mageblood-legacies'

const poe2Ctx = makeCtx({ location: { ...location1, game: 'poe2' }, selectors: bundledSelectors.games.poe2 })
const poe1Ctx = makeCtx({ location: { ...location1, game: 'poe1' }, selectors: bundledSelectors.games.poe1 })

function mod(text: string): ListingMod {
  return { text, kind: 'explicit', statIds: [], affixName: null, tier: null }
}

function magebloodRow(lines: string[]): { row: HTMLElement; listing: Listing } {
  const row = document.createElement('div')
  row.className = 'row'
  for (const text of lines) {
    const line = document.createElement('div')
    line.className = 'item-mod item-mod--explicit'
    const field = document.createElement('span')
    field.setAttribute('data-field', 'stat.explicit.stat_1')
    field.className = 's lc'
    const inner = document.createElement('span')
    const parts = /^Legacy of (.+)$/.exec(text)
    if (parts) {
      inner.append('Legacy of ')
      const kw = document.createElement('span')
      kw.className = 'keyword'
      kw.textContent = parts[1]
      inner.append(kw)
    } else {
      inner.textContent = text
    }
    field.append(inner)
    line.append(field)
    row.append(line)
  }
  document.body.append(row)
  return {
    row,
    listing: {
      ...listing('mb1'),
      item: { ...listing('mb1').item, name: 'Mageblood', baseType: 'Utility Belt', mods: lines.map(mod) },
    },
  }
}

const effectMod = (percent: number) =>
  `All Mage's Legacies have ${percent}% increased effect per duplicate Mage's Legacy you have`

/** Every mod line, with our text beside it. */
function shown(row: Element): string[] {
  return [...row.querySelectorAll('.item-mod')].map((line) => {
    const note = line.querySelector('[data-st-mageblood-legacy]')?.shadowRoot?.querySelector('.st-mod-note')
    return [line.textContent, note?.textContent].filter(Boolean).join(' ')
  })
}

function notes(row: Element): Array<{ text: string | null; title: string | null }> {
  return [...row.querySelectorAll('[data-st-mageblood-legacy]')].map((host) => {
    const el = host.shadowRoot?.querySelector('.st-mod-note')
    return { text: el?.textContent ?? null, title: el?.getAttribute('title') ?? null }
  })
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('scaleValue and parsePerDuplicateEffect', () => {
  it('scales integer values without floating-point drift and floors fractions', () => {
    expect(scaleValue(45, 40)).toBe(63)
    expect(scaleValue(60, 41)).toBe(84)
    expect(scaleValue(5, 41)).toBe(7)
    expect(scaleValue(30, 50)).toBe(45)
    expect(scaleValue(30, 100)).toBe(60)
    expect(scaleValue(30, 150)).toBe(75)
  })

  it('parses straight and curly apostrophes', () => {
    expect(
      parsePerDuplicateEffect(["All Mage's Legacies have 41% increased effect per duplicate Mage's Legacy you have"]),
    ).toBe(41)
    expect(
      parsePerDuplicateEffect(['All Mage’s Legacies have 50% increased effect per duplicate Mage’s Legacy you have']),
    ).toBe(50)
    expect(parsePerDuplicateEffect(['20% increased Armour'])).toBe(0)
  })
})

describe('countDuplicates', () => {
  it("counts like Scalpel's price check: 4 minus the different legacies", () => {
    const of = (...names: string[]) => countDuplicates([...names.map((n) => `Legacy of ${n}`), effectMod(40)])
    expect(of('Gold', 'Jade', 'Ruby', 'Topaz')).toBe(0)
    expect(of('Gold', 'Gold', 'Ruby', 'Topaz')).toBe(1)
    expect(of('Gold', 'Gold', 'Ruby', 'Ruby')).toBe(2)
    expect(of('Gold', 'Gold', 'Gold', 'Ruby')).toBe(2)
    expect(of('Gold', 'Gold', 'Gold', 'Gold')).toBe(3)
    // Repeats named once.
    expect(of('Gold', 'Ruby', 'Topaz')).toBe(1)
    // A legacy we don't know is still one of the 4.
    expect(of('Gold', 'Jade', 'Ruby', 'Foo')).toBe(0)
    expect(countDuplicates(['20% increased Armour'])).toBe(0)
  })
})

describe('magebloodLegacies enhancer', () => {
  it('puts the plain effect beside each legacy when there are no duplicates', () => {
    const { row, listing: item } = magebloodRow([
      'Legacy of Basalt',
      'Legacy of Sapphire',
      'Legacy of Sulphur',
      'Legacy of Granite',
      effectMod(41),
    ])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(shown(row)).toEqual([
      'Legacy of Basalt 150% inc. Armour',
      'Legacy of Sapphire +60% Cold Res, +5% Max',
      'Legacy of Sulphur 60% inc. Damage, Consecrated Ground',
      'Legacy of Granite +2000 Armour',
      effectMod(41),
    ])
    expect(notes(row)[1].title).toBe('+60% to Cold Resistance, +5% to Maximum Cold Resistance')
  })

  it('scales every effect and leaves the repeat of a legacy bare', () => {
    const { row, listing: item } = magebloodRow([
      'Legacy of Granite',
      'Legacy of Topaz',
      'Legacy of Granite',
      'Legacy of Amethyst',
      effectMod(40),
    ])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(shown(row)).toEqual([
      'Legacy of Granite +2000 (2800) Armour',
      'Legacy of Topaz +60% (84%) Lightning Res, +5% (7%) Max',
      'Legacy of Granite',
      'Legacy of Amethyst +45% (63%) Chaos Res',
      effectMod(40),
    ])
    expect(notes(row)[0].title).toBe('+2000 (2800) to Armour (+40% from 1 duplicate)')
  })

  it.each([
    [
      ['Quicksilver', 'Quicksilver', 'Gold', 'Gold'],
      ['30% (60%) inc. Move Speed', '45% (90%) inc. Item Rarity'],
      '+100% from 2',
    ],
    [
      ['Quicksilver', 'Quicksilver', 'Quicksilver', 'Gold'],
      ['30% (60%) inc. Move Speed', '45% (90%) inc. Item Rarity'],
      '+100% from 2',
    ],
    [['Quicksilver', 'Quicksilver', 'Quicksilver', 'Quicksilver'], ['30% (75%) inc. Move Speed'], '+150% from 3'],
  ])('adds up the duplicates of %j', (names, effects, total) => {
    const { row, listing: item } = magebloodRow([...names.map((n) => `Legacy of ${n}`), effectMod(50)])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row).map((n) => n.text)).toEqual(effects)
    expect(notes(row)[0].title).toBe(
      `30% (${30 + (30 * Number.parseInt(total, 10)) / 100}%) increased Movement Speed (${total} duplicates)`,
    )
  })

  it('has an effect for all 14 legacies, whatever the case', () => {
    const names = Object.keys(MAGEBLOOD_LEGACIES)
    expect(names).toHaveLength(14)
    for (const name of names) {
      const { row, listing: item } = magebloodRow([`  LEGACY   OF   ${name.toUpperCase()}  `])
      magebloodLegacies.apply(row, item, poe2Ctx())
      expect(notes(row)[0].text).toBeTruthy()
      expect(notes(row)[0].text).not.toMatch(/[{}]|undefined|NaN/)
    }
  })

  it('leaves PoE1 listings and other PoE2 items alone', () => {
    const poe1 = magebloodRow(['Legacy of Basalt'])
    magebloodLegacies.apply(poe1.row, poe1.listing, poe1Ctx())
    expect(notes(poe1.row)).toEqual([])

    const other = magebloodRow(['Legacy of Basalt', 'Legacy of Basalt'])
    const belt = { ...other.listing, item: { ...other.listing.item, name: 'Ingenuity' } }
    magebloodLegacies.apply(other.row, belt, poe2Ctx())
    expect(notes(other.row)).toEqual([])
    expect(shown(other.row)).toHaveLength(2)
  })

  it("leaves a legacy it doesn't know on its line, without an effect", () => {
    const { row, listing: item } = magebloodRow([
      'Legacy of Basalt',
      'Legacy of Foo',
      'Legacy of Constructor',
      'Legacy of Gold',
      effectMod(40),
    ])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(shown(row).slice(0, 4)).toEqual([
      'Legacy of Basalt 150% inc. Armour',
      'Legacy of Foo',
      'Legacy of Constructor',
      'Legacy of Gold 45% inc. Item Rarity',
    ])
  })

  it('is idempotent and cleanup restores the exact original DOM', () => {
    const { row, listing: item } = magebloodRow(['Legacy of Silver', 'Legacy of Sulphur', 'Legacy of Silver'])
    const before = row.innerHTML
    magebloodLegacies.apply(row, item, poe2Ctx())
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row)).toHaveLength(2)
    magebloodLegacies.cleanup?.(row)
    expect(row.innerHTML).toBe(before)
  })
})
