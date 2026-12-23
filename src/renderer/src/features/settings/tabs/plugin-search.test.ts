import { describe, expect, it } from 'vitest'
import { filterByGame, searchPlugins } from './plugin-search'

const entries = [
  { name: 'Currency Exchange Rates', description: 'Easily monitor exchange rates for currency.' },
  { name: 'Map Mod Check', description: 'Hover a map, press a hotkey, and get a verdict beside your cursor.' },
  { name: 'Calculator', description: 'A calculator. For currency exchange math. Or whatever else.' },
  { name: 'Now Playing', description: "See and control what's playing - Spotify, YouTube. Album art, play/pause." },
  { name: 'Stash Ninja', description: 'poe.ninja prices on every item in a PoE2 stash tab.' },
  { name: 'Rune Price Checker', description: 'poe.ninja prices next to each reward.' },
]

const search = (query: string): string[] => searchPlugins(entries, query).map((e) => e.name)

describe('searchPlugins', () => {
  it('returns every entry in registry order for a blank query', () => {
    expect(searchPlugins(entries, '   ')).toEqual(entries)
  })

  it('matches words that only appear in the description', () => {
    expect(search('spotify')).toEqual(['Now Playing'])
  })

  it('ranks name matches above description matches', () => {
    expect(search('ninja')).toEqual(['Stash Ninja', 'Rune Price Checker'])
    expect(search('currency')).toEqual(['Currency Exchange Rates', 'Calculator'])
  })

  it('forgives typos in names and descriptions', () => {
    expect(search('calcualtor')).toEqual(['Calculator'])
    expect(search('spotfy')).toEqual(['Now Playing'])
  })

  it('matches abbreviations, initials and joined names', () => {
    expect(search('crncy')).toEqual(['Currency Exchange Rates', 'Calculator'])
    expect(search('cer')).toEqual(['Currency Exchange Rates'])
    expect(search('stashninja')).toEqual(['Stash Ninja'])
  })

  it('requires every word, in any order, across name and description', () => {
    expect(search('prices rune')).toEqual(['Rune Price Checker'])
    expect(search('rune spotify')).toEqual([])
  })

  it('ignores case, accents, the Turkish dotless i and punctuation', () => {
    expect(search('NİNJA')).toEqual(search('ninja'))
    expect(search('nınja')).toEqual(search('ninja'))
    expect(search('poe.ninja')).toContain('Stash Ninja')
  })

  it('treats a game in the query as a game filter, not as text', () => {
    const plugins: Array<{ name: string; description: string; poeVersions?: (1 | 2)[] }> = [
      { name: 'Cluster Back', description: 'Cluster Jewel finder for PoE1.', poeVersions: [1] },
      { name: 'Stash Ninja', description: 'poe.ninja prices in a PoE2 stash tab.', poeVersions: [2] },
      { name: 'Calculator', description: 'Do math with.' },
    ]
    const names = (query: string): string[] => searchPlugins(plugins, query).map((p) => p.name)

    for (const query of ['poe1', 'poe 1', 'PoE 1']) expect(names(query)).toEqual(['Cluster Back', 'Calculator'])
    for (const query of ['poe2', 'poe 2', 'PoE 2']) expect(names(query)).toEqual(['Stash Ninja', 'Calculator'])
    expect(names('poe 2 prices')).toEqual(['Stash Ninja'])
    expect(names('prices poe1')).toEqual([])
    // The query's game replaces the chip's instead of narrowing it further.
    expect(searchPlugins(plugins, 'poe 1', 2).map((p) => p.name)).toEqual(['Cluster Back', 'Calculator'])
    expect(searchPlugins(plugins, 'ninja', 1)).toEqual([])
    expect(names('poe')).toEqual(['Stash Ninja', 'Cluster Back'])
  })

  it('does not match unrelated text', () => {
    expect(search('zzz')).toEqual([])
    expect(search('tap')).toEqual([])
  })
})

describe('filterByGame', () => {
  const plugins: Array<{ name: string; poeVersions?: (1 | 2)[] }> = [
    { name: 'one', poeVersions: [1] },
    { name: 'two', poeVersions: [2] },
    { name: 'both', poeVersions: [1, 2] },
    { name: 'omitted' },
    { name: 'empty', poeVersions: [] },
  ]
  const names = (game: 1 | 2 | null): string[] => filterByGame(plugins, game).map((p) => p.name)

  it('keeps plugins for the chosen game plus those that support both', () => {
    expect(names(1)).toEqual(['one', 'both', 'omitted', 'empty'])
    expect(names(2)).toEqual(['two', 'both', 'omitted', 'empty'])
  })

  it('keeps everything when no game is chosen', () => {
    expect(names(null)).toHaveLength(plugins.length)
  })
})
