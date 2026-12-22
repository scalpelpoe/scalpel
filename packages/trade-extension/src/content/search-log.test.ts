import { describe, expect, it } from 'vitest'
import { createHistoryStore } from '../history/store'
import { createMemoryStorage } from '../storage/memory-kv'
import { TAP_SOURCE } from '../tap/messages'
import { createSearchLogger } from './search-log'

const QUERY = { status: { option: 'online' } }
const msg = (id: string, request: unknown = { query: QUERY, sort: {} }) => ({
  source: TAP_SOURCE,
  kind: 'search' as const,
  url: 'https://www.pathofexile.com/api/trade/search/Standard',
  request,
  response: { id, total: 3, result: ['a'] },
})

function setup(url = 'https://www.pathofexile.com/trade/search/Standard') {
  const mem = createMemoryStorage()
  const history = createHistoryStore({ kv: mem.kv, hub: mem.hub })
  const ready = history.hydrate()
  let n = 0
  const log = createSearchLogger({
    getHistory: () => history.getState(),
    ready,
    getUrl: () => url,
    title: (game) => `title-${game}`,
    newId: () => `id${++n}`,
    now: () => '2026-12-16T00:00:00.000Z',
  })
  return { history, ready, log }
}

describe('createSearchLogger', () => {
  it('logs the search with the response id as the slug and the request query', async () => {
    const { history, ready, log } = setup()
    log(msg('H4sIabc'))
    await ready
    await Promise.resolve()
    expect(history.getState().entries).toEqual([
      {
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
      },
    ])
  })

  it('waits for hydrate before writing', async () => {
    const { history, log } = setup()
    log(msg('a1'))
    expect(history.getState().entries).toEqual([])
    await new Promise((r) => setTimeout(r, 0))
    expect(history.getState().entries.map((e) => e.location.slug)).toEqual(['a1'])
  })

  it('skips off trade pages and when read-only', async () => {
    const off = setup('https://example.com/')
    off.log(msg('a1'))
    await off.ready
    await Promise.resolve()
    expect(off.history.getState().entries).toEqual([])

    const ro = setup()
    await ro.ready
    ro.history.setState({ readOnly: true })
    ro.log(msg('a2'))
    await Promise.resolve()
    expect(ro.history.getState().entries).toEqual([])
  })

  it('stores a null query when the request has none', async () => {
    const { history, ready, log } = setup('https://pathofexile2.com/trade/search/poe2/Dawn')
    log(msg('b1', null))
    await ready
    await Promise.resolve()
    expect(history.getState().entries[0]).toMatchObject({ title: 'title-poe2', query: null })
  })
})
