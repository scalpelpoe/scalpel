// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import bundled from '../../data/selectors.json'
import { recommendTitle, searchedMods, shortModName, titleWithMods, UNTITLED_SEARCH } from './search-title'
import type { SelectorTable } from './selectors'

const table = bundled as SelectorTable
const fixture = (dir: string) =>
  new DOMParser().parseFromString(
    readFileSync(join(process.cwd(), 'packages/trade-extension/test/fixtures', dir, 'results.html'), 'utf8'),
    'text/html',
  )

/** Marks the Nth type filter as user-set with `label` showing, the way the site's multiselect renders it. */
function setTypeFilter(doc: Document, index: number, label: string) {
  const prop = doc.querySelectorAll('.search-advanced-items .filter-group')[0].querySelectorAll('.filter-property')[
    index
  ]
  prop.querySelector('.multiselect')?.classList.add('modified')
  const single = prop.querySelector('.multiselect__single') as HTMLElement
  single.textContent = label
}

describe('recommendTitle', () => {
  it('poe1 fixture: category with rarity from the selected multiselect labels', () => {
    expect(recommendTitle(fixture('poe1'), table.games.poe1)).toBe('Ring (Rare)')
  })

  it('poe2-legacy fixture: same labels on /trade2', () => {
    expect(recommendTitle(fixture('poe2-legacy'), table.games.poe2)).toBe('Ring (Rare)')
  })

  it('poe2 fixture: an all-default search is untitled', () => {
    expect(recommendTitle(fixture('poe2'), table.games.poe2)).toBe(UNTITLED_SEARCH)
  })

  it('poe2 fixture: picks up labels once filters are set', () => {
    const doc = fixture('poe2')
    setTypeFilter(doc, 0, 'Body Armour')
    expect(recommendTitle(doc, table.games.poe2)).toBe('Body Armour')
    setTypeFilter(doc, 1, 'Unique')
    expect(recommendTitle(doc, table.games.poe2)).toBe('Body Armour (Unique)')
  })

  it('reads the label text, not input values', () => {
    const doc = fixture('poe1')
    for (const i of doc.querySelectorAll<HTMLInputElement>('.search-advanced-items input')) i.value = 'typed junk'
    expect(recommendTitle(doc, table.games.poe1)).toBe('Ring (Rare)')
  })

  it('a selected item name wins over the type filters', () => {
    const doc = fixture('poe1')
    const tags = doc.querySelector('.search-panel .search-left .multiselect__tags') as HTMLElement
    const single = doc.createElement('span')
    single.className = 'multiselect__single'
    single.textContent = 'Mageblood Heavy Belt'
    tags.appendChild(single)
    expect(recommendTitle(doc, table.games.poe1)).toBe('Mageblood Heavy Belt')
  })

  it('falls back to the typed item search text', () => {
    const doc = fixture('poe2')
    ;(doc.querySelector('.search-panel .search-left input') as HTMLInputElement).value = '  stellar amulet '
    expect(recommendTitle(doc, table.games.poe2)).toBe('stellar amulet')
  })

  it('returns the untitled fallback on a page without a search panel', () => {
    expect(recommendTitle(document.implementation.createHTMLDocument(''), table.games.poe1)).toBe(UNTITLED_SEARCH)
  })
})

describe('searchedMods', () => {
  /** The fixture's one stat filter, repeated with these labels. */
  function withStats(labels: string[]) {
    const doc = fixture('poe1')
    const row = doc.querySelector('.search-panel .filter .mutate-type')?.closest('.filter') as HTMLElement
    for (const label of labels) {
      const copy = row.cloneNode(true) as HTMLElement
      ;(copy.querySelector('.mutate-type + span') as HTMLElement).textContent = label
      row.before(copy)
    }
    row.remove()
    return doc
  }
  const read = (labels: string[], query?: unknown) => searchedMods(withStats(labels), table.games.poe1, query)
  const f = (disabled = false) => ({ id: 'x', disabled })

  it('reads the stat filters on both sites, and nothing when there are none', () => {
    expect(searchedMods(fixture('poe1'), table.games.poe1, null)).toEqual(['maximum Life'])
    expect(searchedMods(fixture('poe2-legacy'), table.games.poe2, null)).toEqual(['maximum Life'])
    expect(searchedMods(fixture('poe2'), table.games.poe2, null)).toEqual([])
  })

  it.each([
    ['+#% to Fire Resistance', 'Fire Resistance'],
    ['#% increased Cast Speed', 'Cast Speed'],
    ['#% reduced Mana Cost of Skills', 'reduced Mana Cost of Skills'],
    ['Adds # to # Physical Damage (Local)', 'Adds Physical Damage'],
    ['+#% total Elemental Resistance', 'total Elemental Resistance'],
    ['Minions deal #% increased Damage', 'Minions deal #% increased Damage'],
  ])('%s is %s', (label, name) => expect(read([label])).toEqual([name]))

  it('leaves out filters that are off or excluded, and repeats', () => {
    const labels = ['# to maximum Life', '# to maximum Mana', '# to Strength', '# to Dexterity', '# to maximum Life']
    const stats = [
      { type: 'and', filters: [f(), f(true)] },
      { type: 'not', filters: [f()] },
      { type: 'count', disabled: true, filters: [f()] },
      { type: 'count', filters: [f()] },
    ]
    expect(read(labels, { stats })).toEqual(['maximum Life'])
  })

  it('shows all of them when the query does not line up with the page', () => {
    expect(read(['# to Strength', '# to Dexterity'], { stats: [{ type: 'not', filters: [f()] }] })).toEqual([
      'Strength',
      'Dexterity',
    ])
  })
})

describe('shortModName', () => {
  it.each([
    ['maximum Life', 'Life'],
    ['maximum Energy Shield', 'ES'],
    ['Fire Resistance', 'Fire Res'],
    ['all Elemental Resistances', 'All Ele Res'],
    ['total Elemental Resistance', 'Ele Res'],
    ['maximum Fire Resistance', 'Max Fire Res'],
    ['total to maximum Life', 'Life'],
    ['Strength and Dexterity', 'Str and Dex'],
    ['all Attributes', 'All Attributes'],
    ['Movement Speed', 'Move Speed'],
    ['Critical Hit Chance for Spells', 'Crit Chance for Spells'],
    ['Global Critical Strike Multiplier', 'Crit Multi'],
    ['Critical Damage Bonus', 'Crit Damage'],
    ['Rarity of Items found', 'Rarity'],
    ['Mana Regeneration Rate', 'Mana Regen'],
    ['Regenerate # Life per second', 'Life Regen'],
    ['Level of all Spell Skills', '+Spell Skills'],
    ['Level of all Skills', '+Skills'],
    ['Adds Physical Damage to Attacks', 'Adds Phys Damage to Attacks'],
    ['Minions deal #% increased Damage', 'Minions deal #% increased Damage'],
  ])('%s is %s', (name, short) => expect(shortModName(name)).toBe(short))
})

describe('titleWithMods', () => {
  it('adds the first two mods, and uses them alone for an untitled search', () => {
    const mods = ['maximum Life', 'Fire Resistance', 'Cast Speed']
    expect(titleWithMods('Ring (Rare)', mods)).toBe('Ring (Rare): Life, Fire Res')
    expect(titleWithMods(UNTITLED_SEARCH, mods)).toBe('Life, Fire Res')
    expect(titleWithMods('Ring (Rare)', [])).toBe('Ring (Rare)')
  })
})
