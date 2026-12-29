// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { listing, location1, makeCtx } from '../content/test-helpers'
import type { Listing, ListingMod } from '../listings/types'
import { bundledSelectors } from '../site/selectors'
import {
  legacyEffect,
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

describe('legacyEffect', () => {
  it('resolves all 14 PoE 2 Mageblood legacies case-insensitively', () => {
    expect(Object.keys(MAGEBLOOD_LEGACIES)).toHaveLength(14)
    for (const name of Object.keys(MAGEBLOOD_LEGACIES)) {
      const base = legacyEffect(`Legacy of ${name}`)
      expect(base).not.toBeNull()
      expect(legacyEffect(`  LEGACY   OF   ${name.toUpperCase()}  `)).toEqual(base)
    }
  })

  it('scales numeric values when increasedEffect is provided', () => {
    expect(legacyEffect('Legacy of Quicksilver', 0)).toEqual({
      short: '30% inc. Move Speed',
      full: '30% increased Movement Speed',
    })
    expect(legacyEffect('Legacy of Quicksilver', 50)).toEqual({
      short: '30% (45%) inc. Move Speed',
      full: '30% (45%) increased Movement Speed',
    })
    expect(legacyEffect('Legacy of Quicksilver', 100)).toEqual({
      short: '30% (60%) inc. Move Speed',
      full: '30% (60%) increased Movement Speed',
    })
    expect(legacyEffect('Legacy of Quicksilver', 150)).toEqual({
      short: '30% (75%) inc. Move Speed',
      full: '30% (75%) increased Movement Speed',
    })
    expect(legacyEffect('Legacy of Ruby', 41)).toEqual({
      short: '+60% (+84%) Fire Res, +5% (+7%) Max',
      full: '+60% (+84%) to Fire Resistance, +5% (+7%) to Maximum Fire Resistance',
    })
    expect(legacyEffect('Legacy of Amethyst', 40)).toEqual({
      short: '+45% (+63%) Chaos Res',
      full: '+45% (+63%) to Chaos Resistance',
    })
    expect(legacyEffect('Legacy of Sulphur', 50)).toEqual({
      short: '60% (90%) inc. Damage, Consecrated Ground',
      full: '60% (90%) increased Damage, creates Consecrated Ground within 2.5 metres while stationary',
    })
  })

  it('rejects unknown names and prototype keys', () => {
    expect(legacyEffect('Legacy of Foo')).toBeNull()
    expect(legacyEffect('Legacy of Constructor')).toBeNull()
    expect(legacyEffect('Legacy of toString')).toBeNull()
    expect(legacyEffect('20% increased Armour')).toBeNull()
  })
})

describe('magebloodLegacies enhancer', () => {
  it('annotates distinct Legacy of <Flask> lines unscaled when there are no duplicates', () => {
    const { row, listing: item } = magebloodRow([
      '20% of Flask Recovery applied Instantly',
      'Legacy of Basalt',
      'Legacy of Sapphire',
      'Legacy of Topaz',
      'Legacy of Granite',
      "All Mage's Legacies have 41% increased effect per duplicate Mage's Legacy you have",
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

  it('scales all active legacies and marks the extra copy for 1 duplicate', () => {
    const { row, listing: item } = magebloodRow([
      'Legacy of Quicksilver',
      'Legacy of Quicksilver',
      'Legacy of Silver',
      'Legacy of Jade',
      "All Mage's Legacies have 50% increased effect per duplicate Mage's Legacy you have",
    ])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row)).toEqual([
      { text: '30% (45%) inc. Move Speed', title: '30% (45%) increased Movement Speed (+50% from 1 duplicate)' },
      {
        text: 'duplicate (+50% effect)',
        title: "Duplicate Mage's Legacy (+50% increased effect to all Mage's Legacies)",
      },
      { text: '30% (45%) inc. Skill Speed', title: '30% (45%) increased Skill Speed (+50% from 1 duplicate)' },
      { text: '+2000 (+3000) Evasion', title: '+2000 (+3000) to Evasion Rating (+50% from 1 duplicate)' },
    ])
  })

  it('adds increased effect across 2 mixed duplicates', () => {
    const { row, listing: item } = magebloodRow([
      'Legacy of Quicksilver',
      'Legacy of Quicksilver',
      'Legacy of Gold',
      'Legacy of Gold',
      "All Mage's Legacies have 50% increased effect per duplicate Mage's Legacy you have",
    ])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row)).toEqual([
      { text: '30% (60%) inc. Move Speed', title: '30% (60%) increased Movement Speed (+100% from 2 duplicates)' },
      {
        text: 'duplicate (+50% effect)',
        title: "Duplicate Mage's Legacy (+50% increased effect to all Mage's Legacies)",
      },
      {
        text: '45% (90%) inc. Item Rarity',
        title: '45% (90%) increased Rarity of Items found (+100% from 2 duplicates)',
      },
      {
        text: 'duplicate (+50% effect)',
        title: "Duplicate Mage's Legacy (+50% increased effect to all Mage's Legacies)",
      },
    ])
  })

  it('scales 3 duplicates (4 identical legacies)', () => {
    const { row, listing: item } = magebloodRow([
      'Legacy of Quicksilver',
      'Legacy of Quicksilver',
      'Legacy of Quicksilver',
      'Legacy of Quicksilver',
      'All Mage’s Legacies have 50% increased effect per duplicate Mage’s Legacy you have',
    ])
    magebloodLegacies.apply(row, item, poe2Ctx())
    expect(notes(row)).toEqual([
      { text: '30% (75%) inc. Move Speed', title: '30% (75%) increased Movement Speed (+150% from 3 duplicates)' },
      {
        text: 'duplicate (+50% effect)',
        title: "Duplicate Mage's Legacy (+50% increased effect to all Mage's Legacies)",
      },
      {
        text: 'duplicate (+50% effect)',
        title: "Duplicate Mage's Legacy (+50% increased effect to all Mage's Legacies)",
      },
      {
        text: 'duplicate (+50% effect)',
        title: "Duplicate Mage's Legacy (+50% increased effect to all Mage's Legacies)",
      },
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
