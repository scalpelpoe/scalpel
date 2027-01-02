import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import poe2 from '../../test/fixtures/poe2/fetch-response.json'
import type { TierDataset } from '@shared/data/tiers/types'
import { LINK_PORT_NAME } from '../link/page'
import type { ModPools } from '../mod-pools/types'
import type { ModTiers } from '../mod-tiers/types'
import type { HistoryChange } from '../history/types'
import { createMemoryStorage } from '../storage/memory-kv'
import { createCorrections } from './corrections'
import { acceptLinkPort, createMessageHandler, type HandlerDeps, isLinkPort, type SenderLike } from './handler'
import { createModPools } from './mod-pools'
import { createModTiers } from './mod-tiers'
import { createUniqueRolls } from './unique-rolls'

const RUNTIME = 'ext-id'
const EXTENSION_URL = 'chrome-extension://ext-id/'
const TRADE_FRAME: SenderLike = {
  id: RUNTIME,
  url: 'https://pathofexile2.com/trade/search/poe2/Standard/abc',
  tab: { id: 7 },
  frameId: 0,
}

const dataset: TierDataset = {
  schemaVersion: 1,
  mods: [
    { n: 'Healthy', l: 5, g: 'Life', s: [['base_maximum_life', 10, 24]], t: '' },
    { n: 'Sanguine', l: 30, g: 'Life', s: [['base_maximum_life', 40, 54]], t: '' },
  ],
  pools: [{ Life: [0, 1] }],
  bases: { 'Diamond Ring': 0 },
}

const pools: ModPools = {
  schemaVersion: 1,
  ids: ['explicit.stat_1', 'explicit.stat_2'],
  unexplained: [],
  sets: [[0], []],
  bases: { 'Cobalt Jewel': ['jewel.base', 0, 1] },
  uniques: {},
  categories: {},
  unmatched: 0,
}
const modPools = { get: async () => pools }

const modTiers: ModTiers = {
  schemaVersion: 1,
  stats: ['stat_1'],
  ladders: [{ affix: 'p', tiers: [[1, 'Sanguine', 30, 40, 54, '40-54']] }],
  sets: [{ 0: [0] }],
  bases: { 'Iron Ring': ['accessory.ring', 0] },
  categories: {},
}

function setup(over: Partial<HandlerDeps> = {}) {
  const text = JSON.stringify(dataset)
  const hash = createHash('sha256').update(text).digest('hex')
  const fetchJson = vi.fn(async (u: string): Promise<unknown> => {
    if (u.includes('tier-manifest')) return { schemaVersion: 1, perGameHash: { poe1: hash, poe2: hash } }
    throw new Error('offline')
  })
  const fetchText = vi.fn(async () => text)
  const kv = createMemoryStorage().kv
  const base = { fetchJson, fetchText, kv, now: () => 1_000_000 }
  const executeScript = vi.fn(async () => undefined)
  const checkLink = vi.fn(async () => true)
  const isLinked = vi.fn(async () => false)
  const liveFinds = { add: vi.fn(async () => {}), drop: vi.fn(async () => {}), show: vi.fn(async () => {}) }
  const history = { apply: vi.fn(async (_c: HistoryChange) => {}) }
  const offline = createModPools({ ...base, blobs: null })
  const handle = createMessageHandler({
    runtimeId: RUNTIME,
    extensionUrl: EXTENSION_URL,
    checkLink,
    isLinked,
    scripting: { executeScript },
    tiers: { ...base, blobs: null },
    prices: base,
    selectors: { ...base, cache: kv },
    modPools: offline,
    modTiers: createModTiers({ ...base, blobs: null }),
    uniqueRolls: createUniqueRolls({ ...base, blobs: null }),
    corrections: createCorrections({ kv, pools: offline, now: base.now }),
    icons: { loadIcons: async () => ({ Headhunter: 'https://web.poecdn.com/hh.png' }) },
    liveFinds,
    history,
    ...over,
  })
  /** Sends one message; resolves with the reply, or 'no reply' when the handler declined. */
  const send = (message: unknown, sender: SenderLike) =>
    new Promise<unknown>((resolve) => {
      if (!handle(message, sender, resolve)) resolve('no reply')
    })
  return { send, executeScript, fetchJson, checkLink, isLinked, liveFinds, history }
}

