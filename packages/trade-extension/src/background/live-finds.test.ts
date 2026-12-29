import type { LiveListing } from '@shared/trade-link/protocol'
import { describe, expect, it, vi } from 'vitest'
import { LIVE_FINDS_CAP, type LiveFind, type LiveFoundMessage } from '../live-finds/types'
import { createMemoryStorage } from '../storage/memory-kv'
import { createLiveFinds } from './live-finds'

const URL_ABC = 'https://pathofexile2.com/trade/search/poe2/Standard/abc'

const listing = (id: string, over: Partial<LiveListing> = {}): LiveListing => ({
  id,
  name: 'Doom Band',
  baseType: 'Ruby Ring',
  rarity: 'Rare',
  art: 'https://web.poecdn.com/ring.png',
  ilvl: 80,
  corrupted: false,
  matched: [{ text: '+41 to Life', kind: 'explicit' }],
  price: { amount: 5, currency: 'divine' },
  seller: { account: 'SellerOne', character: 'Char' },
  instant: false,
  indexed: null,
  ...over,
})

const found = (ids: string[], over: Partial<LiveFoundMessage> = {}): LiveFoundMessage => ({
  type: 'liveFound',
  game: 'poe2',
  league: 'Standard',
  slug: 'abc',
  url: `${URL_ABC}/live`,
  listings: ids.map((id) => listing(id)),
  ...over,
})

function setup(open: Record<number, string> = {}) {
  const { kv, data } = createMemoryStorage()
  const tabs = {
    get: vi.fn(async (id: number): Promise<{ url: string; status?: string }> => {
      if (!(id in open)) throw new Error(`No tab with id: ${id}`)
      return { url: open[id] }
    }),
    update: vi.fn(async () => ({ windowId: 3 })),
    create: vi.fn(async ({ url }: { url: string }) => {
      open[99] = url
      return { id: 99 }
    }),
    sendMessage: vi.fn(async () => undefined),
  }
  const focusWindow = vi.fn(async () => {})
  const live = createLiveFinds({ kv, tabs, focusWindow, now: () => Date.parse('2026-12-29T12:00:00Z') })
  const stored = () => (data.get('liveFinds') ?? []) as LiveFind[]
  return { live, tabs, focusWindow, stored, ids: () => stored().map((f) => f.id) }
}

