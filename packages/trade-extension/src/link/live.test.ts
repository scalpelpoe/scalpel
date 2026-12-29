import { describe, expect, it, vi } from 'vitest'
import { listing } from '../content/test-helpers'
import { createCurrentSearch } from '../content/current-search'
import type { Listing, ListingMod } from '../listings/types'
import { createLiveReporter, toLiveListing } from './live'

const AT = 'https://www.pathofexile.com/trade2/search/poe2/Standard/Ab12'
const LIVE = `${AT}/live`
const OTHER = LIVE.replace('Ab12', 'Zz99')
const SOCKET = '/api/trade2/live/poe2/Standard/Ab12'
const OTHER_SOCKET = SOCKET.replace('Ab12', 'Zz99')

const mod = (text: string, statIds: string[], kind: ListingMod['kind'] = 'explicit'): ListingMod => ({
  text,
  kind,
  statIds,
  affixName: null,
  tier: null,
})

const queryFor = (id: string) => ({ stats: [{ type: 'and', filters: [{ id }] }] })

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

function setup(url = LIVE, over: { muted?: string[]; ready?: Promise<unknown> } = {}) {
  const page = { url, muted: over.muted ?? [] }
  const send = vi.fn()
  const found = vi.fn()
  const askSocket = vi.fn()
  const search = createCurrentSearch()
  const getLabels = vi.fn((_game: string): RegExp[] => [])
  const reporter = createLiveReporter({
    getUrl: () => page.url,
    getSearch: search.queryOf,
    getLabels,
    askSocket,
    ready: over.ready ?? Promise.resolve(),
    isMuted: (slug) => page.muted.includes(slug),
    send,
    found,
  })
  const put = async (...ids: string[]) => {
    reporter.onPut(ids.map(listing))
    await tick()
  }
  /** Ids of every reported listing, one array per message. */
  const sent = () => send.mock.calls.map(([m]) => m.listings.map((l: { id: string }) => l.id))
  /** The lines of a listing with a Life and a Mana mod, as reported. */
  const matched = async (id = 'c') => {
    const l = listing(id)
    l.item.mods = [mod('+5 to Life', ['explicit.stat_1']), mod('+5 to Mana', ['explicit.stat_2'])]
    reporter.onPut([l])
    await tick()
    const calls = send.mock.calls
    return calls[calls.length - 1][0].listings[0].matched.map((m: { text: string }) => m.text)
  }
  return { reporter, page, send, found, askSocket, search, getLabels, put, sent, matched }
}