const tierRequest = (listingId: string, statId: string) => ({
  type: 'tierContext',
  game: 'poe1',
  items: [
    {
      listingId,
      baseType: 'Diamond Ring',
      mods: [{ statId, affixName: 'Sanguine', tier: 'P1', ranges: [{ min: 40, max: 54 }], aggregated: false }],
    },
  ],
})

afterEach(() => {
  delete (Object.prototype as Record<string, unknown>).count
})

describe('background message handler', () => {
  it('answers a batch of icon lookups in order', async () => {
    const { send } = setup()
    const s = { game: 'poe2', slug: 'Old1', query: null }
    const searches = [
      { ...s, title: 'stuff' },
      { ...s, title: 'Headhunter' },
    ]
    expect(await send({ type: 'searchIcons', searches }, TRADE_FRAME)).toEqual([null, 'https://web.poecdn.com/hh.png'])
    expect(await send({ type: 'searchIcons', searches: [{ title: 1 }] }, TRADE_FRAME)).toBe('no reply')
  })

  it("makes a PoE2 item's copy text, for trade pages only", async () => {
    const { send } = setup()
    const [{ item }] = poe2.result
    const text = await send({ type: 'copyText', item }, TRADE_FRAME)
    expect(text).toMatch(/^Item Class: /)
    expect(text).toContain(item.typeLine)
    expect(await send({ type: 'copyText', item: { typeLine: 'Divine Orb', frameType: 5 } }, TRADE_FRAME)).toBeNull()
    expect(await send({ type: 'copyText', item: 'x' }, TRADE_FRAME)).toBe('no reply')
    expect(await send({ type: 'copyText', item }, { ...TRADE_FRAME, url: 'https://example.com/' })).toBe('no reply')
  })

  it('rebuilds a search from a bookmark title', async () => {
    const { send } = setup()
    expect(await send({ type: 'rebuildQuery', game: 'poe2', title: 'Headhunter' }, TRADE_FRAME)).toMatchObject({
      name: 'Headhunter',
    })
    expect(await send({ type: 'rebuildQuery', game: 'poe2', title: 'stuff' }, TRADE_FRAME)).toBeNull()
    expect(await send({ type: 'rebuildQuery', game: 'poe3', title: 'Headhunter' }, TRADE_FRAME)).toBe('no reply')
  })

  it('answers a trade frame', async () => {
    const { send, executeScript } = setup()
    expect(await send({ type: 'loadSidebar' }, TRADE_FRAME)).toEqual({ ok: true })
    expect(executeScript).toHaveBeenCalledWith({ target: { tabId: 7, frameIds: [0] }, files: ['sidebar.js'] })
    expect(await send(tierRequest('L1', 'explicit.stat_life'), TRADE_FRAME)).toEqual({
      L1: { 'explicit.stat_life': { count: 2 } },
    })
  })

  it('ignores every message from another extension', async () => {
    const { send, executeScript, fetchJson } = setup()
    const foreign = { ...TRADE_FRAME, id: 'someone-else' }
    for (const m of [{ type: 'loadSidebar' }, tierRequest('L1', 's'), { type: 'getSelectors' }])
      expect(await send(m, foreign)).toBe('no reply')
    expect(await send({ type: 'getRates', game: 'poe1', league: 'Standard' }, { ...foreign, id: undefined })).toBe(
      'no reply',
    )
    expect(executeScript).not.toHaveBeenCalled()
    expect(fetchJson).not.toHaveBeenCalled()
  })

  it('loadSidebar and tierContext need a sender frame on a trade origin', async () => {
    const { send, executeScript } = setup()
    for (const url of [undefined, 'https://example.com/trade', 'chrome-extension://ext-id/popup.html', 'junk']) {
      expect(await send({ type: 'loadSidebar' }, { ...TRADE_FRAME, url })).toBe('no reply')
      expect(await send(tierRequest('L1', 's'), { ...TRADE_FRAME, url })).toBe('no reply')
    }
    expect(executeScript).not.toHaveBeenCalled()
  })

  it('refuses a loadSidebar without a frame id instead of injecting into the top frame', async () => {
    const { send, executeScript } = setup()
    expect(await send({ type: 'loadSidebar' }, { ...TRADE_FRAME, frameId: undefined })).toMatchObject({ ok: false })
    expect(executeScript).not.toHaveBeenCalled()
  })

  it('a "__proto__" tierContext request cannot pollute Object.prototype (I2)', async () => {
    const { send } = setup()
    expect(await send(tierRequest('__proto__', 'count'), TRADE_FRAME)).toBe('no reply')
    expect(await send(tierRequest('L1', '__proto__'), TRADE_FRAME)).toBe('no reply')
    expect(({} as Record<string, unknown>).count).toBeUndefined()
  })

  it('linkStatus: the popup may start a connection, a trade page only hears how it is', async () => {
    const { send, checkLink, isLinked } = setup()
    const popup = { id: RUNTIME, url: `${EXTENSION_URL}popup.html` }
    expect(await send({ type: 'linkStatus' }, popup)).toBe(true)
    checkLink.mockRejectedValueOnce(new Error('no'))
    expect(await send({ type: 'linkStatus' }, popup)).toBe(false)
    checkLink.mockClear()
    expect(isLinked).not.toHaveBeenCalled()
    expect(await send({ type: 'linkStatus' }, TRADE_FRAME)).toBe(false)
    expect(isLinked).toHaveBeenCalledOnce()
    for (const url of ['https://example.com/trade', undefined, 'chrome-extension://ext-id2/popup.html'])
      expect(await send({ type: 'linkStatus' }, { id: RUNTIME, url })).toBe('no reply')
    expect(await send({ type: 'linkStatus' }, { ...popup, id: 'someone-else' })).toBe('no reply')
    expect(checkLink).not.toHaveBeenCalled()
  })

  it('answers itemMods only to a trade page, and only a well-formed request', async () => {
    const { send, fetchJson } = setup()
    const request = {
      type: 'itemMods',
      game: 'poe1',
      item: { name: null, type: 'Cobalt Jewel', category: null, rarity: null },
    }
    for (const url of [undefined, 'https://example.com/trade', `${EXTENSION_URL}popup.html`])
      expect(await send(request, { ...TRADE_FRAME, url })).toBe('no reply')
    expect(await send({ ...request, item: { type: 'Cobalt Jewel' } }, TRADE_FRAME)).toBe('no reply')
    expect(fetchJson).not.toHaveBeenCalled()
  })

  it('answers itemMods with unavailable when the download fails', async () => {
    const { send } = setup()
    const item = { name: null, type: 'Cobalt Jewel', category: null, rarity: null }
    expect(await send({ type: 'itemMods', game: 'poe1', item }, TRADE_FRAME)).toEqual({ status: 'unavailable' })
  })

  it('answers itemMods from the file', async () => {
    const { send } = setup({ modPools })
    const item = { name: null, type: 'Cobalt Jewel', category: null, rarity: null }
    const request = { type: 'itemMods', game: 'poe1', item }
    expect(await send(request, TRADE_FRAME)).toEqual({
      status: 'filtered',
      label: 'Cobalt Jewel',
      hide: ['explicit.stat_2'],
      keep: ['explicit.stat_1'],
      spare: 300,
    })
  })

  describe('statTiers', () => {
    const item = { name: null, type: 'Iron Ring', category: null, rarity: null }
    const request = { type: 'statTiers', game: 'poe1', statId: 'explicit.stat_1', item }

    it('is answered only to a trade page, and only a well-formed request', async () => {
      const { send, fetchJson } = setup()
      for (const url of [undefined, 'https://example.com/trade', `${EXTENSION_URL}popup.html`])
        expect(await send(request, { ...TRADE_FRAME, url })).toBe('no reply')
      expect(await send({ ...request, statId: 1 }, TRADE_FRAME)).toBe('no reply')
      expect(fetchJson).not.toHaveBeenCalled()
    })

    it('answers from the file', async () => {
      const { send } = setup({ modTiers: { get: async () => modTiers } })
      expect(await send(request, TRADE_FRAME)).toMatchObject({
        status: 'tiers',
        groups: [{ label: null, sections: [{ affix: 'prefix', tiers: [{ tier: 1, name: 'Sanguine' }] }] }],
      })
    })

    it('answers unavailable when the download fails, the load rejects or the file is broken inside', async () => {
      const broken = { ...modTiers, sets: [] }
      for (const over of [
        {},
        { modTiers: { get: () => Promise.reject(new Error('no')) } },
        { modTiers: { get: async () => broken } },
      ]) {
        const { send } = setup(over)
        expect(await send(request, TRADE_FRAME)).toEqual({ status: 'unavailable' })
      }
    })
  })

  describe('searchedTiers', () => {
    const stats = [{ statId: 'explicit.stat_1', min: [5], max: [] }]
    const request = { type: 'searchedTiers', game: 'poe1', stats, bases: ['Iron Ring'] }

    it('is answered only to a trade page, and only a well-formed request', async () => {
      const { send, fetchJson } = setup()
      for (const url of [undefined, 'https://example.com/trade', `${EXTENSION_URL}popup.html`])
        expect(await send(request, { ...TRADE_FRAME, url })).toBe('no reply')
      expect(await send({ ...request, bases: [1] }, TRADE_FRAME)).toBe('no reply')
      expect(fetchJson).not.toHaveBeenCalled()
    })

    it('answers from the file', async () => {
      const { send } = setup({ modTiers: { get: async () => modTiers } })
      const [, , , min] = modTiers.ladders[0].tiers[0]
      const reply = await send({ ...request, stats: [{ statId: 'explicit.stat_1', min: [min], max: [] }] }, TRADE_FRAME)
      expect(reply).toMatchObject({ 'Iron Ring': { 'explicit.stat_1': { limit: min, ladders: [{ wanted: 1 }] } } })
    })

    it('answers null when the download fails, the load rejects or the file is broken inside', async () => {
      for (const over of [
        {},
        { modTiers: { get: () => Promise.reject(new Error('no')) } },
        { modTiers: { get: async () => ({ ...modTiers, sets: [] }) } },
      ]) {
        const { send } = setup(over)
        expect(await send(request, TRADE_FRAME)).toBeNull()
      }
    })
  })

  describe('affixes', () => {
    const item = { name: null, type: 'Iron Ring', category: null, rarity: null }
    const request = { type: 'affixes', game: 'poe1', item }
    const withAffixes = { ...modTiers, affixes: { stats: ['stat_1'], byLeaf: { 'accessory.ring': { p: [0], s: [] } } } }

    it('is answered only to a trade page, and only a well-formed request', async () => {
      const { send, fetchJson } = setup()
      for (const url of [undefined, 'https://example.com/trade', `${EXTENSION_URL}popup.html`])
        expect(await send(request, { ...TRADE_FRAME, url })).toBe('no reply')
      expect(await send({ ...request, item: 'Iron Ring' }, TRADE_FRAME)).toBe('no reply')
      expect(fetchJson).not.toHaveBeenCalled()
    })

    it('answers from the file, and null when it can not', async () => {
      const ask = (get: () => Promise<unknown>) => setup({ modTiers: { get } as never }).send(request, TRADE_FRAME)
      expect(await ask(async () => withAffixes)).toEqual({ stat_1: 'p' })
      expect(await ask(async () => modTiers)).toBeNull()
      expect(await ask(async () => null)).toBeNull()
      expect(await ask(() => Promise.reject(new Error('no')))).toBeNull()
      expect(await ask(async () => ({ ...withAffixes, affixes: { stats: [] } }))).toBeNull()
    })
  })

  describe('with uniqueRolls', () => {
    const rolls = {
      schemaVersion: 1,
      stats: ['explicit.stat_1'],
      uniques: { Headhunter: { 0: [50, 60] as [number, number] } },
    }
    const ask = { type: 'uniqueRolls', game: 'poe1', name: 'Headhunter' }

    it('is answered only to a trade page, and only a well-formed request', async () => {
      const { send, fetchJson } = setup()
      for (const url of [undefined, 'https://example.com/trade', `${EXTENSION_URL}popup.html`])
        expect(await send(ask, { ...TRADE_FRAME, url })).toBe('no reply')
      expect(await send({ ...ask, name: null }, TRADE_FRAME)).toBe('no reply')
      expect(fetchJson).not.toHaveBeenCalled()
    })

    it('answers from the file', async () => {
      const { send } = setup({ uniqueRolls: { get: async () => rolls } })
      expect(await send(ask, TRADE_FRAME)).toEqual({
        status: 'rolls',
        rolls: { 'explicit.stat_1': { min: 50, max: 60, decimals: 0 } },
      })
    })

    it('answers unavailable when the download fails, the load rejects or the file is broken inside', async () => {
      const broken = { ...rolls, uniques: { Headhunter: { 0: null as never } } }
      for (const over of [
        {},
        { uniqueRolls: { get: () => Promise.reject(new Error('no')) } },
        { uniqueRolls: { get: async () => broken } },
      ]) {
        const { send } = setup(over)
        expect(await send(ask, TRADE_FRAME)).toEqual({ status: 'unavailable' })
      }
    })
  })

  describe('with corrections', () => {
    const item = { name: null, type: 'Cobalt Jewel', category: null, rarity: null }
    const ask = { type: 'itemMods', game: 'poe1', item }
    const learn = {
      type: 'itemModsLearn',
      game: 'poe1',
      league: 'Covens',
      category: null,
      records: [
        { id: 'x', name: null, type: 'Cobalt Jewel', rarity: 'rare', identified: true, ids: ['explicit.stat_2'] },
      ],
    }
    const learning = () =>
      setup({
        modPools,
        corrections: createCorrections({ kv: createMemoryStorage().kv, pools: modPools, now: () => 1 }),
      })

    it('shows what it learned from a listing', async () => {
      const { send } = learning()
      expect(await send(ask, TRADE_FRAME)).toMatchObject({ hide: ['explicit.stat_2'] })
      expect(await send(learn, TRADE_FRAME)).toEqual({
        learned: 1,
        mods: 1,
        hidden: [{ item: 'Cobalt Jewel', id: 'explicit.stat_2' }],
      })
      expect(await send(ask, TRADE_FRAME)).toMatchObject({ hide: [] })
    })

    it('learns only from a trade page, and only from a well-formed request', async () => {
      const { send } = learning()
      for (const url of [undefined, 'https://example.com/trade', `${EXTENSION_URL}popup.html`])
        expect(await send(learn, { ...TRADE_FRAME, url })).toBe('no reply')
      expect(await send(learn, { ...TRADE_FRAME, id: 'someone-else' })).toBe('no reply')
      expect(await send({ ...learn, records: null }, TRADE_FRAME)).toBe('no reply')
      expect(await send(ask, TRADE_FRAME)).toMatchObject({ hide: ['explicit.stat_2'] })
    })

    const broken = (get: () => Promise<never>) =>
      setup({ modPools, corrections: { get, learn: () => Promise.reject(new Error('no')) } })

    it('filters without the corrections when they fail', async () => {
      const { send } = broken(() => Promise.reject(new Error('no')))
      expect(await send(ask, TRADE_FRAME)).toMatchObject({ hide: ['explicit.stat_2'] })
      expect(await send(learn, TRADE_FRAME)).toBeNull()
    })

    it('filters without the corrections when they never come', async () => {
      vi.useFakeTimers()
      try {
        const { send } = broken(() => new Promise(() => {}))
        const reply = send(ask, TRADE_FRAME)
        await vi.advanceTimersByTimeAsync(2000)
        expect(await reply).toMatchObject({ hide: ['explicit.stat_2'] })
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('getSelectors answers with a table (bundled when the remote is unreachable)', async () => {
    const { send } = setup()
    const reply = (await send({ type: 'getSelectors' }, { id: RUNTIME })) as { schemaVersion: number }
    expect(reply.schemaVersion).toBe(1)
  })
})

describe('isLinkPort', () => {
  it('takes only our own link port from a trade-site page', () => {
    expect(isLinkPort({ name: LINK_PORT_NAME, sender: TRADE_FRAME }, RUNTIME)).toBe(true)
    expect(isLinkPort({ name: 'other', sender: TRADE_FRAME }, RUNTIME)).toBe(false)
    expect(isLinkPort({ name: LINK_PORT_NAME }, RUNTIME)).toBe(false)
    expect(isLinkPort({ name: LINK_PORT_NAME, sender: { ...TRADE_FRAME, id: 'someone-else' } }, RUNTIME)).toBe(false)
    expect(isLinkPort({ name: LINK_PORT_NAME, sender: { id: RUNTIME, url: EXTENSION_URL } }, RUNTIME)).toBe(false)
  })

  it('takes a page that loaded on the home page: Chrome keeps that URL after an in-page route to /trade', () => {
    const sender = { ...TRADE_FRAME, url: 'https://www.pathofexile2.com/' }
    expect(isLinkPort({ name: LINK_PORT_NAME, sender }, RUNTIME)).toBe(true)
  })
})

describe('acceptLinkPort', () => {
  const port = (sender: SenderLike, name = LINK_PORT_NAME) => ({ name, sender, disconnect: vi.fn() })

  it('hands a link port over', () => {
    const p = port(TRADE_FRAME)
    const add = vi.fn()
    acceptLinkPort(p, RUNTIME, add)
    expect(add).toHaveBeenCalledWith(p)
    expect(p.disconnect).not.toHaveBeenCalled()
  })

  it('closes a link port it refuses, so the page does not post into it forever', () => {
    const p = port({ ...TRADE_FRAME, url: 'https://example.com/' })
    const add = vi.fn()
    acceptLinkPort(p, RUNTIME, add)
    expect(add).not.toHaveBeenCalled()
    expect(p.disconnect).toHaveBeenCalledOnce()
  })

  it('leaves ports with other names alone', () => {
    const p = port(TRADE_FRAME, 'other')
    acceptLinkPort(p, RUNTIME, vi.fn())
    expect(p.disconnect).not.toHaveBeenCalled()
  })
})

describe('search history', () => {
  const clear = { type: 'historyClear' }

  it('answers when the change is saved, or why it is not', async () => {
    const { send, history } = setup()
    expect(await send(clear, TRADE_FRAME)).toEqual({ error: null })
    expect(history.apply).toHaveBeenCalledExactlyOnceWith(clear)
    history.apply.mockRejectedValueOnce(new Error('disk full'))
    expect(await send(clear, TRADE_FRAME)).toEqual({ error: 'disk full' })
  })

  it('takes changes only from our own script on a trade page', async () => {
    const { send, history } = setup()
    expect(await send(clear, { ...TRADE_FRAME, id: 'other' })).toBe('no reply')
    expect(await send(clear, { ...TRADE_FRAME, url: 'https://evil.example/trade' })).toBe('no reply')
    expect(await send({ type: 'historyRemove' }, TRADE_FRAME)).toBe('no reply')
    expect(history.apply).not.toHaveBeenCalled()
  })
})

describe('live finds', () => {
  const messages = [
    { type: 'liveFound', listings: [] },
    { type: 'liveDrop', id: null },
    { type: 'liveShow', id: 'a' },
  ]

  it('hands them over with the tab they come from, and answers nothing', async () => {
    const { send, liveFinds } = setup()
    for (const m of messages) expect(await send(m, TRADE_FRAME)).toBe('no reply')
    expect(liveFinds.add).toHaveBeenCalledExactlyOnceWith(messages[0], 7)
    expect(liveFinds.drop).toHaveBeenCalledExactlyOnceWith(null)
    expect(liveFinds.show).toHaveBeenCalledExactlyOnceWith('a')
  })

  it('takes them only from our own script on a trade page', async () => {
    const { send, liveFinds } = setup()
    for (const m of messages) {
      await send(m, { ...TRADE_FRAME, id: 'other' })
      await send(m, { ...TRADE_FRAME, url: 'https://evil.example/trade' })
    }
    for (const fn of Object.values(liveFinds)) expect(fn).not.toHaveBeenCalled()
  })

  it('ignores a drop without an id, which must not clear the list', async () => {
    const { send, liveFinds } = setup()
    await send({ type: 'liveDrop' }, TRADE_FRAME)
    expect(liveFinds.drop).not.toHaveBeenCalled()
  })
})
