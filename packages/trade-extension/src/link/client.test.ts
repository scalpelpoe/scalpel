import { type Handoff, LINK_PING_MS, LINK_PORTS, LINK_VERSION, type LiveListing } from '@shared/trade-link/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryStorage } from '../storage/memory-kv'
import { createClientIdReader, createLinkClient, type LinkClientDeps, type PagePort, type SocketLike } from './client'

const WELCOME = JSON.stringify({ type: 'welcome', app: 'scalpel', v: LINK_VERSION, version: '1.0.0' })
const OPEN_URL = 'https://www.pathofexile2.com/trade/search/Dawn/abc'

class FakeSocket implements SocketLike {
  sent: Array<Record<string, unknown>> = []
  closed = false
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  constructor(readonly url: string) {}
  send(s: string) {
    this.sent.push(JSON.parse(s))
  }
  close() {
    this.closed = true
  }
  types = () => this.sent.map((m) => m.type)
}

function fakePage() {
  let message: (m: unknown) => void = () => {}
  let disconnect: () => void = () => {}
  const posted: unknown[] = []
  const port: PagePort = {
    postMessage: (m) => posted.push(m),
    onMessage: (cb) => {
      message = cb
    },
    onDisconnect: (cb) => {
      disconnect = cb
    },
    disconnect: () => {},
  }
  return {
    port,
    posted,
    wake: (url = OPEN_URL, firstUrl = url, served = false) => message({ type: 'wake', url, firstUrl, served }),
    message: (m: unknown) => message(m),
    leave: () => disconnect(),
  }
}

const flush = () => vi.advanceTimersByTimeAsync(0)

function setup(over: Partial<LinkClientDeps> = {}) {
  const sockets: FakeSocket[] = []
  const deps = {
    openSocket: vi.fn((url: string): SocketLike => {
      const s = new FakeSocket(url)
      sockets.push(s)
      return s
    }),
    clientId: vi.fn(async () => 'client-1'),
    version: '0.1.0',
    openUrl: vi.fn(async () => true),
  }
  const client = createLinkClient({ ...deps, ...over })
  const last = () => sockets[sockets.length - 1]
  const welcome = async (s = last()) => {
    s.onmessage?.({ data: WELCOME })
    await flush()
    return s
  }
  /** One page open and linked. */
  const linked = async () => {
    const page = fakePage()
    client.addPage(page.port)
    return { page, socket: await welcome() }
  }
  return { client, deps, sockets, last, welcome, linked }
}

