import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Handoff, LiveBatch } from '@shared/trade-link/protocol'
import type { LinkClient, LinkServer, LinkServerDeps } from './server'
import { createTradeLinkService } from './service'

type Handlers = Pick<LinkServerDeps, 'onConnect' | 'onMessage' | 'onDisconnect'>

const URL = 'https://www.pathofexile.com/trade/search/Standard/abc123'
const URL2 = 'https://www.pathofexile.com/trade/search/Standard/def456'
function client(clientId: string): LinkClient {
  return { clientId, origin: 'chrome-extension://x', send: vi.fn() }
}

function setup() {
  let handlers!: Handlers
  const server: LinkServer = {
    start: vi.fn(async () => 1),
    stop: vi.fn(async () => {}),
    clients: () => [],
    disconnect: vi.fn(),
  }
  const createServer = vi.fn((h: Handlers) => {
    handlers = h
    return server
  })
  let time = Date.parse('2026-12-21T10:00:00.000Z')
  const openExternal = vi.fn(async (_url: string) => {})
  const allowForeground = vi.fn()
  const onLive = vi.fn()
  const onLinked = vi.fn()
  const onOff = vi.fn()
  const service = createTradeLinkService({
    createServer,
    onOff,
    now: () => time,
    openExternal,
    allowForeground,
    onLive,
    onLinked,
  })
  return {
    service,
    server,
    createServer,
    openExternal,
    allowForeground,
    onLive,
    onLinked,
    onOff,
    live: (c: LinkClient, b: LiveBatch) => handlers.onMessage(c, { type: 'live', ...b }),
    opened: (c: LinkClient, id: number, ok: boolean) => handlers.onMessage(c, { type: 'opened', id, ok }),
    connect: (c: LinkClient) => handlers.onConnect(c),
    disconnect: (c: LinkClient) => handlers.onDisconnect(c),
    advance: (ms: number) => {
      time += ms
    },
  }
}

describe('trade link service', () => {
  it('turning it off stops the server and says so', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    expect(t.onOff).not.toHaveBeenCalled()
    await t.service.setEnabled(false)
    expect(t.server.stop).toHaveBeenCalledTimes(1)
    expect(t.onOff).toHaveBeenCalledTimes(1)
  })

  it('a quick off-on-off ends off', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    await Promise.all([t.service.setEnabled(false), t.service.setEnabled(true), t.service.setEnabled(false)])
    expect(t.createServer).toHaveBeenCalledTimes(2)
    expect(t.server.stop).toHaveBeenCalledTimes(2)
  })

  it('after stop() nothing is listening, even for a later enable', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    await t.service.stop()
    expect(t.server.stop).toHaveBeenCalledTimes(1)
    // Scalpel is closing: nothing was turned off.
    expect(t.onOff).not.toHaveBeenCalled()
    await t.service.setEnabled(true)
    expect(t.createServer).toHaveBeenCalledTimes(1)
  })
})

