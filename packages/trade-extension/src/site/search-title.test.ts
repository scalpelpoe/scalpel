// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import bundled from '../../data/selectors.json'
import { recommendTitle, UNTITLED_SEARCH } from './search-title'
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