describe('live finds', () => {
  it('keeps what the list shows, and not the seller', async () => {
    const { live, stored } = setup()
    await live.add(found(['a']), 7)
    expect(stored()).toEqual([
      {
        id: 'a',
        name: 'Doom Band',
        baseType: 'Ruby Ring',
        rarity: 'Rare',
        art: 'https://web.poecdn.com/ring.png',
        corrupted: false,
        matched: [{ text: '+41 to Life', kind: 'explicit' }],
        price: { amount: 5, currency: 'divine' },
        game: 'poe2',
        url: URL_ABC,
        tabId: 7,
        foundAt: '2026-12-29T12:00:00.000Z',
      },
    ])
  })

  it('loses nothing when two tabs find something at the same moment, newest first', async () => {
    const { live, ids } = setup()
    await Promise.all([
      live.add(found(['a']), 1),
      live.add(found(['b'], { slug: 'xyz', url: URL_ABC.replace('abc', 'xyz') }), 2),
    ])
    expect(ids()).toEqual(['b', 'a'])
  })

  it('has a listing once, with its last price', async () => {
    const { live, stored, ids } = setup()
    await live.add(found(['a']), 1)
    await live.add(found(['b']), 1)
    await live.add(found([], { listings: [listing('a', { price: { amount: 2, currency: 'divine' } })] }), 1)
    expect(ids()).toEqual(['a', 'b'])
    expect(stored()[0].price?.amount).toBe(2)
  })

  it('keeps the newest ones', async () => {
    const { live, ids } = setup()
    for (let i = 0; i < LIVE_FINDS_CAP + 5; i++) await live.add(found([`l${i}`]), 1)
    expect(ids()).toHaveLength(LIVE_FINDS_CAP)
    expect(ids()[0]).toBe(`l${LIVE_FINDS_CAP + 4}`)
  })

  it('takes nothing from a broken message', async () => {
    const { live, stored } = setup()
    await live.add({ type: 'liveFound' } as LiveFoundMessage, 1)
    await live.add(found(['a'], { slug: '../x' }), 1)
    await live.add(found([], { listings: [{} as LiveListing] }), 1)
    await live.add(found(['a'], { url: 'https://evil.example/trade/search/poe2/Standard/abc' }), 1)
    await live.add(found(['a'], { url: 'javascript:alert(1)' }), 1)
    expect(stored()).toEqual([])
  })

  it('drops one, or all', async () => {
    const { live, ids } = setup()
    await live.add(found(['a', 'b', 'c']), 1)
    await live.drop('b')
    expect(ids()).toEqual(['a', 'c'])
    await live.drop(null)
    expect(ids()).toEqual([])
  })

  it('shows a listing in the tab that found it', async () => {
    const { live, tabs, focusWindow } = setup({ 7: `${URL_ABC}/live` })
    await live.add(found(['a']), 7)
    await live.show('a')
    expect(tabs.update).toHaveBeenCalledWith(7, { active: true })
    expect(focusWindow).toHaveBeenCalledWith(3)
    expect(tabs.sendMessage).toHaveBeenCalledWith(7, { type: 'showListing', id: 'a' })
    expect(tabs.create).not.toHaveBeenCalled()
  })

  it.each([
    ['is closed', {}],
    ['shows another search', { 7: 'https://pathofexile2.com/trade/search/poe2/Standard/zzz' }],
    ['left the trade site', { 7: 'https://pathofexile2.com/forum' }],
  ])('opens the search in a new tab when that tab %s', async (_name, open: Record<number, string>) => {
    const { live, tabs } = setup(open)
    await live.add(found(['a']), 7)
    await live.show('a')
    expect(tabs.update).not.toHaveBeenCalled()
    expect(tabs.create).toHaveBeenCalledExactlyOnceWith({ url: URL_ABC })
  })

  it.each([
    'https://www.pathofexile.com/trade2/search/poe2/Standard/abc',
    'https://www.pathofexile.com/trade/search/xbox/Standard/abc',
  ])('stays on the site and realm of the search: %s', async (url) => {
    // The same search on the PC market, in a tab that took over the id.
    const { live, tabs } = setup({ 7: 'https://www.pathofexile.com/trade/search/Standard/abc' })
    await live.add(found(['a'], { game: url.includes('trade2') ? 'poe2' : 'poe1', url: `${url}/live` }), 7)
    await live.show('a')
    expect(tabs.update).not.toHaveBeenCalled()
    expect(tabs.create).toHaveBeenCalledExactlyOnceWith({ url })
  })

  it('opens one tab for all finds of a closed one, also while it loads or when the site refused the search', async () => {
    const open: Record<number, string> = {}
    const { live, tabs, stored } = setup(open)
    await live.add(found(['a', 'b', 'c']), 7)
    await live.add(found(['d']), 8)
    await Promise.all([live.show('a'), live.show('b')])
    expect(tabs.create).toHaveBeenCalledOnce()
    expect(tabs.update).toHaveBeenCalledExactlyOnceWith(99, { active: true })
    expect(stored().map((f) => [f.id, f.tabId])).toEqual([
      ['d', 8],
      ['a', 99],
      ['b', 99],
      ['c', 99],
    ])
    open[99] = 'about:blank'
    tabs.get.mockResolvedValueOnce({ url: open[99], status: 'loading' })
    await live.show('c')
    open[99] = 'https://pathofexile2.com/trade/search/poe2/Standard'
    await live.show('c')
    expect(tabs.create).toHaveBeenCalledOnce()
    // The user went on with another search there.
    open[99] = 'https://pathofexile2.com/trade/search/poe2/Standard/zzz'
    await live.show('c')
    expect(tabs.create).toHaveBeenCalledTimes(2)
  })

  it('opens no second tab when the page of the right one does not answer', async () => {
    const { live, tabs } = setup({ 7: `${URL_ABC}/live` })
    tabs.sendMessage.mockRejectedValue(new Error('Receiving end does not exist'))
    await live.add(found(['a']), 7)
    await live.show('a')
    expect(tabs.create).not.toHaveBeenCalled()
  })

  it('does nothing for a find that is off the list', async () => {
    const { live, tabs } = setup()
    await live.show('gone')
    expect(tabs.create).not.toHaveBeenCalled()
  })
})
