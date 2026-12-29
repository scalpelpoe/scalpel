// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { listing, location1, makeCtx } from '../content/test-helpers'
import type { Listing, ListingMod } from '../listings/types'
import { bundledSelectors } from '../site/selectors'
import { legacyEffect, MAGEBLOOD_LEGACIES, magebloodLegacies } from './mageblood-legacies'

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

function notes(row: Element): Array<{ text: string | null; title: string | null }> {
  return [...row.querySelectorAll('[data-st-mageblood-legacy]')].map((host) => {
    const el = host.shadowRoot?.querySelector('.st-mod-note')
    return { text: el?.textContent ?? null, title: el?.getAttribute('title') ?? null }
  })
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('legacyEffect', () => {
  it('resolves all 14 PoE 2 Mageblood legacies case-insensitively', () => {
    expect(Object.keys(MAGEBLOOD_LEGACIES)).toHaveLength(14)
    for (const [name, expected] of Object.entries(MAGEBLOOD_LEGACIES)) {
      expect(legacyEffect(`Legacy of ${name}`)).toEqual(expected)
      expect(legacyEffect(`  LEGACY   OF   ${name.toUpperCase()}  `)).toEqual(expected)
    }
  })

  it('rejects unknown names and prototype keys', () => {
    expect(legacyEffect('Legacy of Foo')).toBeNull()
    expect(legacyEffect('Legacy of Constructor')).toBeNull()
    expect(legacyEffect('Legacy of toString')).toBeNull()
    expect(legacyEffect('20% increased Armour')).toBeNull()
  })
})

describe('magebloodLegacies enhancer', () => {
  it('annotates Legacy of <Flask> lines on PoE 2 listings with nested keyword spans', () => {
    const { row, listing: item } = magebloodRow([
      '20% of Flask Recovery applied Instantly',
      'Legacy of Basalt',
      'Legacy of Sapphire',
      'Legacy of Topaz',
      'Legacy of Granite',
    ])
    magebloodLegacies.apply(row, item, poe2Ctx())
    for (const host of row.querySelectorAll<HTMLElement>('[data-st-mageblood-legacy]')) {
      expect(host.style.display).toBe('block')
      expect(host.style.textAlign).toBe('inherit')
    }
    expect(notes(row)).toEqual([
      { text: '150% inc. Armour', title: '150% increased Armour' },
      { text: '+60% Cold Res, +5% Max', title: '+60% to Cold Resistance, +5% to Maximum Cold Resistance' },
      {
        text: '+60% Lightning Res, +5% Max',
        title: '+60% to Lightning Resistance, +5% to Maximum Lightning Resistance',
      },
      { text: '+2000 Armour', title: '+2000 to Armour' },
    ])
  })

  it('annotates duplicate legacy lines', () => {
    const { row, listing: item } = magebloodRow(['Legacy of Quicksilver', 'Legacy of Quicksilver'])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row)).toEqual([
      { text: '30% inc. Move Speed', title: '30% increased Movement Speed' },
      { text: '30% inc. Move Speed', title: '30% increased Movement Speed' },
    ])
  })

  it('does nothing on PoE 1 listings or non-Mageblood PoE 2 listings', () => {
    const poe1 = magebloodRow(['Legacy of Basalt'])
    magebloodLegacies.apply(poe1.row, poe1.listing, poe1Ctx())
    expect(notes(poe1.row)).toEqual([])

    const other = magebloodRow(['20% increased Armour', '+40 to maximum Life'])
    magebloodLegacies.apply(other.row, other.listing, poe2Ctx())
    expect(notes(other.row)).toEqual([])
  })

  it('ignores unknown legacy names on the row', () => {
    const { row, listing: item } = magebloodRow(['Legacy of Basalt', 'Legacy of Foo', 'Legacy of Constructor'])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row)).toEqual([{ text: '150% inc. Armour', title: '150% increased Armour' }])
  })

  it('is idempotent and cleanup restores the exact original DOM', () => {
    const { row, listing: item } = magebloodRow(['Legacy of Silver', 'Legacy of Sulphur'])
    const before = row.innerHTML
    magebloodLegacies.apply(row, item, poe2Ctx())
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row)).toHaveLength(2)
    magebloodLegacies.cleanup?.(row)
    expect(row.innerHTML).toBe(before)
  })
})
