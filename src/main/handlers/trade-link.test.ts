import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveHitsState } from '@shared/contracts/trade-link'
import type { LiveBatch } from '@shared/trade-link/protocol'
// The catalog is slow to load the first time. Here that doesn't count against beforeEach's time limit.
import '@shared/paraglide/messages.js'

const handlers = new Map<string, (...args: unknown[]) => unknown>()
const sent: Array<{ win: string; channel: string; state: unknown }> = []
const appWin = {
  isDestroyed: () => false,
  webContents: { send: (c: string, s: unknown) => sent.push({ win: 'app', channel: c, state: s }) },
}
const overlayWin = {
  isDestroyed: () => false,
  webContents: { send: (c: string, s: unknown) => sent.push({ win: 'overlay', channel: c, state: s }) },
}
const fakeService = {
  setEnabled: vi.fn(async () => {}),
  stop: vi.fn(async () => {}),
  handoff: vi.fn(),
  openSearch: vi.fn(async () => true),
  disconnect: vi.fn(),
}
let onOff: () => void = () => {}
let onLive: (b: LiveBatch) => void = () => {}
let onLinked: () => void = () => {}
let settings: Record<string, unknown> = {}
const store = {
  get: (key: string) => settings[key],
  set: (key: string, value: unknown) => {
    settings[key] = value
  },
}
const askAboutFirefox = vi.hoisted(() => vi.fn<() => Promise<boolean>>())
const emitAppEvent = vi.hoisted(() => vi.fn())
vi.mock('../plugins/app-events', () => ({ emitAppEvent }))
vi.mock('../trade-link/ask-firefox', () => ({ askAboutFirefox }))
let allowOrigin: (origin: string | undefined) => boolean | Promise<boolean> = () => false
let poeVersion: 1 | 2 = 2
let gameActive = true

const trade = vi.hoisted(() => ({
  fetchMoreListings: vi.fn(),
  hasTradeLogin: vi.fn(() => true),
  setOnTradeLoginChange: vi.fn(),
}))
vi.mock('../trade/trade', () => trade)
const tradeHandlers = vi.hoisted(() => ({ runTradeAction: vi.fn(), checkLoginOnce: vi.fn() }))
vi.mock('./trade', () => tradeHandlers)

vi.mock('electron', () => ({
  app: { getPath: () => 'C:/userData', getVersion: () => '1.2.3' },
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
    on: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
  },
  shell: { openExternal: vi.fn() },
}))
vi.mock('../game-state', () => ({ getPoeVersion: () => poeVersion }))
vi.mock('../profiles/profile-settings', () => ({
  getProfileBackedSetting: (_store: unknown, key: string) => (key === 'league' ? 'Covens' : ''),
}))
vi.mock('../trade-link/foreground', () => ({ allowForeground: vi.fn() }))
vi.mock('../app-window', () => ({ getAppWindow: () => appWin }))
vi.mock('../overlay', () => ({ getOverlayWindow: () => overlayWin, isGameActive: () => gameActive }))
vi.mock('../trade-link/server', () => ({
  createLinkServer: (deps: { allowOrigin: typeof allowOrigin }) => {
    allowOrigin = deps.allowOrigin
  },
}))
vi.mock('../trade-link/service', () => ({
  createTradeLinkService: (deps: {
    createServer: (h: object) => void
    onOff: () => void
    onLive: (b: LiveBatch) => void
    onLinked: () => void
  }) => {
    deps.createServer({})
    onOff = deps.onOff
    onLive = deps.onLive
    onLinked = deps.onLinked
    return fakeService
  },
}))

