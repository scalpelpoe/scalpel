import { describe, expect, it, vi } from 'vitest'
import { TAP_SOURCE } from '../tap/messages'
import { UNTITLED_SEARCH } from '../site/search-title'
import { createSearchLogger, type SearchLogDeps } from './search-log'

const QUERY = { status: { option: 'online' } }
const msg = (id: string, request: unknown = { query: QUERY, sort: {} }) => ({
  source: TAP_SOURCE,
  kind: 'search' as const,
  url: 'https://www.pathofexile.com/api/trade/search/Standard',
  request,
  response: { id, total: 3, result: ['a'] },
})

function setup(url = 'https://www.pathofexile.com/trade/search/Standard', over: Partial<SearchLogDeps> = {}) {
  const log = vi.fn<SearchLogDeps['log']>()
  let n = 0
  const logSearch = createSearchLogger({
    log,
    getUrl: () => url,
    title: (game) => `title-${game}`,
    newId: () => `id${++n}`,
    now: () => '2026-12-16T00:00:00.000Z',
    ...over,
  })
  return { log, logSearch }
}

describe('createSearchLogger', () => {
  it('logs the search with the response id as the slug and the request query', () => {
    const { log, logSearch } = setup()
    logSearch(msg('H4sIabc'))
    expect(log).toHaveBeenCalledExactlyOnceWith({
      id: 'id1',
      title: 'title-poe1',
      location: expect.objectContaining({
        game: 'poe1',
        type: 'search',
        league: 'Standard',
        slug: 'H4sIabc',
        live: false,
      }),
      query: QUERY,
      createdAt: '2026-12-16T00:00:00.000Z',
    })
  })

  it('keeps the mods, and names a search that only has mods "Any item"', () => {
    const mods = vi.fn(() => ['maximum Life'])
    const { log, logSearch } = setup(undefined, { mods, title: () => UNTITLED_SEARCH })
    logSearch(msg('a1'))
    expect(mods).toHaveBeenCalledWith('poe1', QUERY)
    expect(log.mock.calls[0][0]).toMatchObject({ title: 'Any item', mods: ['maximum Life'] })
  })

  it('skips off trade pages', () => {
    const { log, logSearch } = setup('https://example.com/')
    logSearch(msg('a1'))
    expect(log).not.toHaveBeenCalled()
  })

  it('stores a null query when the request has none', () => {
    const { log, logSearch } = setup('https://pathofexile2.com/trade/search/poe2/Dawn')
    logSearch(msg('b1', null))
    expect(log.mock.calls[0][0]).toMatchObject({ title: 'title-poe2', query: null })
  })
})
