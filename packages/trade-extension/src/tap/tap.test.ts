import { describe, expect, it, vi } from 'vitest'
import fetchFixture from '../../test/fixtures/poe2/fetch-response.json'
import searchRequest from '../../test/fixtures/poe2/search-request.json'
import searchResponse from '../../test/fixtures/poe2/search-response.json'
import type { TapMessage } from './messages'
import { installTap, TAP_KEY } from './tap'

const ORIGIN = 'https://www.pathofexile.com'

const flush = () => new Promise((r) => setTimeout(r, 0))

function makeWin(fetchImpl: (...a: unknown[]) => Promise<Response>) {
  class FakeXhr {
    static last: FakeXhr
    listeners: Record<string, Array<() => void>> = {}
    status = 200
    responseText = ''
    response: unknown = ''
    responseType = ''
    constructor() {
      FakeXhr.last = this
    }
    open(_m: string, _u: string | URL) {}
    send(_body?: unknown) {}
    addEventListener(t: string, cb: () => void) {
      ;(this.listeners[t] ??= []).push(cb)
    }
    finish(text: string) {
      this.responseText = text
      this.response = text
      for (const cb of this.listeners.load ?? []) cb()
    }
  }
  const location = { origin: ORIGIN, host: 'www.pathofexile.com', href: `${ORIGIN}/trade/search` }
  const popListeners: Array<() => void> = []
  const history = {
    pushState(_s: unknown, _t: string, url?: string) {
      if (url) location.href = ORIGIN + url
    },
    replaceState(_s: unknown, _t: string, url?: string) {
      if (url) location.href = ORIGIN + url
    },
  }
  const messageListeners: Array<(e: unknown) => void> = []
  /** Resolves its address the way browsers do: against the page, with https as wss. */
  class FakeSocket extends EventTarget {
    static readonly OPEN = 1
    readyState = 0
    url: string
    constructor(
      url: string | URL,
      public protocols?: string | string[],
    ) {
      super()
      const u = new URL(String(url), location.href)
      this.url = u.href.replace(/^http/, 'ws')
    }
    opens() {
      this.readyState = 1
      this.dispatchEvent(new Event('open'))
    }
  }
  const win = {
    WebSocket: FakeSocket,
    EventTarget,
    fetch: fetchImpl,
    XMLHttpRequest: FakeXhr,
    location,
    history,
    document: { baseURI: `${ORIGIN}/trade/search` },
    addEventListener: (t: string, cb: () => void) => (t === 'message' ? messageListeners : popListeners).push(cb),
    removeEventListener: (t: string, cb: () => void) => {
      const list = t === 'message' ? messageListeners : popListeners
      const i = list.indexOf(cb)
      if (i >= 0) list.splice(i, 1)
    },
    popListeners,
    messageListeners,
  }
  return { win: win as unknown as Window, Xhr: FakeXhr, Socket: FakeSocket }
}

const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

