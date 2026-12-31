import type { OverrideListEntry } from '@shared/price-check-overrides'
import { describe, expect, it } from 'vitest'
import { arrangeOverrides, byItem, matchesSearch, type OverrideSort } from './override-list'

const entry = (name: string, over: Partial<OverrideListEntry> = {}): OverrideListEntry => ({
  id: name,
  scope: 'all',
  value: '',
  enabled: true,
  name,
  ...over,
})

const RINGS = { scope: 'class', value: 'Rings' } as const
const LIFE = '+# to maximum Life'

describe('matchesSearch', () => {
  const life = entry(LIFE, RINGS)

  it.each(['', '  ', 'life', 'LIFE ring', 'ring max', 'all rings', '+80 to maximum life'])('finds "%s"', (query) => {
    expect(matchesSearch(life, query)).toBe(true)
  })

  it.each(['mana', 'life belt', '80 mana'])('does not find "%s"', (query) => {
    expect(matchesSearch(life, query)).toBe(false)
  })

  it('takes a number as a roll only where the name has one', () => {
    expect(matchesSearch(entry('Corrupted'), 'corrupted 80')).toBe(false)
  })

  it('ignores accents', () => {
    expect(matchesSearch(entry('Quality', { scope: 'unique', value: 'Mjölner' }), 'mjolner')).toBe(true)
  })
})

describe('arrangeOverrides', () => {
  const saved = [
    entry(LIFE, { scope: 'unique', value: 'Headhunter' }),
    entry('Quality', RINGS),
    entry(LIFE, RINGS),
    entry('Corrupted', { scope: 'class', value: 'Amulets' }),
    entry(LIFE),
    entry(LIFE, { scope: 'base', value: 'Ruby Ring' }),
  ]
  const shown = (sort: OverrideSort) =>
    arrangeOverrides(saved, sort).map((g) => [g.kind, g.entries.map((e) => `${e.name}/${e.value}`)])

  it('groups by what they apply to, widest first, and leaves out empty groups', () => {
    expect(shown('item')).toEqual([
      ['all', [`${LIFE}/`]],
      ['class', ['Corrupted/Amulets', `${LIFE}/Rings`, 'Quality/Rings']],
      ['base', [`${LIFE}/Ruby Ring`]],
      ['unique', [`${LIFE}/Headhunter`]],
    ])
    expect(arrangeOverrides([saved[4]], 'item').map((g) => g.kind)).toEqual(['all'])
  })

  it('splits a group into one run per item', () => {
    const types = arrangeOverrides(saved, 'item')[1].entries
    expect(byItem(types).map((run) => [run[0].value, run.length])).toEqual([
      ['Amulets', 1],
      ['Rings', 2],
    ])
  })

  it('lists one filter together, narrow to wide', () => {
    expect(shown('filter')).toEqual([
      [
        null,
        [`${LIFE}/Headhunter`, `${LIFE}/Ruby Ring`, `${LIFE}/Rings`, `${LIFE}/`, 'Corrupted/Amulets', 'Quality/Rings'],
      ],
    ])
  })

  it('puts the last saved first', () => {
    expect(arrangeOverrides(saved, 'latest')[0].entries).toEqual([...saved].reverse())
  })
})