describe('opening a search', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  async function linked() {
    const t = setup()
    await t.service.setEnabled(true)
    const a = client('A')
    t.connect(a)
    return { ...t, a }
  }

  it('asks the connected browser and does not open a second tab when it answers ok', async () => {
    const t = await linked()
    const done = t.service.openSearch(URL)
    expect(t.allowForeground).toHaveBeenCalledTimes(1)
    expect(t.a.send).toHaveBeenCalledWith({
      type: 'open',
      id: expect.any(Number),
      url: URL,
    })
    const { id } = vi.mocked(t.a.send).mock.calls[0][0] as { id: number }
    t.opened(t.a, id, true)
    await expect(done).resolves.toBe(true)
    expect(t.openExternal).not.toHaveBeenCalled()
  })

  it('falls back to the default browser when no browser is connected', async () => {
    const t = await linked()
    t.disconnect(t.a)
    await expect(t.service.openSearch(URL)).resolves.toBe(true)
    expect(t.a.send).not.toHaveBeenCalled()
    expect(t.allowForeground).not.toHaveBeenCalled()
    expect(t.openExternal).toHaveBeenCalledWith(URL)
  })

  it('falls back to the default browser when the browser answers ok: false', async () => {
    const t = await linked()
    const done = t.service.openSearch(URL)
    const { id } = vi.mocked(t.a.send).mock.calls[0][0] as { id: number }
    t.opened(t.a, id, false)
    await expect(done).resolves.toBe(true)
    expect(t.openExternal).toHaveBeenCalledWith(URL)
  })

  it('falls back to the default browser when there is no answer in 1.5 s', async () => {
    vi.useFakeTimers()
    const t = await linked()
    const done = t.service.openSearch(URL)
    await vi.advanceTimersByTimeAsync(1_499)
    expect(t.openExternal).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await expect(done).resolves.toBe(true)
    expect(t.openExternal).toHaveBeenCalledTimes(1)
  })

  it('falls back at once when the browser disconnects while we wait', async () => {
    const t = await linked()
    const done = t.service.openSearch(URL)
    t.disconnect(t.a)
    await expect(done).resolves.toBe(true)
    expect(t.openExternal).toHaveBeenCalledTimes(1)
  })

  it('returns false when the fallback fails too', async () => {
    const t = await linked()
    t.disconnect(t.a)
    t.openExternal.mockRejectedValueOnce(new Error('no browser'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(t.service.openSearch(URL)).resolves.toBe(false)
    expect(err).toHaveBeenCalledTimes(1)
    err.mockRestore()
  })

  it('returns false while the link is off', async () => {
    const t = await linked()
    await t.service.setEnabled(false)
    await expect(t.service.openSearch(URL)).resolves.toBe(false)
    expect(t.openExternal).not.toHaveBeenCalled()
  })

  it('a late "opened" after the fallback does nothing', async () => {
    vi.useFakeTimers()
    const t = await linked()
    const done = t.service.openSearch(URL)
    const { id } = vi.mocked(t.a.send).mock.calls[0][0] as { id: number }
    await vi.advanceTimersByTimeAsync(1_500)
    await expect(done).resolves.toBe(true)
    t.opened(t.a, id, true)
    t.opened(t.a, 999, true)
    expect(t.openExternal).toHaveBeenCalledTimes(1)
  })

  it('gives each open its own id, and an answer from another browser does not count', async () => {
    const t = await linked()
    const b = client('B')
    t.connect(b)
    const first = t.service.openSearch(URL)
    const second = t.service.openSearch(URL2)
    const [m1, m2] = vi.mocked(t.a.send).mock.calls.map((c) => c[0] as { id: number })
    expect(m1.id).not.toBe(m2.id)
    t.opened(b, m2.id, true)
    t.opened(t.a, m2.id, true)
    t.opened(t.a, m1.id, true)
    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
    expect(t.openExternal).not.toHaveBeenCalled()
  })
})

describe('handing off a price check', () => {
  const HANDOFF: Handoff = {
    game: 'poe1',
    slug: 'Ab12cD',
    name: 'Doom Loop',
    baseType: 'Ruby Ring',
    rarity: 'Rare',
    filters: [{ text: '+80 to maximum Life', min: 80, max: null, learned: true }],
  }
  const sent = (c: LinkClient) => vi.mocked(c.send).mock.calls.map((call) => call[0])

  it('sends it to every connected browser at once', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    const [a, b] = [client('A'), client('B')]
    t.connect(a)
    t.connect(b)
    t.service.handoff(HANDOFF)
    expect(sent(a)).toEqual([{ type: 'handoff', handoff: HANDOFF }])
    expect(sent(b)).toEqual([{ type: 'handoff', handoff: HANDOFF }])
  })

  it('keeps a handoff for a browser that connects within 2 minutes, and drops it after', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    t.service.handoff({ ...HANDOFF, slug: 'older' })
    t.service.handoff(HANDOFF)
    t.advance(120_000)
    const a = client('A')
    t.connect(a)
    // Only the newest, and only once per browser.
    expect(sent(a)).toEqual([{ type: 'handoff', handoff: HANDOFF }])
    t.disconnect(a)
    t.connect(a)
    expect(sent(a)).toHaveLength(1)
    t.advance(1)
    const b = client('B')
    t.connect(b)
    expect(sent(b)).toEqual([])
  })

  it('a browser that throws on send does not stop the others', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    const [a, b] = [client('A'), client('B')]
    vi.mocked(a.send).mockImplementation(() => {
      throw new Error('closed')
    })
    t.connect(a)
    t.connect(b)
    expect(() => t.service.handoff(HANDOFF)).not.toThrow()
    expect(sent(b)).toHaveLength(1)
  })

  it('does nothing while the link is off, and forgets the kept one when it turns off', async () => {
    const t = setup()
    t.service.handoff(HANDOFF)
    await t.service.setEnabled(true)
    t.service.handoff(HANDOFF)
    await t.service.setEnabled(false)
    await t.service.setEnabled(true)
    const a = client('A')
    t.connect(a)
    expect(sent(a)).toEqual([])
  })
})

describe('live hits', () => {
  const BATCH: LiveBatch = { game: 'poe1', league: 'Standard', slug: 'abc123', listings: [], more: 2 }

  it('says when a browser links', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    expect(t.onLinked).not.toHaveBeenCalled()
    t.connect(client('A'))
    expect(t.onLinked).toHaveBeenCalledTimes(1)
  })

  it('a live frame from a linked client reaches onLive', async () => {
    const t = setup()
    await t.service.setEnabled(true)
    const a = client('A')
    t.connect(a)
    t.live(a, BATCH)
    expect(t.onLive).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(BATCH))
    await t.service.setEnabled(false)
    t.live(a, BATCH)
    expect(t.onLive).toHaveBeenCalledTimes(1)
  })
})
