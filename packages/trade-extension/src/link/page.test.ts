// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Handoff } from '@shared/trade-link/protocol'
import type { PagePort } from './client'
import type { PageLiveMessage } from './live'
import { startPageLink } from './page'

const URL1 = 'https://www.pathofexile2.com/trade/search/Dawn/abc'

function fakePort() {
  let gone: () => void = () => {}
  let receive: (m: unknown) => void = () => {}
  const port = {
    postMessage: vi.fn(),
    onMessage: (cb: (m: unknown) => void) => {
      receive = cb
    },
    onDisconnect: (cb: () => void) => {
      gone = cb
    },
    disconnect: vi.fn(),
  } satisfies PagePort
  /** The browser cut the port. `receive` is the background posting to the page. */
  return { port, cut: () => gone(), receive: (m: unknown) => receive(m) }
}

const setVisibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const focus = () => window.dispatchEvent(new Event('focus'))

let link: ReturnType<typeof startPageLink> | null = null
function start(connect: () => PagePort, more: { getUrl?: () => string; onHandoff?: (h: Handoff | null) => void } = {}) {
  link = startPageLink({ win: window, connect, getUrl: () => URL1, onHandoff: () => {}, ...more })
  return link
}
afterEach(() => {
  link?.stop()
  link = null
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('startPageLink', () => {
  it('opens one port and wakes on load, focus and becoming visible', () => {
    const { port } = fakePort()
    const connect = vi.fn(() => port)
    start(connect)
    expect(port.postMessage).toHaveBeenLastCalledWith({
      type: 'wake',
      url: URL1,
      firstUrl: expect.any(String),
      served: false,
    })
    focus()
    window.dispatchEvent(new Event('pageshow'))
    setVisibility('hidden')
    expect(port.postMessage).toHaveBeenCalledTimes(3)
    setVisibility('visible')
    expect(port.postMessage).toHaveBeenCalledTimes(4)
    expect(connect).toHaveBeenCalledOnce()
  })

  it('opens a new port on focus when the old one is gone, not before', () => {
    const [a, b] = [fakePort(), fakePort()]
    const connect = vi.fn<() => PagePort>().mockReturnValueOnce(a.port).mockReturnValueOnce(b.port)
    const l = start(connect)
    a.cut()
    l.routeChanged()
    expect(connect).toHaveBeenCalledOnce()
    focus()
    expect(b.port.postMessage).toHaveBeenCalledOnce()
    // The old port's late event must not cut the new one.
    a.cut()
    focus()
    expect(connect).toHaveBeenCalledTimes(2)
  })

  it('a page back from the back/forward cache opens a new port, though the old one never said it was gone', () => {
    const [a, b] = [fakePort(), fakePort()]
    const connect = vi.fn<() => PagePort>().mockReturnValueOnce(a.port).mockReturnValueOnce(b.port)
    start(connect)
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))
    expect(connect).toHaveBeenCalledTimes(2)
    expect(b.port.postMessage).toHaveBeenCalledOnce()
    expect(a.port.postMessage).toHaveBeenCalledOnce()
  })

  it('a port that throws on post is replaced on the next focus', () => {
    const [a, b] = [fakePort(), fakePort()]
    a.port.postMessage.mockImplementation(() => {
      throw new Error('disconnected port')
    })
    const connect = vi.fn<() => PagePort>().mockReturnValueOnce(a.port).mockReturnValueOnce(b.port)
    start(connect)
    focus()
    expect(b.port.postMessage).toHaveBeenCalledOnce()
  })

  it('wakes through the open port when the route changes', () => {
    const { port } = fakePort()
    start(() => port).routeChanged()
    expect(port.postMessage).toHaveBeenCalledTimes(2)
  })

  it('stops quietly when the extension was updated', () => {
    const connect = vi.fn(() => {
      throw new Error('Extension context invalidated.')
    })
    const l = start(connect)
    for (let i = 0; i < 10; i++) focus()
    l.routeChanged()
    expect(connect).toHaveBeenCalledOnce()
  })

  it('stop() closes the port, and a link started again opens a fresh one', () => {
    const [a, b] = [fakePort(), fakePort()]
    const connect = vi.fn<() => PagePort>().mockReturnValueOnce(a.port).mockReturnValueOnce(b.port)
    start(connect).stop()
    expect(a.port.disconnect).toHaveBeenCalledOnce()
    start(connect)
    expect(connect).toHaveBeenCalledTimes(2)
    expect(b.port.postMessage).toHaveBeenCalledOnce()
    expect(b.port.disconnect).not.toHaveBeenCalled()
  })

  it('stop() survives a port that throws on disconnect', () => {
    const { port } = fakePort()
    port.disconnect.mockImplementation(() => {
      throw new Error('already gone')
    })
    expect(() => start(() => port).stop()).not.toThrow()
  })

  it('stop() ends the wakes', () => {
    const { port } = fakePort()
    const connect = vi.fn(() => port)
    const l = start(connect)
    l.stop()
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))
    expect(connect).toHaveBeenCalledOnce()
    focus()
    l.routeChanged()
    expect(port.postMessage).toHaveBeenCalledOnce()
  })

  it('clears the card when the search changes', () => {
    const { port, receive } = fakePort()
    const onHandoff = vi.fn()
    let url = URL1
    const l = start(() => port, { getUrl: () => url, onHandoff })
    const h: Handoff = {
      game: 'poe2',
      slug: 'abc',
      name: 'Doom Loop',
      baseType: 'Ruby Ring',
      rarity: 'Rare',
      filters: [],
    }
    receive({ type: 'handoff', handoff: h })
    expect(onHandoff).toHaveBeenLastCalledWith(h)
    // Going live on the same search keeps it.
    url = `${URL1}/live`
    l.routeChanged()
    expect(onHandoff).toHaveBeenCalledTimes(1)
    url = 'https://www.pathofexile2.com/trade/search/Dawn/other'
    l.routeChanged()
    expect(onHandoff).toHaveBeenLastCalledWith(null)
    expect(onHandoff).toHaveBeenCalledTimes(2)
    l.routeChanged()
    expect(onHandoff).toHaveBeenCalledTimes(2)
  })

  it('clears the card when the search is cleared, leaving no slug', () => {
    const { port, receive } = fakePort()
    const onHandoff = vi.fn()
    let url = URL1
    const l = start(() => port, { getUrl: () => url, onHandoff })
    const h: Handoff = { game: 'poe2', slug: 'abc', name: '', baseType: '', rarity: '', filters: [] }
    receive({ type: 'handoff', handoff: h })
    url = 'https://www.pathofexile2.com/trade/search/Dawn'
    l.routeChanged()
    expect(onHandoff).toHaveBeenLastCalledWith(null)
  })

  it('ignores a handoff for another search, and anything malformed', () => {
    const { port, receive } = fakePort()
    const onHandoff = vi.fn()
    start(() => port, { onHandoff })
    const h: Handoff = { game: 'poe2', slug: 'zzz', name: '', baseType: '', rarity: '', filters: [] }
    receive({ type: 'handoff', handoff: h })
    receive({ type: 'handoff', handoff: { ...h, slug: 'abc', game: 'poe1' } })
    receive({ type: 'handoff', handoff: { slug: 'abc' } })
    receive(null)
    expect(onHandoff).not.toHaveBeenCalled()
  })

  it('wakes with the URL the page first loaded at', () => {
    const { port } = fakePort()
    const spy = vi
      .spyOn(window.performance, 'getEntriesByType')
      .mockReturnValue([{ name: 'https://www.pathofexile2.com/trade/search/Dawn/first' } as PerformanceEntry])
    start(() => port)
    expect(port.postMessage).toHaveBeenLastCalledWith({
      type: 'wake',
      url: URL1,
      firstUrl: 'https://www.pathofexile2.com/trade/search/Dawn/first',
      served: false,
    })
    spy.mockRestore()
  })

  it('says it had a card in every later wake, on a new port too', () => {
    const [a, b] = [fakePort(), fakePort()]
    const connect = vi.fn<() => PagePort>().mockReturnValueOnce(a.port).mockReturnValueOnce(b.port)
    const l = start(connect)
    expect(a.port.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ served: false }))
    const h: Handoff = { game: 'poe2', slug: 'abc', name: '', baseType: '', rarity: '', filters: [] }
    a.receive({ type: 'handoff', handoff: h })
    focus()
    expect(a.port.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ served: true }))
    // The back/forward cache: the old port is gone, the page's memory is not.
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))
    expect(b.port.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ served: true }))
    // Dismissed or not, it still had one.
    l.routeChanged()
    expect(b.port.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ served: true }))
  })

  it('a handoff for another search does not count as a card', () => {
    const { port, receive } = fakePort()
    start(() => port)
    receive({
      type: 'handoff',
      handoff: { game: 'poe2', slug: 'zzz', name: '', baseType: '', rarity: '', filters: [] },
    })
    focus()
    expect(port.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ served: false }))
  })

  describe('sendLive', () => {
    const live: PageLiveMessage = { type: 'live', game: 'poe2', league: 'Dawn', slug: 'abc', listings: [] }
    const wakeMsg = expect.objectContaining({ type: 'wake', url: URL1 })

    it('posts on the open port, without another wake', () => {
      const { port } = fakePort()
      const connect = vi.fn(() => port)
      start(connect).sendLive(live)
      expect(port.postMessage.mock.calls).toEqual([[wakeMsg], [live]])
      expect(connect).toHaveBeenCalledOnce()
    })

    it('opens a port when there is none, and says where the page is first', () => {
      const [a, b] = [fakePort(), fakePort()]
      const connect = vi.fn<() => PagePort>().mockReturnValueOnce(a.port).mockReturnValueOnce(b.port)
      const l = start(connect)
      a.cut()
      l.sendLive(live)
      expect(b.port.postMessage.mock.calls).toEqual([[wakeMsg], [live]])
      expect(a.port.postMessage).toHaveBeenCalledOnce()
    })

    it('uses a new port when the old one turns out to be dead', () => {
      const [a, b] = [fakePort(), fakePort()]
      const connect = vi.fn<() => PagePort>().mockReturnValueOnce(a.port).mockReturnValueOnce(b.port)
      const l = start(connect)
      a.port.postMessage.mockImplementation(() => {
        throw new Error('disconnected port')
      })
      l.sendLive(live)
      expect(b.port.postMessage.mock.calls).toEqual([[wakeMsg], [live]])
    })

    it('does nothing after stop(), or once the extension was updated', () => {
      const { port } = fakePort()
      const connect = vi.fn<() => PagePort>().mockReturnValueOnce(port)
      const l = start(connect)
      l.stop()
      l.sendLive(live)
      expect(connect).toHaveBeenCalledOnce()

      const gone = vi.fn(() => {
        throw new Error('Extension context invalidated.')
      })
      const dead = start(gone)
      dead.sendLive(live)
      expect(gone).toHaveBeenCalledOnce()
    })
  })
})
