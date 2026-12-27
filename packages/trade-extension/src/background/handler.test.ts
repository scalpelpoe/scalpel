import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TierDataset } from '@shared/data/tiers/types'
import { LINK_PORT_NAME } from '../link/page'
import { createMemoryStorage } from '../storage/memory-kv'
import { acceptLinkPort, createMessageHandler, isLinkPort, type SenderLike } from './handler'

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

function setup() {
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
  const handle = createMessageHandler({
    runtimeId: RUNTIME,
    extensionUrl: EXTENSION_URL,
    checkLink,
    isLinked,
    scripting: { executeScript },
    tiers: { ...base, blobs: null },
    prices: base,
    selectors: { ...base, cache: kv },
    icons: { loadIcons: async () => ({ Headhunter: 'https://web.poecdn.com/hh.png' }) },
  })
  /** Sends one message; resolves with the reply, or 'no reply' when the handler declined. */
  const send = (message: unknown, sender: SenderLike) =>
    new Promise<unknown>((resolve) => {
      if (!handle(message, sender, resolve)) resolve('no reply')
    })
  return { send, executeScript, fetchJson, checkLink, isLinked }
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