describe('installTap', () => {
  describe('the lookup of a search from its address', () => {
    const GET_URL = `${ORIGIN}/api/trade/search/poe2/Standard/H4sIabc`
    async function ask(win: Window, post: ReturnType<typeof vi.fn>) {
      const { messageListeners } = win as unknown as { messageListeners: Array<(e: unknown) => void> }
      const data = { source: 'scalpel-trade-tap', kind: 'lookup?' }
      for (const cb of messageListeners) cb({ source: win, origin: ORIGIN, data })
      await flush()
      return post.mock.calls.map(([m]) => m).filter((m) => m.kind === 'lookup')
    }

    it('answers with the status, the wait and the site message, and leaves the body for the page', async () => {
      const body = JSON.stringify({ error: { code: 3, message: 'Rate limit exceeded' } })
      const { win } = makeWin(async () => new Response(body, { status: 429, headers: { 'Retry-After': '60' } }))
      const post = vi.fn()
      installTap(win, post)
      const res = await win.fetch(GET_URL, { headers: {} })
      expect(await res.text()).toBe(body)
      expect((await ask(win, post)).map((m) => m.lookup)).toEqual([
        { status: 429, retryAfter: 60, message: 'Rate limit exceeded' },
      ])
    })

    it('answers status 0 when the request failed, and null when there was none', async () => {
      const { win } = makeWin(async () => {
        throw new TypeError('Failed to fetch')
      })
      const post = vi.fn()
      installTap(win, post)
      // A search the user runs is a POST, not a lookup.
      await win.fetch(`${ORIGIN}/api/trade/search/poe2/Standard`, { method: 'POST', body: '{}' }).catch(() => {})
      expect((await ask(win, post)).map((m) => m.lookup)).toEqual([null])
      await expect(win.fetch(GET_URL)).rejects.toThrow('Failed to fetch')
      expect((await ask(win, post))[1].lookup).toEqual({ status: 0, retryAfter: null, message: '' })
    })
  })

  it.each([
    [{ 'Retry-After': '30' }, 30],
    [{}, 10],
  ])('says how long the site must wait after a 429 for listings: %j', async (headers, wait) => {
    const { win } = makeWin(async () => new Response('{"error":{"code":3}}', { status: 429, headers }))
    const post = vi.fn()
    installTap(win, post)
    const res = await win.fetch(`${ORIGIN}/api/trade/fetch/a,b?query=x`)
    expect(await res.json()).toEqual({ error: { code: 3 } })
    await flush()
    expect(post.mock.calls).toEqual([[{ source: 'scalpel-trade-tap', kind: 'limited', wait }]])
    // Searches have their own limit.
    await win.fetch(`${ORIGIN}/api/trade/search/Standard`, { method: 'POST', body: '{}' })
    await flush()
    expect(post).toHaveBeenCalledOnce()
  })

  it('posts a fetch message and leaves the caller body intact', async () => {
    const orig = vi.fn(async () => jsonResponse(fetchFixture))
    const { win } = makeWin(orig)
    const post = vi.fn()
    installTap(win, post)
    const res = await win.fetch(`${ORIGIN}/api/trade2/fetch/a,b?query=q`)
    expect(await res.json()).toEqual(fetchFixture)
    await flush()
    expect(post).toHaveBeenCalledTimes(1)
    const m = post.mock.calls[0][0] as TapMessage
    expect(m.kind).toBe('fetch')
    expect(m.source).toBe('scalpel-trade-tap')
    if (m.kind === 'fetch') expect(m.response.result).toHaveLength(fetchFixture.result.length)
  })

  it('returns the original promise unchanged (no added awaits)', async () => {
    const p = Promise.resolve(jsonResponse(fetchFixture))
    const { win } = makeWin(() => p)
    installTap(win, vi.fn())
    expect(win.fetch(`${ORIGIN}/api/trade/fetch/a`)).toBe(p)
  })

  it('posts search messages with the request body', async () => {
    const { win } = makeWin(async () => jsonResponse(searchResponse))
    const post = vi.fn()
    installTap(win, post)
    await win.fetch(`${ORIGIN}/api/trade/search/poe2/Standard`, { method: 'POST', body: JSON.stringify(searchRequest) })
    await flush()
    const m = post.mock.calls[0][0] as TapMessage
    expect(m.kind).toBe('search')
    if (m.kind === 'search') {
      expect(m.request).toEqual(searchRequest)
      expect(m.response.id).toBe(searchResponse.id)
      expect(m.response.total).toBe(searchResponse.total)
    }
  })

  it('observes through XHR', async () => {
    const { win, Xhr } = makeWin(async () => jsonResponse({}))
    const post = vi.fn()
    installTap(win, post)
    const x = new (win as Window & typeof globalThis).XMLHttpRequest() as unknown as InstanceType<typeof Xhr>
    x.open('GET', '/api/trade2/fetch/a,b')
    x.send()
    x.finish(JSON.stringify(fetchFixture))
    expect(x.responseText).toBe(JSON.stringify(fetchFixture))
    expect(post).toHaveBeenCalledTimes(1)
    expect((post.mock.calls[0][0] as TapMessage).kind).toBe('fetch')
  })

  it('ignores non-trade URLs and other origins', async () => {
    const { win } = makeWin(async () => jsonResponse(fetchFixture))
    const post = vi.fn()
    installTap(win, post)
    await win.fetch(`${ORIGIN}/api/profile`)
    await win.fetch('https://evil.example/api/trade/fetch/a')
    await flush()
    expect(post).not.toHaveBeenCalled()
  })

  it('passes a rejection through unchanged', async () => {
    const err = new Error('boom')
    const { win } = makeWin(() => Promise.reject(err))
    installTap(win, vi.fn())
    await expect(win.fetch(`${ORIGIN}/api/trade/fetch/a`)).rejects.toBe(err)
  })

  it('swallows post errors and non-JSON bodies', async () => {
    const { win } = makeWin(async () => new Response('<html>', { status: 200 }))
    const post = vi.fn(() => {
      throw new Error('x')
    })
    installTap(win, post)
    const res = await win.fetch(`${ORIGIN}/api/trade/fetch/a`)
    expect(await res.text()).toBe('<html>')
    await flush()
  })

  it('uninstall restores the originals', () => {
    const orig = vi.fn(async () => jsonResponse({}))
    const { win } = makeWin(orig)
    const off = installTap(win, vi.fn())
    expect(win.fetch).not.toBe(orig)
    off()
    expect(win.fetch).toBe(orig)
  })

  it('does not unhook wrappers that someone else re-wrapped, and stops posting after uninstall', async () => {
    const { win, Xhr } = makeWin(async () => jsonResponse(fetchFixture))
    const post = vi.fn()
    const off = installTap(win, post)
    const ours = win.fetch
    const theirs = (async (...a: Parameters<typeof fetch>) => ours(...a)) as typeof fetch
    win.fetch = theirs
    // in-flight fetch + xhr, then uninstall before they resolve
    const pending = win.fetch(`${ORIGIN}/api/trade/fetch/a`)
    const x = new (win as Window & typeof globalThis).XMLHttpRequest() as unknown as InstanceType<typeof Xhr>
    x.open('GET', '/api/trade/fetch/a')
    x.send()
    off()
    expect(win.fetch).toBe(theirs)
    x.finish(JSON.stringify(fetchFixture))
    await pending
    await flush()
    expect(post).not.toHaveBeenCalled()
  })

  it('reads the search body from a Request object', async () => {
    // like a real fetch, the underlying implementation consumes the Request body
    const { win } = makeWin(async (input) => {
      await (input as Request).text()
      return jsonResponse(searchResponse)
    })
    const post = vi.fn()
    installTap(win, post)
    const req = new Request(`${ORIGIN}/api/trade/search/poe2/Standard`, {
      method: 'POST',
      body: JSON.stringify(searchRequest),
    })
    await win.fetch(req)
    await flush()
    const m = post.mock.calls[0][0] as TapMessage
    expect(m.kind === 'search' && m.request).toEqual(searchRequest)
  })

  it('search messages carry result ids (capped at 1000)', async () => {
    const big = { id: 'q', total: 5000, result: Array.from({ length: 1200 }, (_, i) => `id${i}`) }
    const { win } = makeWin(async () => jsonResponse(big))
    const post = vi.fn()
    installTap(win, post)
    await win.fetch(`${ORIGIN}/api/trade/search/poe2/Standard`, { method: 'POST', body: '{}' })
    await flush()
    const m = post.mock.calls[0][0] as TapMessage
    expect(m.kind === 'search' && m.response.result).toHaveLength(1000)
    expect(m.kind === 'search' && m.response.id).toBe('q')
  })

  it('restores XHR open/send on uninstall, keeps a foreign re-wrap', () => {
    const { win, Xhr } = makeWin(async () => jsonResponse({}))
    const origOpen = Xhr.prototype.open
    const origSend = Xhr.prototype.send
    const off = installTap(win, vi.fn())
    expect(Xhr.prototype.open).not.toBe(origOpen)
    off()
    expect(Xhr.prototype.open).toBe(origOpen)
    expect(Xhr.prototype.send).toBe(origSend)

    const off2 = installTap(win, vi.fn())
    const foreign = function (this: unknown) {}
    Xhr.prototype.send = foreign as never
    off2()
    expect(Xhr.prototype.send).toBe(foreign)
    expect(Xhr.prototype.open).toBe(origOpen)
  })

  it('posts route messages on pushState, replaceState and popstate; uninstall restores', () => {
    const { win } = makeWin(async () => jsonResponse({}))
    const w = win as unknown as { popListeners: Array<() => void>; history: History }
    const origPush = w.history.pushState
    const post = vi.fn()
    const off = installTap(win, post)
    w.history.pushState(null, '', '/trade/search/Standard/abc')
    expect(post).toHaveBeenLastCalledWith({
      source: 'scalpel-trade-tap',
      kind: 'route',
      url: `${ORIGIN}/trade/search/Standard/abc`,
    })
    w.history.replaceState(null, '', '/trade/search/Standard/def')
    expect((post.mock.calls[1][0] as { url: string }).url).toBe(`${ORIGIN}/trade/search/Standard/def`)
    for (const cb of w.popListeners) cb()
    expect(post).toHaveBeenCalledTimes(3)
    off()
    expect(w.history.pushState).toBe(origPush)
    expect(w.popListeners).toHaveLength(0)
  })
})

