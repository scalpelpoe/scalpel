import { describe, expect, it } from 'vitest'
import { apiGame, buildQueryUrl, buildTradeUrl, parseTradeLocation, sameSearch, searchLeague } from './location'

describe('parseTradeLocation', () => {
  it('parses a PoE1 search', () => {
    expect(parseTradeLocation('https://www.pathofexile.com/trade/search/Covens/Ab12Cd')).toMatchObject({
      game: 'poe1',
      basePath: '/trade',
      realm: null,
      type: 'search',
      league: 'Covens',
      slug: 'Ab12Cd',
      live: false,
    })
  })

  it('parses a PoE2 legacy-path live search', () => {
    expect(parseTradeLocation('https://pathofexile.com/trade2/search/poe2/Standard/xY9/live')).toMatchObject({
      game: 'poe2',
      basePath: '/trade2',
      realm: 'poe2',
      league: 'Standard',
      slug: 'xY9',
      live: true,
    })
  })

  it('decodes league segments on pathofexile2.com', () => {
    const loc = parseTradeLocation('https://pathofexile2.com/trade/search/poe2/Conquerors%20of%20Wraeclast/xY9')
    expect(loc).toMatchObject({ game: 'poe2', league: 'Conquerors of Wraeclast', realm: 'poe2' })
  })

  it('treats a bare realm landing page as an empty league', () => {
    expect(parseTradeLocation('https://pathofexile2.com/trade/search/poe2')).toMatchObject({
      league: '',
      slug: null,
      realm: 'poe2',
    })
  })

  it('parses a console realm', () => {
    expect(parseTradeLocation('https://www.pathofexile.com/trade/search/xbox/Covens/Ab12Cd')).toMatchObject({
      realm: 'xbox',
      league: 'Covens',
      slug: 'Ab12Cd',
    })
  })

  it('parses exchange', () => {
    expect(parseTradeLocation('https://www.pathofexile.com/trade/exchange/Covens')).toMatchObject({
      type: 'exchange',
      league: 'Covens',
      slug: null,
    })
  })

  it('rejects non-trade pages', () => {
    expect(parseTradeLocation('https://pathofexile2.com/home')).toBeNull()
  })

  it('rejects any scheme but https', () => {
    for (const scheme of ['javascript', 'http', 'file', 'chrome']) {
      expect(parseTradeLocation(`${scheme}://www.pathofexile.com/trade/search/Covens/Ab12Cd`)).toBeNull()
    }
  })
})

describe('buildTradeUrl', () => {
  it('builds a slug URL', () => {
    const base = {
      game: 'poe1' as const,
      origin: 'https://www.pathofexile.com',
      basePath: '/trade' as const,
      realm: null,
      type: 'search' as const,
      league: 'Covens',
    }
    expect(buildTradeUrl(base, 'Ab12Cd')).toBe('https://www.pathofexile.com/trade/search/Covens/Ab12Cd')
  })
})

describe('buildQueryUrl', () => {
  it('encodes the query into the slug path segment', async () => {
    const url = await buildQueryUrl(
      {
        game: 'poe2',
        origin: 'https://pathofexile2.com',
        basePath: '/trade',
        realm: 'poe2',
        type: 'search',
        league: 'Conquerors of Wraeclast',
      },
      { status: { option: 'any' }, stats: [{ type: 'and', filters: [] }] },
    )
    expect(url.startsWith('https://pathofexile2.com/trade/search/poe2/Conquerors%20of%20Wraeclast/H4sI')).toBe(true)
    expect(url).not.toContain('?')
    const loc = parseTradeLocation(url)
    expect(loc).toMatchObject({ league: 'Conquerors of Wraeclast', realm: 'poe2' })
  })
})

describe('sameSearch', () => {
  const a = parseTradeLocation('https://www.pathofexile.com/trade/search/Covens/Ab12Cd') as NonNullable<
    ReturnType<typeof parseTradeLocation>
  >
  it('ignores live', () => {
    const b = parseTradeLocation('https://www.pathofexile.com/trade/search/Covens/Ab12Cd/live')
    expect(b && sameSearch(a, b)).toBe(true)
  })
  it('differs on slug', () => {
    const b = parseTradeLocation('https://www.pathofexile.com/trade/search/Covens/Zz')
    expect(b && sameSearch(a, b)).toBe(false)
  })
})

describe('apiGame', () => {
  it.each<[string, boolean, string]>([
    ['https://www.pathofexile.com/trade/search/Covens', false, 'poe1'],
    ['https://www.pathofexile.com/trade2/search/poe2/Standard', true, 'poe2'],
    ['https://pathofexile2.com/trade/search/poe2/Standard', false, 'poe2'],
  ])('on %s reads trade2=%s as %s', (page, trade2, game) => {
    expect(apiGame(trade2, parseTradeLocation(page))).toBe(game)
  })
})

describe('searchLeague', () => {
  it.each([
    ['/api/trade/search/Covens', 'Covens'],
    ['/api/trade/search/xbox/Hardcore%20Covens', 'Hardcore Covens'],
    ['/api/trade/search/poe2/Conquerors%20of%20Wraeclast', 'Conquerors of Wraeclast'],
    ['/api/trade2/search/poe2/Standard?x=1', 'Standard'],
    ['/api/trade/search', null],
    ['/api/trade/search/poe2', null],
    ['/api/trade/search/Covens/H4sIabc', null],
    ['/api/trade/fetch/a', null],
    ['/api/trade/search/%E0%A4%A', null],
  ])('reads %s as %s', (url, league) => {
    expect(searchLeague(url)).toBe(league)
  })
})