describe('createLiveReporter', () => {
  it('reports a listing fetched after the live socket opened', async () => {
    const { reporter, send, put, sent } = setup()
    reporter.onSearch(['a', 'b'])
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c')
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][0]).toMatchObject({ type: 'live', game: 'poe2', league: 'Standard', slug: 'Ab12' })
    expect(sent()).toEqual([['c']])
  })

  // The site makes the address itself, and the server makes the id. Same query, both gzipped, other bytes.
  it("knows the socket of a search whose address isn't the server's id", async () => {
    // Both captured from pathofexile2.com, for one search.
    const address =
      'H4sIAAAAAAAACqtWKi5JLCktVrKqVsovKMnMz1OyUkrMq1Sq1QHLFCtZRVcrlVQWpILFU5R0lNIyc0pSi0ASsbWxtQADy6BQQQAAAA'
    const id = 'H4sIAAAAAAAAA6tWKi5JLCktVrKqVsovKMnMz1OyUkrMq1Sq1QHLACWiq5VKKgtSweIpSjpKaZk5JalFIInY2thaAAPLoFBBAAAA'
    const { reporter, search, send, put, sent, matched } = setup(LIVE.replace('Ab12', address))
    reporter.onSearch(['a'])
    search.setFromTap(queryFor('explicit.stat_1'), id)
    reporter.onLiveSocket(SOCKET.replace('Ab12', id), ['a'], { query: queryFor('explicit.stat_1') })
    await put('a', 'c')
    expect(sent()).toEqual([['c']])
    // The address: the mute list and the links go by it.
    expect(send.mock.calls[0][0].slug).toBe(address)
    expect(await matched('d')).toEqual(['+5 to Life'])
  })

  it('reports a muted search to the sidebar only', async () => {
    const { reporter, send, found, put } = setup(LIVE, { muted: ['Ab12'] })
    reporter.onSearch(['a'])
    reporter.onLiveSocket(SOCKET, [], null)
    await put('a', 'c')
    expect(send).not.toHaveBeenCalled()
    expect(found).toHaveBeenCalledOnce()
    expect(found.mock.calls[0][0].listings.map((l: { id: string }) => l.id)).toEqual(['c'])
  })

  it('never reports search results', async () => {
    const { reporter, send, put, sent } = setup()
    reporter.onSearch(['a', 'b'])
    reporter.onLiveSocket(SOCKET, [], null)
    await put('a')
    expect(send).not.toHaveBeenCalled()
    await put('a', 'c')
    expect(sent()).toEqual([['c']])
  })

  it('nothing before the live socket, and what came then is not new later', async () => {
    const { reporter, send, put } = setup()
    reporter.onSearch(['a', 'b'])
    await put('c')
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c')
    expect(send).not.toHaveBeenCalled()
  })

  it('a page that loads at a live address has no search results to leave out', async () => {
    const { reporter, put, sent } = setup()
    reporter.onLiveSocket(SOCKET, [], null)
    await put('a')
    expect(sent()).toEqual([['a']])
  })

  it('a new search resets it', async () => {
    const { reporter, page, send, put, sent } = setup()
    reporter.onSearch(['a'])
    reporter.onLiveSocket(SOCKET, [], null)
    reporter.onSearch(['b'])
    page.url = OTHER
    reporter.onRoute()
    await put('c')
    expect(send).not.toHaveBeenCalled()
    reporter.onLiveSocket(OTHER_SOCKET, [], null)
    await put('b', 'd')
    expect(sent()).toEqual([['d']])
  })

  it("a search for the same slug answered after the socket opened doesn't stop reporting, and its results aren't reported", async () => {
    const { reporter, put, sent } = setup()
    reporter.onLiveSocket(SOCKET, [], null)
    reporter.onSearch(['a', 'b'])
    await put('a', 'b')
    await put('c')
    expect(sent()).toEqual([['c']])
  })

  it.each([
    ['the other game', '/api/trade/live/Standard/Ab12'],
    ['no slug', '/api/trade2/live/Standard'],
    ['a slug it cannot decode', '/api/trade2/live/poe2/Standard/%E0%A4%A'],
    ['no live address', '/x'],
  ])("a socket that isn't this game's live search doesn't count: %s", async (_name, url) => {
    const { reporter, send, put } = setup()
    reporter.onLiveSocket(url, [], null)
    await put('c')
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    ['https://www.pathofexile.com/trade/search/Standard/Ab12/live', '/api/trade/live/Standard/Ab12', 'poe1'],
    ['https://pathofexile2.com/trade/search/Standard/Ab12/live', '/api/trade/live/Standard/Ab12', 'poe2'],
    ['https://pathofexile2.com/trade/search/Standard/Ab12/live', SOCKET, 'poe2'],
    ['https://www.pathofexile.com/trade/search/Standard/a%2Fb/live', '/api/trade/live/Hard%20Core/a%2Fb', 'poe1'],
  ])('knows the game and slug of a socket: %s, %s', async (url, socket, game) => {
    const { reporter, send, put } = setup(url)
    reporter.onLiveSocket(socket, [], null)
    await put('c')
    expect(send.mock.calls[0][0].game).toBe(game)
  })

  it('results that came with the socket are never reported, and hearing of it twice is harmless', async () => {
    const { reporter, put, sent } = setup()
    reporter.onLiveSocket(SOCKET, ['a', 'b'], null)
    await put('a', 'c')
    reporter.onLiveSocket(SOCKET, ['a', 'b'], null)
    await put('b', 'c', 'd')
    expect(sent()).toEqual([['c'], ['d']])
  })

  it('a socket for the next search that opens before the address changes still counts', async () => {
    const { reporter, page, askSocket, put, sent } = setup()
    // The tap answers with the newest socket.
    askSocket.mockImplementation(() => reporter.onLiveSocket(OTHER_SOCKET, [], null))
    reporter.onLiveSocket(SOCKET, [], null)
    reporter.onLiveSocket(OTHER_SOCKET, [], null)
    page.url = OTHER.replace('/live', '')
    reporter.onRoute()
    page.url = OTHER
    reporter.onRoute()
    await put('c')
    expect(sent()).toEqual([['c']])
  })

  it('not on a non-live route', async () => {
    const { reporter, send, put } = setup('https://www.pathofexile.com/trade/search/Standard/Ab12')
    reporter.onSearch(['a', 'b'])
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c')
    expect(send).not.toHaveBeenCalled()
  })

  it('counts a socket that opens just before the address changes to /live', async () => {
    const { reporter, page, put, sent } = setup(AT)
    reporter.onSearch(['a'])
    reporter.onLiveSocket(SOCKET, [], null)
    page.url = LIVE
    reporter.onRoute()
    await put('c')
    expect(sent()).toEqual([['c']])
  })

  it('counts a socket that opens after the address changed to /live', async () => {
    const { reporter, page, put, sent } = setup(AT)
    reporter.onSearch(['a'])
    page.url = LIVE
    reporter.onRoute()
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c')
    expect(sent()).toEqual([['c']])
  })

  it.each([
    ['another slug', OTHER],
    ['the same search, no longer live', AT],
  ])('the socket belongs to one live search: %s resets it', async (_name, elsewhere) => {
    const { reporter, page, send, put, sent } = setup()
    reporter.onLiveSocket(SOCKET, [], null)
    page.url = elsewhere
    reporter.onRoute()
    await put('c')
    page.url = LIVE
    reporter.onRoute()
    await put('d')
    expect(send).not.toHaveBeenCalled()
    reporter.onLiveSocket(SOCKET, [], null)
    await put('e')
    expect(sent()).toEqual([['e']])
  })

  it('notices another slug without being told', async () => {
    const { reporter, page, send, put } = setup()
    reporter.onLiveSocket(SOCKET, [], null)
    page.url = OTHER
    await put('c')
    expect(send).not.toHaveBeenCalled()
  })

  it('once per page, across searches too', async () => {
    const { reporter, put, sent } = setup()
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c', 'c')
    await put('c')
    reporter.onSearch([])
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c')
    expect(sent()).toEqual([['c']])
  })

  it('remembers the newest 2000 ids', async () => {
    const { reporter, send, put } = setup()
    reporter.onLiveSocket(SOCKET, [], null)
    await put(...Array.from({ length: 2001 }, (_, i) => `n${i}`))
    send.mockClear()
    await put('n1', 'n2000')
    expect(send).not.toHaveBeenCalled()
    await put('n0')
    expect(send).toHaveBeenCalledOnce()
  })

  it('muted search sends nothing, and unmuting does not bring old listings back', async () => {
    const { reporter, page, send, put, sent } = setup(LIVE, { muted: ['Ab12'] })
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c')
    expect(send).not.toHaveBeenCalled()
    page.muted = []
    await put('c', 'd')
    expect(sent()).toEqual([['d']])
  })

  it('waits for the settings before it checks the mute list', async () => {
    let loaded: () => void = () => {}
    const { reporter, send, put, sent } = setup(LIVE, { ready: new Promise<void>((r) => (loaded = r)) })
    reporter.onLiveSocket(SOCKET, [], null)
    await put('c')
    expect(send).not.toHaveBeenCalled()
    loaded()
    await tick()
    expect(sent()).toEqual([['c']])

    const other = setup(LIVE, { ready: new Promise<void>((r) => (loaded = r)) })
    other.reporter.onLiveSocket(SOCKET, [], null)
    await other.put('c')
    other.page.muted = ['Ab12']
    loaded()
    await tick()
    expect(other.send).not.toHaveBeenCalled()
  })

  it('matches the mods of the search on screen', async () => {
    const { reporter, search, getLabels, matched } = setup()
    search.setFromTap(queryFor('explicit.stat_1'), 'Ab12')
    reporter.onLiveSocket(SOCKET, [], { query: queryFor('explicit.stat_2') })
    expect(await matched()).toEqual(['+5 to Life'])
    expect(getLabels).not.toHaveBeenCalled()
  })

  it("a query for another search isn't used", async () => {
    const { reporter, search, matched } = setup()
    search.setFromTap(queryFor('explicit.stat_1'), 'Zz99')
    reporter.onLiveSocket(SOCKET, [], null)
    expect(await matched()).toEqual([])
    // The one that came with the socket is.
    reporter.onLiveSocket(SOCKET, [], { query: queryFor('explicit.stat_2') })
    expect(await matched('d')).toEqual(['+5 to Mana'])
    // Hearing of the socket again, now without its search, doesn't lose it.
    reporter.onLiveSocket(SOCKET, [], null)
    expect(await matched('e')).toEqual(['+5 to Mana'])
  })

  it('reads the filter labels when no query is known, each time listings arrive', async () => {
    const { reporter, getLabels, matched } = setup()
    reporter.onLiveSocket(SOCKET, [], { query: 'junk' })
    expect(getLabels).not.toHaveBeenCalled()
    expect(await matched()).toEqual([])
    getLabels.mockReturnValue([/^\+\d+ to mana$/])
    expect(await matched('d')).toEqual(['+5 to Mana'])
    expect(getLabels).toHaveBeenLastCalledWith('poe2')
  })

  it('asks for the socket on a live address without one, and only there', () => {
    const { reporter, page, askSocket } = setup(AT)
    reporter.onRoute()
    expect(askSocket).not.toHaveBeenCalled()
    page.url = LIVE
    reporter.onRoute()
    expect(askSocket).toHaveBeenCalledOnce()
    reporter.onLiveSocket(SOCKET, [], null)
    reporter.onRoute()
    expect(askSocket).toHaveBeenCalledOnce()
  })
})