/** Firefox does this to an open tab when it updates the extension. */
describe('a second tap in the same page', () => {
  const LIVE = '/api/trade2/live/poe2/Standard/Ab12'
  const REQUEST = { query: { stats: [] } }
  const setup = () => {
    const { win, Socket } = makeWin(async (url) =>
      String(url).includes('/fetch/')
        ? jsonResponse(fetchFixture)
        : jsonResponse({ id: 'Ab12', total: 2, result: ['a', 'b'] }),
    )
    const post = vi.fn()
    const page = win as Window & typeof globalThis
    const { messageListeners } = win as unknown as { messageListeners: Array<(e: unknown) => void> }
    const ask = async (kind: string) => {
      for (const cb of [...messageListeners])
        cb({ source: win, origin: ORIGIN, data: { source: 'scalpel-trade-tap', kind } })
      await flush()
    }
    const search = async () => {
      await win.fetch(`${ORIGIN}/api/trade2/search/poe2/Standard`, { method: 'POST', body: JSON.stringify(REQUEST) })
      await flush()
    }
    const openLive = () => {
      const s = new page.WebSocket(LIVE) as unknown as InstanceType<typeof Socket>
      s.opens()
    }
    return { win: page, post, ask, search, openLive, kinds: () => post.mock.calls.map(([m]) => m.kind) }
  }

  it('sends everything once', async () => {
    const { win, post, search, openLive, kinds } = setup()
    installTap(win, post)
    installTap(win, post)
    await search()
    await win.fetch(`${ORIGIN}/api/trade2/fetch/a`)
    await flush()
    openLive()
    win.history.pushState(null, '', '/trade2/search/poe2/Standard/Ab12')
    expect(kinds()).toEqual(['search', 'fetch', 'live', 'route'])
  })

  it('still knows the lookup, the last search and the live socket from before', async () => {
    const { win, post, ask, search, openLive } = setup()
    installTap(win, post)
    await win.fetch(`${ORIGIN}/api/trade2/search/poe2/Standard/Ab12`)
    await search()
    openLive()
    post.mockClear()
    installTap(win, post)
    await ask('lookup?')
    await ask('sync')
    expect(post.mock.calls.map(([m]) => m)).toEqual([
      { source: 'scalpel-trade-tap', kind: 'lookup', lookup: { status: 200, retryAfter: null, message: '' } },
      { source: 'scalpel-trade-tap', kind: 'live', url: LIVE, results: ['a', 'b'], request: REQUEST },
    ])
  })

  it('starts again after an uninstall', async () => {
    const { win, post, search, kinds } = setup()
    installTap(win, post)()
    installTap(win, post)
    await search()
    expect(kinds()).toEqual(['search'])
  })

  it('still taps when the page has something else under the key, or has locked it', async () => {
    for (const spot of [{ value: 'theirs', writable: true }, { value: undefined }]) {
      const { win, post, search, kinds } = setup()
      Object.defineProperty(win, TAP_KEY, spot)
      const off = installTap(win, post)
      await search()
      expect(kinds()).toEqual(['search'])
      expect(off).not.toThrow()
    }
  })
})

