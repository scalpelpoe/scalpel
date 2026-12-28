import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { toRecord } from '../mod-pools/listings'
import type { TradeLocation } from '../site/location'
import { TAP_SOURCE } from '../tap/messages'
import { startItemModsLearn } from './item-mods-learn'
import { tick } from './test-helpers'

const fixture: unknown[] = JSON.parse(
  readFileSync(new URL('../../test/fixtures/poe1/fetch-response.json', import.meta.url), 'utf8'),
).result

type Where = Pick<TradeLocation, 'game' | 'league' | 'basePath'>

/** The three sites as captured (test/fixtures/README.md): the page, and the calls it makes for a search. */
const SITES: Record<'poe1' | 'poe2' | 'legacy', { where: Where; search: string; fetch: string }> = {
  poe1: {
    where: { game: 'poe1', league: 'Covens', basePath: '/trade' },
    search: '/api/trade/search/Covens',
    fetch: '/api/trade/fetch/a,b?query=q1',
  },
  poe2: {
    where: { game: 'poe2', league: 'Conquerors of Wraeclast', basePath: '/trade' },
    search: '/api/trade/search/poe2/Conquerors%20of%20Wraeclast',
    fetch: '/api/trade/fetch/a,b?query=q1&realm=poe2',
  },
  legacy: {
    where: { game: 'poe2', league: 'Standard', basePath: '/trade2' },
    search: '/api/trade2/search/poe2/Standard',
    fetch: '/api/trade2/fetch/a,b?query=q1&realm=poe2',
  },
}

const listing = (rarity = 'Rare') => ({ id: 'x', item: { baseType: 'Iron Ring', rarity } })
const searched = (option: unknown, disabled?: boolean) => ({
  filters: { type_filters: { filters: { category: { option } }, disabled } },
})

let active: boolean
let where: Where | null
let send: ReturnType<typeof vi.fn<(m: unknown) => Promise<unknown>>>
let learned: ReturnType<typeof vi.fn<() => void>>
let log: MockInstance<Console['info']>
let listener: ((e: unknown) => void) | undefined
let stop: () => void

const win = {
  addEventListener: (_: string, h: (e: unknown) => void) => (listener = h),
  removeEventListener: () => (listener = undefined),
} as unknown as Window

/** The tap speaking. */
const post = (data: object, source: unknown = win) =>
  listener?.({ source, data: { source: TAP_SOURCE, kind: 'fetch', url: SITES.poe1.fetch, ...data } })
const results = (result: unknown = [listing()], url = SITES.poe1.fetch) => post({ url, response: { result } })
/** The site's own search. */
const search = (url = SITES.poe1.search, query: unknown = searched('accessory.ring'), id: unknown = 'q1') =>
  post({ kind: 'search', url, request: { query }, response: { id, total: 1, result: ['a'] } })
const sent = () => send.mock.calls.at(-1)?.[0]

