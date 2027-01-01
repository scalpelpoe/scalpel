import { describe, expect, it } from 'vitest'
import type { TradeLocation } from '../site/location'
import { searchHistory } from './search'
import type { HistoryEntry } from './types'

const entry = (id: string, title: string, mods?: string[], over: Partial<TradeLocation> = {}): HistoryEntry => ({
  id,
  title,
  ...(mods ? { mods } : {}),
  location: {
    game: 'poe1',
    origin: 'https://www.pathofexile.com',
    basePath: '/trade',
    realm: null,
    type: 'search',
    league: 'Standard',
    slug: title,
    live: false,
    ...over,
  },
  query: null,
  createdAt: '2026-01-01T00:00:00.000Z',
})
const found = (entries: HistoryEntry[], text: string) => searchHistory(entries, text).map((m) => m.entry.id)

describe('searchHistory', () => {
  const ring = entry('ring', 'Ring (Rare)', ['maximum Life', 'Fire Resistance'])
  const belt = entry('belt', 'Mageblood Heavy Belt', undefined, { league: 'Covens' })
  const bow = entry('bow', 'Mjölner')

  it('wants every word, in the title, the mods or the league, in any order', () => {
    expect(found([ring, belt, bow], 'ring fire res')).toEqual(['ring'])
    expect(found([ring, belt, bow], '  LIFE  ring ')).toEqual(['ring'])
    expect(found([ring, belt, bow], 'covens')).toEqual(['belt'])
    expect(found([ring, belt, bow], 'belt life')).toEqual([])
    expect(found([ring, belt, bow], 'mjolner')).toEqual(['bow'])
  })

  it('shows a search once, with its latest time and every run', () => {
    const runs = [entry('3', 'Ring'), belt, entry('2', 'Ring'), entry('1', 'Ring')]
    const [first, ...rest] = searchHistory(runs, 'ring')
    expect(rest).toEqual([])
    expect(first).toEqual({ entry: runs[0], ids: ['3', '2', '1'] })
  })

  it('takes every run along when only one of them has the words', () => {
    const runs = [
      entry('3', 'Any item', undefined, { slug: 'x' }),
      entry('2', 'Any item', ['maximum Life'], { slug: 'x' }),
      entry('1', 'Any item', undefined, { slug: 'x' }),
    ]
    expect(searchHistory(runs, 'life')).toEqual([{ entry: runs[0], ids: ['3', '2', '1'] }])
  })

  it('keeps the same search in another league or game apart', () => {
    const runs = [
      entry('a', 'Ring'),
      entry('b', 'Ring', undefined, { league: 'Covens' }),
      entry('c', 'Ring', undefined, { game: 'poe2' }),
    ]
    expect(found(runs, 'ring')).toEqual(['a', 'b', 'c'])
  })
})