describe('trade link handlers', () => {
  beforeEach(async () => {
    handlers.clear()
    sent.length = 0
    vi.clearAllMocks()
    // `started` is module state: each test begins before startTradeLink.
    vi.resetModules()
    poeVersion = 2
    gameActive = true
    settings = {}
    trade.hasTradeLogin.mockReturnValue(true)
    const { registerTradeLinkHandlers } = await import('./trade-link')
    registerTradeLinkHandlers(store as never)
  })

  it('handoff passes on a parsed handoff for the current game, and drops the rest', () => {
    const h = {
      game: 'poe2',
      slug: 'Ab12cD',
      name: 'Doom Loop',
      baseType: 'Ruby Ring',
      rarity: 'Rare',
      filters: [{ text: '+80 to maximum Life', min: 80, max: null, learned: true }, { text: 5 }],
    }
    const send = handlers.get('trade-link:handoff')
    send?.({}, h)
    send?.({}, { ...h, game: 'poe1' })
    send?.({}, { ...h, slug: '../x' })
    send?.({}, 'junk')
    expect(fakeService.handoff.mock.calls).toEqual([[{ ...h, filters: [h.filters[0]] }]])
  })

  it('startTradeLink follows the setting, on unless it is false', async () => {
    const { startTradeLink } = await import('./trade-link')
    startTradeLink({ get: () => undefined } as never)
    startTradeLink({ get: () => false } as never)
    startTradeLink({ get: () => true } as never)
    expect(fakeService.setEnabled.mock.calls).toEqual([[true], [false], [true]])
  })

  it('the settings toggle does nothing until the link has started', async () => {
    const { setTradeLinkEnabled } = await import('./trade-link')
    setTradeLinkEnabled(true)
    setTradeLinkEnabled(false)
    expect(fakeService.setEnabled).not.toHaveBeenCalled()
  })

  it('the settings toggle uses the same rule as startup once started', async () => {
    const { setTradeLinkEnabled, startTradeLink } = await import('./trade-link')
    startTradeLink({ get: () => false } as never)
    fakeService.setEnabled.mockClear()
    setTradeLinkEnabled(undefined)
    setTradeLinkEnabled(false)
    setTradeLinkEnabled(true)
    expect(fakeService.setEnabled.mock.calls).toEqual([[true], [false], [true]])
  })

  describe('Firefox installs', () => {
    const FF = 'moz-extension://5ca1be1f-0000-4000-8000-00000000f1fe'

    it('Allow is saved, and the open settings tab hears of it', async () => {
      askAboutFirefox.mockResolvedValue(true)
      expect(await allowOrigin(FF)).toBe(true)
      expect(settings.tradeLinkFirefoxOrigins).toEqual([FF])
      expect(sent.map((s) => [s.win, s.channel])).toEqual([
        ['app', 'setting-updated'],
        ['overlay', 'setting-updated'],
      ])
      expect(await allowOrigin(FF)).toBe(true)
      expect(askAboutFirefox).toHaveBeenCalledOnce()
    })

    it('Deny saves nothing, and turning the link off and on asks again', async () => {
      const { setTradeLinkEnabled, startTradeLink } = await import('./trade-link')
      startTradeLink(store as never)
      askAboutFirefox.mockResolvedValue(false)
      expect(await allowOrigin(FF)).toBe(false)
      expect(await allowOrigin(FF)).toBe(false)
      expect(settings.tradeLinkFirefoxOrigins).toBeUndefined()
      setTradeLinkEnabled(false)
      setTradeLinkEnabled(true)
      await allowOrigin(FF)
      expect(askAboutFirefox).toHaveBeenCalledTimes(2)
    })

    it('removing one drops its connection, and it is not asked about straight away', async () => {
      const { syncFirefoxOrigins } = await import('./trade-link')
      settings.tradeLinkFirefoxOrigins = []
      syncFirefoxOrigins([FF, 'moz-extension://other'], ['moz-extension://other'])
      expect(fakeService.disconnect.mock.calls).toEqual([[FF]])
      expect(await allowOrigin(FF)).toBe(false)
      expect(askAboutFirefox).not.toHaveBeenCalled()
    })

    it('a broken setting counts as an empty list', async () => {
      settings.tradeLinkFirefoxOrigins = 'junk'
      askAboutFirefox.mockResolvedValue(true)
      expect(await allowOrigin(FF)).toBe(true)
      expect(settings.tradeLinkFirefoxOrigins).toEqual([FF])
    })
  })

  it('stopTradeLink stops the service', async () => {
    const { stopTradeLink } = await import('./trade-link')
    await stopTradeLink()
    expect(fakeService.stop).toHaveBeenCalledTimes(1)
  })

  describe('live hits', () => {
    const batch = (over: Partial<LiveBatch> = {}, instant = true): LiveBatch => ({
      game: 'poe2',
      league: 'Covens',
      slug: 'Ab12',
      listings: [
        {
          id: 'l1',
          name: 'Doom Stride',
          baseType: 'Silk Slippers',
          rarity: 'Rare',
          art: null,
          ilvl: 82,
          corrupted: false,
          matched: [],
          price: null,
          seller: { account: 'Seller#1234', character: null },
          instant,
          indexed: null,
        },
      ],
      more: 0,
      ...over,
    })
    const invoke = (channel: string, ...args: unknown[]) => handlers.get(`live-hits:${channel}`)?.({}, ...args)
    const state = () => invoke('get-state') as LiveHitsState
    const found = () => trade.fetchMoreListings.mockResolvedValue({ listings: [{ id: 'l1' }], remainingIds: [] })

    beforeEach(() => {
      trade.fetchMoreListings.mockReset()
      tradeHandlers.runTradeAction.mockReset().mockResolvedValue({ status: 'success' })
      found()
    })

    it('a hit goes to both windows, and to the card sink', async () => {
      const { setLiveCardsSink } = await import('./trade-link')
      const sink = { prepare: vi.fn(), cards: vi.fn(), state: vi.fn() }
      setLiveCardsSink(sink)
      onLive(batch())
      expect(state().hits.map((h) => [h.key, h.loggedIn])).toEqual([['poe2:l1', true]])
      expect(sent).toEqual([
        { win: 'app', channel: 'live-hits:state', state: state() },
        { win: 'overlay', channel: 'live-hits:state', state: state() },
      ])
      expect(sink.state).toHaveBeenCalledExactlyOnceWith(state())
      expect(sink.cards).toHaveBeenCalledExactlyOnceWith({ hits: state().hits, more: 0 })
      setLiveCardsSink(null)
      expect(() => onLive(batch({ listings: [{ ...batch().listings[0], id: 'l2' }] }))).not.toThrow()
      expect(sink.cards).toHaveBeenCalledTimes(1)
    })

    it('tells plugins of a new hit, but not of an old one or with the notifications off', () => {
      emitAppEvent.mockClear()
      onLive(batch())
      onLive(batch())
      expect(emitAppEvent).toHaveBeenCalledExactlyOnceWith({ type: 'live-search-hit' })
      settings.liveNotifyEnabled = false
      onLive(batch({ listings: [{ ...batch().listings[0], id: 'l9' }] }))
      expect(emitAppEvent).toHaveBeenCalledTimes(1)
    })

    it('gets the cards ready when a browser links, unless the notifications are off', async () => {
      const { setLiveCardsSink } = await import('./trade-link')
      const sink = { prepare: vi.fn(), cards: vi.fn(), state: vi.fn() }
      setLiveCardsSink(sink)
      settings.liveNotifyEnabled = false
      onLinked()
      expect(sink.prepare).not.toHaveBeenCalled()
      settings.liveNotifyEnabled = undefined
      onLinked()
      expect(sink.prepare).toHaveBeenCalledTimes(1)
      setLiveCardsSink(null)
      expect(() => onLinked()).not.toThrow()
    })

    it('puts no hit on a card while another program is in front', async () => {
      const { setLiveCardsSink } = await import('./trade-link')
      const sink = { prepare: vi.fn(), cards: vi.fn(), state: vi.fn() }
      setLiveCardsSink(sink)
      gameActive = false
      onLive(batch())
      expect(sink.state).toHaveBeenCalledTimes(1)
      expect(sink.cards).not.toHaveBeenCalled()
      setLiveCardsSink(null)
    })

    it('never fetches or acts without a click', () => {
      onLive(batch())
      invoke('mark-seen')
      expect(state().unseen).toBe(0)
      expect(trade.fetchMoreListings).not.toHaveBeenCalled()
      expect(tradeHandlers.runTradeAction).not.toHaveBeenCalled()
    })

    it("ACT runs fetch then action for an instant hit with 'direct'", async () => {
      onLive(batch())
      await expect(invoke('act', 'poe2:l1')).resolves.toEqual({ status: 'success' })
      expect(trade.fetchMoreListings).toHaveBeenCalledExactlyOnceWith('Ab12', ['l1'])
      expect(tradeHandlers.runTradeAction).toHaveBeenCalledExactlyOnceWith('Ab12', 'l1', 'Covens', 'direct')
      expect(trade.fetchMoreListings.mock.invocationCallOrder[0]).toBeLessThan(
        tradeHandlers.runTradeAction.mock.invocationCallOrder[0],
      )
    })

    it("in-person uses 'whisper'", async () => {
      onLive(batch({}, false))
      await invoke('act', 'poe2:l1')
      expect(tradeHandlers.runTradeAction).toHaveBeenCalledExactlyOnceWith('Ab12', 'l1', 'Covens', 'whisper')
    })

    it('a listing the site no longer returns: no action', async () => {
      onLive(batch())
      trade.fetchMoreListings.mockResolvedValue({ listings: [{ id: 'other' }], remainingIds: [] })
      await expect(invoke('act', 'poe2:l1')).resolves.toEqual({
        status: 'failed',
        message: "The trade site didn't return this listing. It may be sold or taken down.",
      })
      expect(tradeHandlers.runTradeAction).not.toHaveBeenCalled()
    })

    it('a fetch that throws: its message, no action', async () => {
      onLive(batch())
      trade.fetchMoreListings.mockRejectedValueOnce(new Error('wait 30s and try again'))
      await expect(invoke('act', 'poe2:l1')).resolves.toEqual({ status: 'failed', message: 'wait 30s and try again' })
      trade.fetchMoreListings.mockRejectedValueOnce(new SyntaxError('Unexpected token <'))
      await expect(invoke('act', 'poe2:l1')).resolves.toEqual({
        status: 'failed',
        message: 'The trade site sent an unexpected answer.',
      })
      expect(tradeHandlers.runTradeAction).not.toHaveBeenCalled()
    })

    it('logged out: no fetch, no action, failed', async () => {
      onLive(batch())
      trade.hasTradeLogin.mockReturnValue(false)
      const loggedOut = { status: 'failed', message: 'Log in to the trade site first.' }
      await expect(invoke('act', 'poe2:l1')).resolves.toEqual(loggedOut)
      expect(trade.fetchMoreListings).not.toHaveBeenCalled()
      trade.hasTradeLogin.mockReturnValue(true)
      // The fetch itself can lose the login.
      trade.fetchMoreListings.mockImplementationOnce(async () => {
        trade.hasTradeLogin.mockReturnValue(false)
        return { listings: [{ id: 'l1' }], remainingIds: [] }
      })
      await expect(invoke('act', 'poe2:l1')).resolves.toEqual(loggedOut)
      expect(tradeHandlers.runTradeAction).not.toHaveBeenCalled()
    })

    it("a fetch over 15 s: failed, and its late answer doesn't act", async () => {
      vi.useFakeTimers()
      try {
        onLive(batch())
        let answer: (v: unknown) => void = () => {}
        trade.fetchMoreListings.mockReturnValue(new Promise((resolve) => (answer = resolve)))
        const settled = vi.fn()
        const first = invoke('act', 'poe2:l1') as Promise<unknown>
        void first.then(settled)
        await vi.advanceTimersByTimeAsync(14_999)
        expect(settled).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        await expect(first).resolves.toEqual({
          status: 'failed',
          message: 'The trade site took too long. Click again to retry.',
        })
        // The next click waits for the request that is already out, and acts on its answer.
        const second = invoke('act', 'poe2:l1')
        expect(trade.fetchMoreListings).toHaveBeenCalledTimes(1)
        expect(tradeHandlers.runTradeAction).not.toHaveBeenCalled()
        answer({ listings: [{ id: 'l1' }], remainingIds: [] })
        await expect(second).resolves.toEqual({ status: 'success' })
        expect(tradeHandlers.runTradeAction).toHaveBeenCalledTimes(1)
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('a late answer with no new click does nothing', async () => {
      vi.useFakeTimers()
      try {
        onLive(batch())
        trade.fetchMoreListings.mockImplementationOnce(
          () => new Promise((r) => setTimeout(() => r({ listings: [{ id: 'l1' }], remainingIds: [] }), 20_000)),
        )
        const act = invoke('act', 'poe2:l1')
        await vi.advanceTimersByTimeAsync(60_000)
        await expect(act).resolves.toMatchObject({ status: 'failed' })
        expect(tradeHandlers.runTradeAction).not.toHaveBeenCalled()
        // The old answer is spent: a new click asks again.
        await invoke('act', 'poe2:l1')
        expect(trade.fetchMoreListings).toHaveBeenCalledTimes(2)
        expect(tradeHandlers.runTradeAction).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it('messages follow the language at the time of the click', async () => {
      const { overwriteGetLocale } = await import('@shared/paraglide/runtime.js')
      const message = async () => ((await invoke('act', 'nope')) as { message: string }).message
      const seen = new Set<string>()
      for (const locale of ['en', 'es', 'de', 'tr', 'pt-BR', 'ru'] as const) {
        overwriteGetLocale(() => locale)
        seen.add(await message())
      }
      expect(seen.size).toBe(6)
    })

    it('the other game is running: no fetch, no action, failed', async () => {
      onLive(batch())
      poeVersion = 1
      await expect(invoke('act', 'poe2:l1')).resolves.toMatchObject({ status: 'failed' })
      expect(trade.fetchMoreListings).not.toHaveBeenCalled()
      poeVersion = 2
      // It can also switch while the fetch is on its way.
      trade.fetchMoreListings.mockImplementationOnce(async () => {
        poeVersion = 1
        return { listings: [{ id: 'l1' }], remainingIds: [] }
      })
      await expect(invoke('act', 'poe2:l1')).resolves.toMatchObject({ status: 'failed' })
      expect(tradeHandlers.runTradeAction).not.toHaveBeenCalled()
    })

    it('two ACTs at once run one action', async () => {
      onLive(batch())
      const both = [invoke('act', 'poe2:l1'), invoke('act', 'poe2:l1')]
      await expect(Promise.all(both)).resolves.toEqual([{ status: 'success' }, { status: 'success' }])
      expect(trade.fetchMoreListings).toHaveBeenCalledTimes(1)
      expect(tradeHandlers.runTradeAction).toHaveBeenCalledTimes(1)
      await invoke('act', 'poe2:l1')
      expect(tradeHandlers.runTradeAction).toHaveBeenCalledTimes(2)
    })

    it('the confirming click on an in-demand listing does not fetch again, unless it comes late', async () => {
      const clock = vi.spyOn(Date, 'now').mockReturnValue(0)
      onLive(batch())
      tradeHandlers.runTradeAction.mockResolvedValue({ status: 'in-demand' })
      await expect(invoke('act', 'poe2:l1')).resolves.toEqual({ status: 'in-demand' })
      clock.mockReturnValue(60_000)
      await invoke('act', 'poe2:l1')
      expect(trade.fetchMoreListings).toHaveBeenCalledTimes(1)
      expect(tradeHandlers.runTradeAction).toHaveBeenCalledTimes(2)
      clock.mockReturnValue(120_001)
      tradeHandlers.runTradeAction.mockResolvedValue({ status: 'success' })
      await invoke('act', 'poe2:l1')
      expect(trade.fetchMoreListings).toHaveBeenCalledTimes(2)
      // Success ends it: the next click is a fresh one.
      await invoke('act', 'poe2:l1')
      expect(trade.fetchMoreListings).toHaveBeenCalledTimes(3)
      clock.mockRestore()
    })

    it('unknown key fails', async () => {
      onLive(batch())
      for (const key of ['poe2:nope', 7, null, { key: 'poe2:l1' }]) {
        await expect(invoke('act', key)).resolves.toMatchObject({ status: 'failed' })
      }
      expect(trade.fetchMoreListings).not.toHaveBeenCalled()
    })

    it("OPEN builds the search from the hit, with the hit's own game", async () => {
      onLive(batch())
      poeVersion = 1
      await expect(invoke('open', 'poe2:l1')).resolves.toBe(true)
      expect(fakeService.openSearch).toHaveBeenCalledExactlyOnceWith(
        'https://pathofexile2.com/trade/search/poe2/Covens/Ab12',
      )
      expect(invoke('open', 'https://example.com')).toBe(false)
      expect(invoke('open', undefined)).toBe(false)
      expect(fakeService.openSearch).toHaveBeenCalledTimes(1)
    })

    it('OPEN needs a league', () => {
      onLive(batch({ league: '' }))
      expect(invoke('open', 'poe2:l1')).toBe(false)
      expect(fakeService.openSearch).not.toHaveBeenCalled()
    })

    it('liveNotifyEnabled false: live frames are ignored', () => {
      settings.liveNotifyEnabled = false
      onLive(batch())
      expect(state()).toEqual({ hits: [], unseen: 0 })
      expect(sent).toEqual([])
      expect(tradeHandlers.checkLoginOnce).not.toHaveBeenCalled()
      settings.liveNotifyEnabled = undefined
      onLive(batch())
      expect(state().hits).toHaveLength(1)
    })

    it('a kept hit starts the login check, a dropped one does not', () => {
      onLive(batch({ game: 'poe1' }))
      expect(tradeHandlers.checkLoginOnce).not.toHaveBeenCalled()
      tradeHandlers.checkLoginOnce.mockImplementationOnce(() => expect(state().hits).toHaveLength(1))
      onLive(batch())
      expect(tradeHandlers.checkLoginOnce).toHaveBeenCalledTimes(1)
    })

    it('a login change updates the kept hits', () => {
      trade.hasTradeLogin.mockReturnValue(false)
      onLive(batch())
      sent.length = 0
      trade.hasTradeLogin.mockReturnValue(true)
      trade.setOnTradeLoginChange.mock.calls[0][0]()
      expect(state().hits[0].loggedIn).toBe(true)
      expect(sent.map((s) => s.win)).toEqual(['app', 'overlay'])
    })

    it('turning the link off clears the hits', () => {
      onLive(batch())
      expect(state().hits).toHaveLength(1)
      onOff()
      expect(state()).toEqual({ hits: [], unseen: 0 })
    })
  })
})