beforeEach(() => {
  active = true
  where = SITES.poe1.where
  send = vi.fn(async (): Promise<unknown> => ({ learned: 0, mods: 0, hidden: [] }))
  learned = vi.fn()
  log = vi.spyOn(console, 'info').mockImplementation(() => {})
  stop = startItemModsLearn(win, { active: () => active, where: () => where, send, learned })
})
afterEach(() => {
  stop()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('what it sends', () => {
  it('sends the records of a fetch with the game, league and searched category', () => {
    search()
    results(fixture)
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: 'itemModsLearn',
      game: 'poe1',
      league: 'Covens',
      category: 'accessory.ring',
      records: fixture.map(toRecord),
    })
  })

  it.each(Object.entries(SITES))('reads the calls of the %s site', (_, site) => {
    where = site.where
    search(site.search)
    results([listing()], site.fetch)
    expect(sent()).toMatchObject({ game: site.where.game, league: site.where.league, category: 'accessory.ring' })
  })

  it('keeps the league and category of the search when the page has moved on', () => {
    search('/api/trade/search/Standard')
    where = { ...SITES.poe1.where, league: 'Covens' }
    results()
    expect(sent()).toMatchObject({ league: 'Standard', category: 'accessory.ring' })
  })

  it('drops results that are not of the last search', () => {
    search()
    search(SITES.poe1.search, searched('jewel'), 'q2')
    results()
    results([listing()], '/api/trade/fetch/a')
    expect(send).not.toHaveBeenCalled()
    results([listing()], '/api/trade/fetch/a?query=q2')
    expect(sent()).toMatchObject({ category: 'jewel' })
  })

  it('takes the league from the page, and no category, when it has seen no search', () => {
    results()
    expect(sent()).toMatchObject({ league: 'Covens', category: null })
  })

  it('has the search also when it was made while inactive', () => {
    active = false
    search()
    active = true
    results()
    expect(sent()).toMatchObject({ category: 'accessory.ring' })
  })

  it.each([
    '/api/trade/search',
    '/api/trade/search/poe2',
    '/api/trade/search/Standard/H4sIabc',
    '/api/trade/search/%E0%A4%A',
    5,
  ])('drops the results of a search whose league it cannot read: %s', (url) => {
    post({ kind: 'search', url, request: { query: null }, response: { id: 'q1' } })
    results()
    expect(send).not.toHaveBeenCalled()
  })

  it('takes no search from a message from elsewhere or without an id', () => {
    post({ kind: 'search', url: SITES.poe1.search, response: { id: 'q2' } }, {})
    search(SITES.poe1.search, null, 5)
    post({ kind: 'search', url: SITES.poe1.search, response: null })
    results()
    expect(sent()).toMatchObject({ category: null })
  })

  it.each<[string, unknown]>([
    ['no query', null],
    ['no category', { filters: {} }],
    ['an unticked group', searched('accessory.ring', true)],
    ['a category that is no string', searched(5)],
    ['a category of absurd length', searched('x'.repeat(500))],
  ])('sends no category for %s', (_, query) => {
    search(SITES.poe1.search, query)
    results()
    expect(sent()).toMatchObject({ category: null })
  })

  it('leaves out what has no mods, and sends at most 100 records', () => {
    results([null, { id: 'gem', item: { baseType: 'Arc' } }, ...Array.from({ length: 200 }, () => listing())])
    expect(sent()).toMatchObject({ records: Array(98).fill(toRecord(listing())) })
  })

  it('sends nothing while inactive, off the trade pages or without a record', () => {
    active = false
    results()
    active = true
    where = null
    results()
    where = SITES.poe1.where
    results([])
    results([null])
    results('x')
    post({ response: null })
    expect(send).not.toHaveBeenCalled()
  })

  it("sends nothing for another game's results", () => {
    results([listing()], SITES.legacy.fetch)
    where = SITES.legacy.where
    results([listing()], SITES.poe1.fetch)
    post({ url: 5, response: { result: [listing()] } })
    expect(send).not.toHaveBeenCalled()
  })

  it('sends nothing for a message from elsewhere or of another kind', () => {
    const response = { result: [listing()] }
    post({ response }, {})
    post({ response, source: 'else' })
    post({ response, kind: 'live' })
    listener?.({ source: win, data: null })
    expect(send).not.toHaveBeenCalled()
  })

  it('stops', () => {
    stop()
    results()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('the answer', () => {
  it('refreshes after a new correction only', async () => {
    send.mockResolvedValueOnce({ learned: 0, mods: 3, hidden: [] })
    results()
    await tick()
    expect(learned).not.toHaveBeenCalled()
    send.mockResolvedValueOnce({ learned: 1, mods: 3, hidden: [] })
    results()
    await tick()
    expect(learned).toHaveBeenCalledOnce()
  })

  it('does not refresh once stopped', async () => {
    send.mockResolvedValueOnce({ learned: 1, mods: 1, hidden: [] })
    results()
    stop()
    await tick()
    expect(learned).not.toHaveBeenCalled()
  })

  it.each<[string, () => Promise<unknown>]>([
    ['a send that rejects', () => Promise.reject(new Error('no background'))],
    [
      'a send that throws',
      () => {
        throw new Error('Extension context invalidated.')
      },
    ],
    ['no reply', async () => null],
    ['an odd reply', async () => ({ learned: '1' })],
  ])('%s does nothing', async (_, answer) => {
    send.mockImplementationOnce(answer)
    expect(() => results()).not.toThrow()
    await tick()
    expect(learned).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })

  it('prints a line per batch in a dev build, then a line per hidden stat', async () => {
    send.mockResolvedValueOnce({ learned: 0, mods: 7, hidden: [] })
    results()
    await tick()
    send.mockResolvedValueOnce({ learned: 1, mods: 5, hidden: [{ item: 'Iron Ring', id: 'explicit.stat_1' }] })
    results([listing(), listing()])
    await tick()
    expect(log.mock.calls).toEqual([
      ['[item-mods] 1 items, 7 mods, 0 hidden (all: 7, 0)'],
      ['[item-mods] 2 items, 5 mods, 1 hidden (all: 12, 1)'],
      ['[item-mods] hidden on Iron Ring: explicit.stat_1'],
    ])
  })

  it('prints nothing in a production build', async () => {
    vi.stubEnv('DEV', false)
    send.mockResolvedValueOnce({ learned: 1, mods: 5, hidden: [{ item: 'Iron Ring', id: 'explicit.stat_1' }] })
    results()
    await tick()
    expect(learned).toHaveBeenCalledOnce()
    expect(log).not.toHaveBeenCalled()
  })
})