describe('toLiveListing', () => {
  const full: Listing = {
    id: 'x1',
    seller: { account: 'acc#1', character: 'Char' },
    price: { amount: 5, currency: 'divine' },
    icon: 'https://web.poecdn.com/gen/image/a/b/ring.png',
    indexed: '2026-12-21T10:00:00Z',
    instant: true,
    item: {
      name: 'Doom Loop',
      typeLine: 'Ruby Ring',
      baseType: 'Ruby Ring',
      ilvl: 80,
      socketCount: 0,
      category: 'Rings',
      rarity: 'Rare',
      corrupted: true,
      mods: [mod('one', ['a']), mod('two', ['b', 'c'], 'implicit'), mod('three', []), mod('four', ['d'])],
    },
  }

  it('holds the LiveListing fields and nothing else, even when the listing carries more', () => {
    const extra = { ...full, whisper: '@Char hi', hideout_token: 'secret' }
    expect(toLiveListing(extra, new Set(['c', 'd']))).toEqual({
      id: 'x1',
      name: 'Doom Loop',
      baseType: 'Ruby Ring',
      rarity: 'Rare',
      art: 'https://web.poecdn.com/gen/image/a/b/ring.png',
      ilvl: 80,
      corrupted: true,
      matched: [
        { text: 'two', kind: 'implicit' },
        { text: 'four', kind: 'explicit' },
      ],
      price: { amount: 5, currency: 'divine' },
      seller: { account: 'acc#1', character: 'Char' },
      instant: true,
      indexed: '2026-12-21T10:00:00Z',
    })
  })

  it('no known search means no matched lines', () => {
    expect(toLiveListing(full, null).matched).toEqual([])
  })

  it('keeps the first 12 matched lines, in item order', () => {
    const mods = Array.from({ length: 15 }, (_, i) => mod(`m${i}`, ['a']))
    const { matched } = toLiveListing({ ...full, item: { ...full.item, mods } }, new Set(['a']))
    expect(matched.map((l) => l.text)).toEqual(Array.from({ length: 12 }, (_, i) => `m${i}`))
  })

  it('uses the type line when the base type is missing', () => {
    expect(toLiveListing(listing('a'), null)).toMatchObject({ baseType: 'T', rarity: '', corrupted: false })
  })
})