/** Every port refuses. */
async function refuseAll(sockets: FakeSocket[]) {
  for (let i = 0; i < LINK_PORTS.length; i++) {
    sockets[sockets.length - 1].onclose?.()
    await flush()
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('link client: in Firefox', () => {
  it('opens no socket until the user allows it', async () => {
    let ok = false
    const { client, sockets, welcome } = setup({ allowed: async () => ok })
    client.addPage(fakePage().port)
    await flush()
    expect(await client.checkConnected()).toBe(false)
    expect(sockets).toHaveLength(0)
    ok = true
    const check = client.checkConnected()
    await flush()
    await welcome()
    expect(await check).toBe(true)
  })

  it('a check that fails counts as no', async () => {
    const { client, sockets } = setup({ allowed: () => Promise.reject(new Error('gone')) })
    expect(await client.checkConnected()).toBe(false)
    expect(sockets).toHaveLength(0)
  })

  it('an OK taken back while Scalpel asks its question: no hello', async () => {
    let ok = true
    const { client, last, welcome } = setup({ allowed: async () => ok })
    client.addPage(fakePage().port)
    await flush()
    ok = false
    const first = await welcome(last())
    expect(first.sent).toEqual([])
    expect(first.closed).toBe(true)
  })

  it('close() drops the link', async () => {
    const { client, linked } = setup()
    const { socket } = await linked()
    client.close()
    expect(socket.closed).toBe(true)
  })

  it('waits as long as welcomeMs for the user to answer Scalpel', async () => {
    const { client, sockets, welcome } = setup({ welcomeMs: 25_000 })
    client.addPage(fakePage().port)
    await vi.advanceTimersByTimeAsync(24_000)
    expect(sockets).toHaveLength(1)
    expect((await welcome()).types()).toEqual(['hello'])
  })

  it('keeps the background awake with every ping', async () => {
    const keepAlive = vi.fn()
    const { linked } = setup({ keepAlive })
    await linked()
    await vi.advanceTimersByTimeAsync(LINK_PING_MS * 2)
    expect(keepAlive).toHaveBeenCalledTimes(2)
  })
})

describe('link client: connecting', () => {
  it('connects when the first trade page opens and says hello', async () => {
    const { linked, sockets } = setup()
    const { socket } = await linked()
    expect(sockets).toHaveLength(1)
    expect(socket.url).toBe(`ws://127.0.0.1:${LINK_PORTS[0]}`)
    expect(socket.sent).toEqual([{ type: 'hello', v: LINK_VERSION, clientId: 'client-1', version: '0.1.0' }])
  })

  it('never sends anything to a server that does not say welcome', async () => {
    const { client, sockets } = setup()
    client.addPage(fakePage().port)
    for (const data of ['{"hi":1}', 'junk', new Uint8Array(3), JSON.stringify({ type: 'open', id: 1, url: OPEN_URL })])
      sockets[0].onmessage?.({ data })
    await vi.advanceTimersByTimeAsync(1499)
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(sockets[0].sent).toEqual([])
    expect(sockets[0].closed).toBe(true)
    expect(sockets[1].url).toBe(`ws://127.0.0.1:${LINK_PORTS[1]}`)
  })

  it('a wake during an attempt does nothing, even after 5 s', async () => {
    const { client, sockets } = setup()
    const page = fakePage()
    client.addPage(page.port)
    await vi.advanceTimersByTimeAsync(5500)
    expect(sockets).toHaveLength(4)
    page.wake()
    await flush()
    expect(sockets).toHaveLength(4)
  })

  it('a late welcome from a port it gave up on changes nothing', async () => {
    const { client, sockets, welcome } = setup()
    client.addPage(fakePage().port)
    const late = sockets[0].onmessage
    await vi.advanceTimersByTimeAsync(1500)
    late?.({ data: WELCOME })
    await flush()
    expect(sockets[0].sent).toEqual([])
    await welcome(sockets[1])
    expect(sockets[1].types()).toEqual(['hello'])
  })

  it('reconnects on wake after Scalpel restarts', async () => {
    const { linked, sockets, welcome } = setup()
    const { page, socket } = await linked()
    const lateClose = socket.onclose
    socket.onclose?.()
    page.wake()
    await vi.advanceTimersByTimeAsync(4999)
    page.wake()
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    page.message({ type: 'other' })
    page.message(null)
    expect(sockets).toHaveLength(1)
    page.wake()
    expect(sockets).toHaveLength(2)
    await welcome()
    lateClose?.()
    await vi.advanceTimersByTimeAsync(LINK_PING_MS)
    expect(sockets[1].types()).toEqual(['hello', 'ping'])
  })

  it('sets no timer while disconnected', async () => {
    const { client, sockets, linked } = setup()
    const page = fakePage()
    client.addPage(page.port)
    await refuseAll(sockets)
    expect(sockets).toHaveLength(LINK_PORTS.length)
    expect(vi.getTimerCount()).toBe(0)
    page.leave()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(5000)
    const { socket } = await linked()
    expect(vi.getTimerCount()).toBe(1)
    socket.onclose?.()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('link client: staying connected', () => {
  it('pings on schedule', async () => {
    const { linked } = setup()
    const { socket } = await linked()
    await vi.advanceTimersByTimeAsync(LINK_PING_MS * 2)
    expect(socket.types()).toEqual(['hello', 'ping', 'ping'])
  })

  it('closes 5 s after the last page goes, and stays open across a refresh', async () => {
    const { client, linked, sockets } = setup()
    const { page, socket } = await linked()
    const second = fakePage()
    client.addPage(second.port)
    page.leave()
    await vi.advanceTimersByTimeAsync(6000)
    expect(socket.closed).toBe(false)

    second.leave()
    await vi.advanceTimersByTimeAsync(3000)
    const refreshed = fakePage()
    client.addPage(refreshed.port)
    await vi.advanceTimersByTimeAsync(6000)
    expect(socket.closed).toBe(false)
    expect(sockets).toHaveLength(1)

    refreshed.leave()
    await vi.advanceTimersByTimeAsync(4999)
    expect(socket.closed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(socket.closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('open: opens the URL and answers opened', async () => {
    const { linked, deps } = setup()
    const { socket } = await linked()
    const ask = (id: number) => socket.onmessage?.({ data: JSON.stringify({ type: 'open', id, url: OPEN_URL }) })
    ask(1)
    await flush()
    deps.openUrl.mockResolvedValueOnce(false)
    ask(2)
    await flush()
    deps.openUrl.mockRejectedValueOnce(new Error('no'))
    ask(3)
    await flush()
    expect(deps.openUrl).toHaveBeenCalledWith(OPEN_URL)
    expect(socket.sent.slice(1)).toEqual([
      { type: 'opened', id: 1, ok: true },
      { type: 'opened', id: 2, ok: false },
      { type: 'opened', id: 3, ok: false },
    ])
  })

  it('ignores malformed and unknown frames', async () => {
    const { linked, deps } = setup()
    const { socket } = await linked()
    for (const data of ['junk', '{"type":"open"}', '{"type":"new"}', null]) socket.onmessage?.({ data })
    await flush()
    expect(deps.openUrl).not.toHaveBeenCalled()
    expect(socket.closed).toBe(false)
  })
})

describe('link client: handoffs', () => {
  const handoff = (slug: string, game: Handoff['game'] = 'poe2'): Handoff => ({
    game,
    slug,
    name: 'Doom Loop',
    baseType: 'Ruby Ring',
    rarity: 'Rare',
    filters: [{ text: '+80 to maximum Life', min: 80, max: null, learned: false }],
  })
  const say = (socket: FakeSocket, h: Handoff) =>
    socket.onmessage?.({ data: JSON.stringify({ type: 'handoff', handoff: h }) })
  const delivered = (h: Handoff) => ({ type: 'handoff', handoff: h })

  it('gives a page the handoff for its search', async () => {
    const { linked, client } = setup()
    const { page, socket } = await linked()
    page.wake()
    say(socket, handoff('abc'))
    expect(page.posted).toEqual([delivered(handoff('abc'))])
    // Once: a later focus doesn't bring it back.
    page.wake()
    expect(page.posted).toHaveLength(1)

    // One that lands before the page says where it is waits for the page.
    say(socket, handoff('def'))
    const late = fakePage()
    client.addPage(late.port)
    late.wake('https://www.pathofexile2.com/trade/search/Dawn/def/live')
    expect(late.posted).toEqual([delivered(handoff('def'))])
  })

  it('ignores one for another search', async () => {
    const { linked } = setup()
    const { page, socket } = await linked()
    page.wake()
    say(socket, handoff('other'))
    say(socket, handoff('abc', 'poe1'))
    page.wake()
    expect(page.posted).toEqual([])
  })

  it('matches on the first URL', async () => {
    const { linked } = setup()
    const { page, socket } = await linked()
    say(socket, handoff('abc'))
    page.wake('https://www.pathofexile2.com/trade/search/Dawn', OPEN_URL)
    expect(page.posted).toEqual([delivered(handoff('abc'))])
  })

  it('keeps the newest five, each for two minutes, and a newer one for the same search replaces it', async () => {
    const { linked, client } = setup()
    const { socket } = await linked()
    for (const slug of ['s1', 's2', 's3', 's4', 's5', 's6']) say(socket, handoff(slug))
    say(socket, { ...handoff('s6'), name: 'Newer' })
    /** A tab that loads at this search. */
    const open = (slug: string) => {
      const p = fakePage()
      client.addPage(p.port)
      p.wake(`https://www.pathofexile2.com/trade/search/Dawn/${slug}`)
      return p.posted
    }
    expect(open('s1')).toEqual([])
    expect(open('s6')).toEqual([delivered({ ...handoff('s6'), name: 'Newer' })])
    expect(open('s6')).toEqual([])
    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(open('s2')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(open('s3')).toEqual([])
  })

  it('waits for the tab Scalpel opens, not one already on that search', async () => {
    const { linked, client } = setup()
    const { page, socket } = await linked()
    // One tab moved to the search in the page, another already had a card for it.
    page.wake(OPEN_URL, 'https://www.pathofexile2.com/trade/search/Dawn/elsewhere')
    say(socket, handoff('abc'))
    const served = fakePage()
    client.addPage(served.port)
    served.wake()
    say(socket, handoff('abc'))
    expect(page.posted).toEqual([])
    expect(served.posted).toEqual([delivered(handoff('abc'))])
    page.wake(OPEN_URL, 'https://www.pathofexile2.com/trade/search/Dawn/elsewhere')
    served.wake()
    expect(page.posted).toEqual([])
    expect(served.posted).toHaveLength(1)

    const opened = fakePage()
    client.addPage(opened.port)
    opened.wake()
    expect(opened.posted).toEqual([delivered(handoff('abc'))])

    // Nobody comes: it's gone after two minutes, as on Scalpel's side.
    say(socket, handoff('abc'))
    await vi.advanceTimersByTimeAsync(2 * 60_000 + 1)
    const late = fakePage()
    client.addPage(late.port)
    late.wake()
    expect(late.posted).toEqual([])
  })

  it('skips a page that says it already had a card, even on a new port', async () => {
    const { linked, client } = setup()
    const { page, socket } = await linked()
    // Back from the back/forward cache, or a new worker: a fresh port, but the page remembers.
    page.wake(OPEN_URL, OPEN_URL, true)
    say(socket, handoff('abc'))
    expect(page.posted).toEqual([])
    const opened = fakePage()
    client.addPage(opened.port)
    opened.wake()
    expect(opened.posted).toEqual([delivered(handoff('abc'))])
  })

  it('gives a handoff to the newest matching page first', async () => {
    const { linked, client } = setup()
    const { page, socket } = await linked()
    page.wake()
    const newer = fakePage()
    client.addPage(newer.port)
    newer.wake()
    say(socket, handoff('abc'))
    expect(newer.posted).toEqual([delivered(handoff('abc'))])
    expect(page.posted).toEqual([])
  })

  it('ignores a malformed handoff and a wake without a URL', async () => {
    const { linked } = setup()
    const { page, socket } = await linked()
    socket.onmessage?.({ data: JSON.stringify({ type: 'handoff', handoff: { game: 'poe2', slug: 'a b' } }) })
    page.message({ type: 'wake' })
    say(socket, handoff('abc'))
    expect(page.posted).toEqual([])
    expect(socket.closed).toBe(false)
  })
})

describe('link client: live results', () => {
  const hit = (id: string, over: Partial<LiveListing> = {}): LiveListing => ({
    id,
    name: 'Doom Loop',
    baseType: 'Ruby Ring',
    rarity: 'Rare',
    art: null,
    ilvl: 80,
    corrupted: false,
    matched: [],
    price: { amount: 1, currency: 'divine' },
    seller: { account: 'acc', character: null },
    instant: true,
    indexed: null,
    ...over,
  })
  const live = (ids: string[], over: Record<string, unknown> = {}) => ({
    type: 'live',
    game: 'poe2',
    league: 'Dawn',
    slug: 'abc',
    listings: ids.map((id) => hit(id)),
    ...over,
  })
  const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `n${from + i}`)
  /** Every live frame, as its slug, listing ids and `more`. */
  const frames = (s: FakeSocket) =>
    s.sent
      .filter((m) => m.type === 'live')
      .map((m) => ({ slug: m.slug, ids: (m.listings as LiveListing[]).map((l) => l.id), more: m.more }))

  it("forwards a page's live listings once linked, coalesced", async () => {
    const { linked } = setup()
    const { page, socket } = await linked()
    page.message(live(['a', 'b'], { league: 'Old' }))
    await vi.advanceTimersByTimeAsync(200)
    page.message(live(['c', 'd']))
    await vi.advanceTimersByTimeAsync(49)
    expect(frames(socket)).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(frames(socket)).toEqual([{ slug: 'abc', ids: ['c', 'd', 'a', 'b'], more: 0 }])
    expect(socket.sent[socket.sent.length - 1]).toMatchObject({
      game: 'poe2',
      league: 'Dawn',
      listings: [hit('c'), {}, {}, {}],
    })
    // The next one starts a new batch.
    page.message(live(['e']))
    await vi.advanceTimersByTimeAsync(250)
    expect(frames(socket)).toHaveLength(2)
  })

  it('keeps searches apart, and a listing two tabs both found is sent once', async () => {
    const { linked, client } = setup()
    const { page, socket } = await linked()
    const second = fakePage()
    client.addPage(second.port)
    page.message(live(['a', 'b']))
    second.message(live(['a', 'b']))
    page.message(live(['a'], { game: 'poe1' }))
    page.message(live(['a'], { slug: 'def' }))
    await vi.advanceTimersByTimeAsync(250)
    expect(frames(socket)).toEqual([
      { slug: 'abc', ids: ['a', 'b'], more: 0 },
      { slug: 'abc', ids: ['a'], more: 0 },
      { slug: 'def', ids: ['a'], more: 0 },
    ])
  })

  it('over 10: clipped, and more counts the rest', async () => {
    const { linked } = setup()
    const { page, socket } = await linked()
    page.message(live(range(0, 13)))
    page.message(live(range(20, 26)))
    await vi.advanceTimersByTimeAsync(250)
    expect(frames(socket)).toEqual([{ slug: 'abc', ids: [...range(20, 26), ...range(0, 4)], more: 9 }])
  })

  it('a page message that fails parseLiveBatch is ignored', async () => {
    const { linked } = setup()
    const { page, socket } = await linked()
    page.message(live(['a'], { slug: 'a b' }))
    page.message(live(['a'], { game: 'poe3' }))
    page.message(live([]))
    page.message(live([], { listings: [{ id: 'a' }] }))
    page.message({ type: 'live' })
    await vi.advanceTimersByTimeAsync(250)
    expect(socket.types()).toEqual(['hello'])
  })

  it('sends only the listing fields it knows', async () => {
    const { linked } = setup()
    const { page, socket } = await linked()
    page.message(live([], { token: 'secret', listings: [{ ...hit('a'), hideout_token: 'secret', whisper: '@x hi' }] }))
    await vi.advanceTimersByTimeAsync(250)
    expect(frames(socket)).toHaveLength(1)
    expect(JSON.stringify(socket.sent)).not.toMatch(/secret|whisper/)
  })

  it('not linked: dropped, not queued', async () => {
    const { client, sockets, welcome } = setup()
    const page = fakePage()
    client.addPage(page.port)
    await refuseAll(sockets)
    // Too soon after the failed attempt to start another.
    page.message(live(['a']))
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(5000)
    page.wake()
    const socket = await welcome()
    await vi.advanceTimersByTimeAsync(1000)
    expect(frames(socket)).toEqual([])
  })

  it('a live message after Scalpel restarted connects again, and is sent', async () => {
    const { linked, welcome, sockets } = setup()
    const { page, socket } = await linked()
    socket.onclose?.()
    await vi.advanceTimersByTimeAsync(5000)
    page.message(live(['a']))
    expect(sockets).toHaveLength(2)
    const next = await welcome()
    await vi.advanceTimersByTimeAsync(250)
    expect(frames(next)).toEqual([{ slug: 'abc', ids: ['a'], more: 0 }])
  })

  it('a live message during a connection attempt is sent once linked', async () => {
    const { client, welcome, last } = setup()
    const page = fakePage()
    client.addPage(page.port)
    page.message(live(['a']))
    await vi.advanceTimersByTimeAsync(1000)
    page.message(live(['b']))
    expect(last().sent).toEqual([])
    const socket = await welcome()
    expect(frames(socket)).toEqual([{ slug: 'abc', ids: ['b', 'a'], more: 0 }])
    expect(socket.sent[0].type).toBe('hello')
    await vi.advanceTimersByTimeAsync(1000)
    expect(frames(socket)).toHaveLength(1)
  })

  it('dropped when the attempt fails', async () => {
    const { client, sockets, welcome } = setup()
    const page = fakePage()
    client.addPage(page.port)
    page.message(live(['a']))
    await vi.advanceTimersByTimeAsync(300)
    page.message(live(['b'], { slug: 'def' }))
    await refuseAll(sockets)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(5000)
    page.wake()
    const socket = await welcome()
    await vi.advanceTimersByTimeAsync(1000)
    expect(frames(socket)).toEqual([])
  })

  it('a dropped link takes its waiting batches along', async () => {
    const { linked, welcome } = setup()
    const { page, socket } = await linked()
    await vi.advanceTimersByTimeAsync(5000)
    page.message(live(['a']))
    socket.onclose?.()
    expect(vi.getTimerCount()).toBe(0)
    page.wake()
    const next = await welcome()
    await vi.advanceTimersByTimeAsync(1000)
    expect(frames(socket)).toEqual([])
    expect(frames(next)).toEqual([])
  })
})

describe('link client: things that throw', () => {
  it.each([
    'openSocket',
    'clientId',
  ] as const)('a throwing %s fails the attempt, and a later wake connects', async (key) => {
    const { client, deps, sockets, welcome } = setup()
    const works = deps[key].getMockImplementation() as never
    deps[key].mockImplementation(() => {
      throw new Error('no')
    })
    const page = fakePage()
    client.addPage(page.port)
    for (const _ of LINK_PORTS) {
      sockets[sockets.length - 1]?.onmessage?.({ data: WELCOME })
      await flush()
    }
    expect(vi.getTimerCount()).toBe(0)
    deps[key].mockImplementation(works)
    await vi.advanceTimersByTimeAsync(5000)
    page.wake()
    expect((await welcome()).types()).toEqual(['hello'])
  })

  it('a throwing send or close drops the link, and a later wake connects', async () => {
    const { linked, welcome } = setup()
    const { page, socket } = await linked()
    const fail = () => {
      throw new Error('dead')
    }
    socket.send = fail
    socket.close = fail
    await vi.advanceTimersByTimeAsync(LINK_PING_MS)
    expect(vi.getTimerCount()).toBe(0)
    page.wake()
    expect((await welcome()).types()).toEqual(['hello'])
  })
})

describe('isConnected', () => {
  it('waits for a running attempt, and never starts one', async () => {
    const { client, sockets, welcome } = setup()
    expect(await client.isConnected()).toBe(false)
    expect(sockets).toHaveLength(0)
    client.addPage(fakePage().port)
    const answer = client.isConnected()
    await welcome()
    expect(await answer).toBe(true)
    expect(sockets).toHaveLength(1)
  })
})

describe('checkConnected', () => {
  it('connects, answers true, and closes again when no trade page is open', async () => {
    const { client, sockets, welcome } = setup()
    const answer = client.checkConnected()
    await welcome()
    expect(await answer).toBe(true)
    expect(sockets[0].closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a page opened right after a check that connected gets its link at once', async () => {
    const { client, sockets, welcome } = setup()
    const answer = client.checkConnected()
    await welcome()
    expect(await answer).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    client.addPage(fakePage().port)
    expect(sockets).toHaveLength(2)
    expect((await welcome()).types()).toEqual(['hello'])
  })

  it('keeps the link when a trade page is open', async () => {
    const { client, linked, sockets } = setup()
    const { socket } = await linked()
    expect(await client.checkConnected()).toBe(true)
    expect(socket.closed).toBe(false)
    expect(sockets).toHaveLength(1)
  })

  it('shares a running attempt', async () => {
    const { client, sockets, welcome } = setup()
    client.addPage(fakePage().port)
    const answers = Promise.all([client.checkConnected(), client.checkConnected()])
    await welcome()
    expect(await answers).toEqual([true, true])
    expect(sockets).toHaveLength(1)
  })

  it('is not held back by the 5 s limit, and answers false as soon as every port refused', async () => {
    const { client, sockets } = setup()
    client.addPage(fakePage().port)
    await refuseAll(sockets)
    const answer = client.checkConnected()
    expect(sockets).toHaveLength(LINK_PORTS.length + 1)
    await refuseAll(sockets)
    expect(await answer).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('answers false at 2 s, and stops trying ports nobody is waiting for', async () => {
    const { client, sockets } = setup()
    const seen = vi.fn()
    void client.checkConnected().then(seen)
    await vi.advanceTimersByTimeAsync(1999)
    expect(seen).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(seen).toHaveBeenCalledWith(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sockets).toHaveLength(2)
    expect(sockets.every((s) => s.closed)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a page still gets its link when the popup gave up waiting', async () => {
    const { client, sockets, welcome } = setup()
    client.addPage(fakePage().port)
    const answer = client.checkConnected()
    await vi.advanceTimersByTimeAsync(3000)
    expect(await answer).toBe(false)
    expect((await welcome(sockets[2])).types()).toEqual(['hello'])
  })
})

describe('createClientIdReader', () => {
  it('concurrent first calls agree on one id, and it is kept', async () => {
    const { kv, data } = createMemoryStorage()
    const read = createClientIdReader(kv)
    const [a, b] = await Promise.all([read(), read()])
    expect(a).toMatch(/^[0-9a-f-]{36}$/)
    expect(b).toBe(a)
    expect(data.get('linkClientId')).toBe(a)
    expect(await createClientIdReader(kv)()).toBe(a)
  })

  it('tries again after storage failed', async () => {
    const { kv } = createMemoryStorage()
    const get = vi.spyOn(kv, 'get').mockRejectedValueOnce(new Error('busy'))
    const read = createClientIdReader(kv)
    await expect(read()).rejects.toThrow('busy')
    expect(await read()).toMatch(/^[0-9a-f-]{36}$/)
    expect(get).toHaveBeenCalledTimes(2)
  })
})