describe('installTap live socket', () => {
  const LIVE = '/api/trade2/live/poe2/Standard/Ab12'
  const setup = () => {
    const { win, Socket } = makeWin(async () => jsonResponse({ id: 'Ab12', total: 2, result: ['a', 'b'] }))
    const post = vi.fn()
    const off = installTap(win, post)
    const { messageListeners } = win as unknown as { messageListeners: Array<(e: unknown) => void> }
    const open = (url: string | URL) => {
      const s = new (win as Window & typeof globalThis).WebSocket(url) as unknown as InstanceType<typeof Socket>
      s.opens()
      return s
    }
    const say = (e: Record<string, unknown> = {}) => {
      const data = { source: 'scalpel-trade-tap', kind: 'sync' }
      for (const cb of [...messageListeners]) cb({ source: win, origin: ORIGIN, data, ...e })
    }
    const search = async () => {
      await win.fetch(`${ORIGIN}/api/trade2/search/poe2/Standard`, { method: 'POST', body: JSON.stringify(REQUEST) })
      await flush()
      post.mockClear()
    }
    return { win: win as Window & typeof globalThis, Socket, post, off, open, say, search, messageListeners }
  }
  const message = (results: string[] = [], url = LIVE, request: unknown = null) => ({
    source: 'scalpel-trade-tap',
    kind: 'live',
    url,
    results,
    request,
  })
  const REQUEST = { query: { stats: [] } }

  it('posts a live message when a live socket opens', () => {
    const { win, post } = setup()
    const s = new win.WebSocket(`wss://www.pathofexile.com${LIVE}`)
    expect(post).not.toHaveBeenCalled()
    s.dispatchEvent(new Event('open'))
    s.dispatchEvent(new Event('open'))
    expect(post.mock.calls).toEqual([[message()]])
  })

  it('also takes a URL object and the PoE1 path', () => {
    const { post, open } = setup()
    open(new URL('wss://www.pathofexile.com/api/trade/live/Standard/Ab12'))
    expect(post).toHaveBeenCalledWith(message([], '/api/trade/live/Standard/Ab12'))
  })

  it('a relative live address counts', () => {
    const { post, open } = setup()
    open(LIVE)
    open(`https://www.pathofexile.com${LIVE}`)
    expect(post.mock.calls).toEqual([[message()], [message()]])
  })

  it('carries the results and the request of the search it belongs to, and only of that one', async () => {
    const { post, open, search } = setup()
    await search()
    open(LIVE)
    open(LIVE.replace('Ab12', 'Zz99'))
    expect(post.mock.calls).toEqual([[message(['a', 'b'], LIVE, REQUEST)], [message([], LIVE.replace('Ab12', 'Zz99'))]])
  })

  it("answers sync with the open live socket and its search's results", async () => {
    const { post, open, say, search } = setup()
    await search()
    open(LIVE.replace('Ab12', 'Zz99'))
    open(LIVE)
    post.mockClear()
    say()
    expect(post.mock.calls).toEqual([[message(['a', 'b'], LIVE, REQUEST)]])
  })

  it('answers nothing when no live socket is open or it has closed', () => {
    const { win, post, open, say } = setup()
    say()
    new win.WebSocket(LIVE)
    say()
    open('wss://example.com/x')
    say()
    const s = open(LIVE)
    post.mockClear()
    s.readyState = 3
    say()
    expect(post).not.toHaveBeenCalled()
  })

  it('answers only sync, only from this page, until uninstalled', () => {
    const { post, open, say, off, messageListeners } = setup()
    open(LIVE)
    post.mockClear()
    say({ source: {} })
    say({ origin: 'https://evil.example' })
    say({ data: null })
    say({ data: { source: 'other', kind: 'sync' } })
    say({ data: message() })
    expect(post).not.toHaveBeenCalled()
    off()
    expect(messageListeners).toHaveLength(0)
  })

  it("never runs a page subclass's own addEventListener from its constructor", () => {
    const { win, post } = setup()
    const spy = vi.fn()
    class Sub extends win.WebSocket {
      override addEventListener = spy
    }
    class Proto extends win.WebSocket {}
    Proto.prototype.addEventListener = spy
    new Sub(LIVE)
    const s = new Proto(LIVE)
    expect(spy).not.toHaveBeenCalled()
    s.dispatchEvent(new Event('open'))
    expect(post).toHaveBeenCalledOnce()
  })

  it('ignores other sockets', () => {
    const { post, open } = setup()
    open('wss://example.com/x')
    open(`wss://example.com${LIVE}`)
    open(`ws://www.pathofexile.com${LIVE}`)
    open('wss://www.pathofexile.com/api/chat')
    open('::nonsense::')
    expect(post).not.toHaveBeenCalled()
  })

  it('the wrapped constructor still builds the real socket', () => {
    const { win, Socket } = setup()
    const url = { toString: vi.fn(() => `wss://www.pathofexile.com${LIVE}`) } as unknown as string
    const s = new win.WebSocket(url, ['p'])
    expect(s).toBeInstanceOf(Socket)
    expect(s).toBeInstanceOf(win.WebSocket)
    expect((s as unknown as { protocols: unknown }).protocols).toEqual(['p'])
    // By the browser itself.
    expect(url.toString).toHaveBeenCalledOnce()
    expect(win.WebSocket.OPEN).toBe(1)
    class Sub extends win.WebSocket {}
    expect(new Sub('wss://example.com/x')).toBeInstanceOf(Sub)
  })

  it('posts nothing after uninstall', () => {
    const { win, post, off } = setup()
    const s = new win.WebSocket(`wss://www.pathofexile.com${LIVE}`)
    off()
    s.dispatchEvent(new Event('open'))
    expect(post).not.toHaveBeenCalled()
  })

  it('uninstall restores WebSocket, keeps a foreign re-wrap', () => {
    const { win, Socket, off } = setup()
    expect(win.WebSocket).not.toBe(Socket)
    off()
    expect(win.WebSocket).toBe(Socket)
    const off2 = installTap(win, vi.fn())
    const foreign = class {} as unknown as typeof WebSocket
    win.WebSocket = foreign
    off2()
    expect(win.WebSocket).toBe(foreign)
  })
})
