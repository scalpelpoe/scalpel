import { describe, expect, it, vi } from 'vitest'
import fetchFixture from '../../test/fixtures/poe1/fetch-response.json'
import { ListingStore } from '../listings/store'
import { connectTap } from './connect'

function fakeWin() {
  let handler: ((e: unknown) => void) | undefined
  const win = {
    addEventListener: (_t: string, h: (e: unknown) => void) => {
      handler = h
    },
    removeEventListener: vi.fn(),
    location: { origin: 'https://www.pathofexile.com' },
    postMessage: vi.fn(),
  }
  return { win: win as unknown as Window, send: (e: unknown) => handler?.(e) }
}

describe('connectTap', () => {
  it('normalizes fetch messages into the store, skipping bad results', () => {
    const { win, send } = fakeWin()
    const store = new ListingStore()
    connectTap(win, store)
    const good = fetchFixture.result[0]
    send({
      source: win,
      data: { source: 'scalpel-trade-tap', kind: 'fetch', url: 'u', response: { result: [null, { id: 'bad' }, good] } },
    })
    expect(store.get(good.id)?.seller.account).toBe('Seller1')
    expect(store.get('bad')).toBeUndefined()
  })

  it('rejects foreign sources and wrong tags', () => {
    const { win, send } = fakeWin()
    const store = new ListingStore()
    connectTap(win, store)
    const data = {
      source: 'scalpel-trade-tap',
      kind: 'fetch',
      url: 'u',
      response: { result: [fetchFixture.result[0]] },
    }
    send({ source: {}, data })
    send({ source: win, data: { ...data, source: 'other' } })
    send({ source: win, data: null })
    send({ source: win, data: { ...data, response: {} } })
    expect(store.get(fetchFixture.result[0].id)).toBeUndefined()
  })

  it('prunes the store to the search result ids', () => {
    const { win, send } = fakeWin()
    const store = new ListingStore()
    connectTap(win, store)
    const good = fetchFixture.result[0]
    send({ source: win, data: { source: 'scalpel-trade-tap', kind: 'fetch', url: 'u', response: { result: [good] } } })
    expect(store.get(good.id)).toBeDefined()
    const search = (result: string[]) => ({
      source: win,
      data: {
        source: 'scalpel-trade-tap',
        kind: 'search',
        url: 'u',
        request: null,
        response: { id: 'x', total: 1, result },
      },
    })
    send(search([good.id]))
    expect(store.get(good.id)).toBeDefined()
    send(search(['other']))
    expect(store.get(good.id)).toBeUndefined()
  })

  it('keeps listings fetched before their search message arrives', () => {
    const { win, send } = fakeWin()
    const store = new ListingStore()
    connectTap(win, store)
    const [a, b] = fetchFixture.result
    send({ source: win, data: { source: 'scalpel-trade-tap', kind: 'fetch', url: 'u', response: { result: [a, b] } } })
    send({
      source: win,
      data: {
        source: 'scalpel-trade-tap',
        kind: 'search',
        url: 'u',
        request: null,
        response: { id: 'x', total: 2, result: [a.id, b.id] },
      },
    })
    expect(store.get(a.id)).toBeDefined()
    expect(store.get(b.id)).toBeDefined()
  })

  it('forwards route messages to onRoute', () => {
    const { win, send } = fakeWin()
    const onRoute = vi.fn()
    connectTap(win, new ListingStore(), undefined, onRoute)
    send({ source: win, data: { source: 'scalpel-trade-tap', kind: 'route', url: 'https://x/y' } })
    send({ source: win, data: { source: 'scalpel-trade-tap', kind: 'route' } })
    expect(onRoute).toHaveBeenCalledTimes(1)
    expect(onRoute).toHaveBeenCalledWith('https://x/y')
  })

  it('forwards live messages to onLive and survives a throwing callback', () => {
    const { win, send } = fakeWin()
    const onLive = vi.fn(() => {
      throw new Error('x')
    })
    const onRoute = vi.fn()
    connectTap(win, new ListingStore(), undefined, onRoute, onLive)
    const live = {
      source: 'scalpel-trade-tap',
      kind: 'live',
      url: '/api/trade/live/x',
      results: ['a', 'b'],
      request: { query: {} },
    }
    send({ source: win, data: live })
    expect(onLive.mock.calls).toEqual([['/api/trade/live/x', ['a', 'b'], { query: {} }]])
    send({ source: win, data: { source: 'scalpel-trade-tap', kind: 'route', url: 'https://x/y' } })
    expect(onRoute).toHaveBeenCalledTimes(1)
  })

  it('reports each answer to a request for listings', () => {
    const { win, send } = fakeWin()
    const onAnswer = vi.fn()
    connectTap(win, new ListingStore(), undefined, undefined, undefined, onAnswer)
    const source = 'scalpel-trade-tap'
    send({ source: win, data: { source, kind: 'fetch', url: '/x', response: { result: [] } } })
    send({ source: win, data: { source, kind: 'limited', wait: 10 } })
    send({ source: win, data: { source, kind: 'limited', wait: 'x' } })
    expect(onAnswer.mock.calls).toEqual([[null], [10]])
  })

  it('keeps only string ids of a live message, at most 1000', () => {
    const { win, send } = fakeWin()
    const onLive = vi.fn()
    connectTap(win, new ListingStore(), undefined, undefined, onLive)
    const live = { source: 'scalpel-trade-tap', kind: 'live', url: '/x' }
    send({ source: win, data: live })
    send({ source: win, data: { ...live, results: 'abc' } })
    send({ source: win, data: { ...live, results: ['a', 1, null, 'b'] } })
    send({ source: win, data: { ...live, results: Array.from({ length: 1200 }, (_, i) => `n${i}`) } })
    send({ source: win, data: { ...live, url: 1, results: [] } })
    expect(onLive.mock.calls.slice(0, 3)).toEqual([
      ['/x', [], null],
      ['/x', [], null],
      ['/x', ['a', 'b'], null],
    ])
    expect(onLive.mock.calls[3][1]).toHaveLength(1000)
    expect(onLive).toHaveBeenCalledTimes(4)
  })

  it.each([['text'], [1], [['a']], [null], [undefined]])('ignores a malformed request: %j', (request) => {
    const { win, send } = fakeWin()
    const onLive = vi.fn()
    connectTap(win, new ListingStore(), undefined, undefined, onLive)
    send({ source: win, data: { source: 'scalpel-trade-tap', kind: 'live', url: '/x', results: ['a'], request } })
    expect(onLive.mock.calls).toEqual([['/x', ['a'], null]])
  })

  it('asks the tap for a live socket on start, once it listens', () => {
    const { win, send } = fakeWin()
    const onLive = vi.fn()
    const sync = { source: 'scalpel-trade-tap', kind: 'sync' }
    const postMessage = win.postMessage as unknown as ReturnType<typeof vi.fn>
    postMessage.mockImplementation(() => {
      // Its own question comes back too, and is ignored.
      send({ source: win, data: sync })
      send({ source: win, data: { source: 'scalpel-trade-tap', kind: 'live', url: '/x', results: [] } })
    })
    connectTap(win, new ListingStore(), undefined, undefined, onLive)
    expect(postMessage.mock.calls).toEqual([[sync, 'https://www.pathofexile.com']])
    expect(onLive).toHaveBeenCalledOnce()
    // Nobody wants the answer.
    connectTap(win, new ListingStore())
    expect(postMessage).toHaveBeenCalledOnce()
  })

  it('passes search messages to onSearch and survives a throwing callback', () => {
    const { win, send } = fakeWin()
    const onSearch = vi.fn(() => {
      throw new Error('x')
    })
    connectTap(win, new ListingStore(), onSearch)
    const data = {
      source: 'scalpel-trade-tap',
      kind: 'search',
      url: 'u',
      request: { query: {} },
      response: { id: 'x', total: 1, result: [] },
    }
    send({ source: win, data })
    expect(onSearch).toHaveBeenCalledWith(data)
  })

  it('disconnect removes the listener', () => {
    const { win } = fakeWin()
    connectTap(win, new ListingStore())()
    expect(win.removeEventListener as unknown as ReturnType<typeof vi.fn>).toHaveBeenCalled()
  })
})
