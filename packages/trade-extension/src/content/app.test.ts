// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRegroupSimilars } from '../enhancers/regroup-similars'
import type { PagePort } from '../link/client'
import type { MountSidebar } from '../sidebar/contract'
import { RAIL_WIDTH } from '../sidebar/layout'
import { defaultSettings } from '../settings/store'
import { createSettingsStore } from '../settings/store'
import { createMemoryStorage } from '../storage/memory-kv'
import { TAP_SOURCE } from '../tap/messages'
import { installTap } from '../tap/tap'
import { type ContentApp, startContentApp } from './app'
import { type Enhancer, isEnabled } from './enhancers'
import { featureHealth } from './health'
import { SIDEBAR_HOST_ID } from './sidebar-host'
import { buildResults, listing, makeCtx } from './test-helpers'

/** jsdom serves localhost; the app sees the same path on pathofexile2.com. */
const asPoe2 = () => window.location.href.replace(window.location.origin, 'https://pathofexile2.com')

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const host = () => document.getElementById(SIDEBAR_HOST_ID)
/** Opens the sidebar on its first page, and closes it again. */
const bookmarksButton = () => host()?.shadowRoot?.querySelector('.st-rail-btn') as HTMLButtonElement

function fakeBundle() {
  const unmount = vi.fn()
  const mountFn = vi.fn<MountSidebar>((h) => {
    const el = h.win.document.createElement('div')
    el.className = 'fake-panel'
    h.container.appendChild(el)
    return () => {
      unmount()
      el.remove()
    }
  })
  return { unmount, mountFn, load: vi.fn(async () => mountFn) }
}

const linkPort = {
  postMessage: vi.fn(),
  onMessage: (_cb: (m: unknown) => void) => {},
  onDisconnect: () => {},
  disconnect: vi.fn(),
} satisfies PagePort
const connectLink = vi.fn(() => linkPort)

let app: ContentApp | null = null
function start(load: () => Promise<MountSidebar>, storage = createMemoryStorage()) {
  app = startContentApp({
    win: window,
    kv: storage.kv,
    hub: storage.hub,
    loadSidebar: load,
    requestSelectors: async () => null,
    rebuildQuery: async () => null,
    connectLink,
    getUrl: asPoe2,
    enhancers: () => [],
  })
  return app
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  document.body.innerHTML = ''
  document.body.removeAttribute('style')
  history.replaceState({}, '', '/home')
  sessionStorage.clear()
})
afterEach(() => {
  app?.stop()
  app = null
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  featureHealth.setState({ failures: {} })
  history.replaceState({}, '', '/')
})

describe('content app lifecycle (R31)', () => {
  it('a page load in the same tab keeps the sidebar open; a new tab starts closed', async () => {
    history.replaceState({}, '', '/trade/search/poe2/Standard')
    const first = fakeBundle()
    start(first.load)
    await flush()
    expect(first.load).not.toHaveBeenCalled()
    bookmarksButton().click()
    await flush()
    expect(first.mountFn).toHaveBeenCalledOnce()
    app?.stop()

    const second = fakeBundle()
    start(second.load)
    await flush()
    expect(second.mountFn).toHaveBeenCalledOnce()
    bookmarksButton().click()
    await flush()
    app?.stop()

    const closed = fakeBundle()
    start(closed.load)
    await flush()
    expect(closed.load).not.toHaveBeenCalled()
  })

  it('colors the page with the saved theme, and follows a change from another tab', async () => {
    const storage = createMemoryStorage()
    const otherTab = createSettingsStore({ kv: storage.kv, hub: storage.hub })
    await otherTab.hydrate()
    otherTab.getState().update({ theme: 'game' })
    await flush()
    history.replaceState({}, '', '/trade/search/poe2/Standard')
    start(fakeBundle().load, storage)
    await flush()
    expect(host()?.dataset.theme).toBe('poe2')
    otherTab.getState().update({ theme: 'mono' })
    await flush()
    expect(host()?.dataset.theme).toBe('mono')
    otherTab.dispose()
  })

  it('home -> trade (pushState) -> home: the sidebar appears, then disappears without a trace', async () => {
    const { load } = fakeBundle()
    start(load)
    await flush()
    expect(host()).toBeNull()
    expect(document.body.hasAttribute('style')).toBe(false)

    history.pushState({}, '', '/trade/search/poe2/Standard/abc')
    await flush()
    expect(host()).not.toBeNull()
    expect(document.body.style.marginRight).toBe(`${RAIL_WIDTH}px`)

    history.pushState({}, '', '/home')
    await flush()
    expect(host()).toBeNull()
    expect(document.body.hasAttribute('style')).toBe(false)
  })

  it('comes back when the route returns, and an open panel unmounts on the way out', async () => {
    const { load, unmount } = fakeBundle()
    history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
    start(load)
    await flush()
    bookmarksButton().click()
    await flush()
    expect(document.querySelector(`#${SIDEBAR_HOST_ID}`)?.shadowRoot?.querySelector('.fake-panel')).not.toBeNull()

    history.pushState({}, '', '/account/view-profile/x')
    await flush()
    expect(host()).toBeNull()
    expect(unmount).toHaveBeenCalledOnce()
    expect(document.body.hasAttribute('style')).toBe(false)

    // Back on the trade site: the tab keeps its own open state (R32).
    history.pushState({}, '', '/trade/exchange/poe2/Standard')
    await flush()
    expect(host()).not.toBeNull()
    expect(load).toHaveBeenCalledTimes(2)
    expect(document.body.style.marginRight).not.toBe(`${RAIL_WIDTH}px`)
  })

  it('wakes the Scalpel link on load and on route changes, until stopped', async () => {
    history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
    linkPort.postMessage.mockClear()
    const a = start(fakeBundle().load)
    expect(linkPort.postMessage).toHaveBeenCalledOnce()
    await flush()
    linkPort.postMessage.mockClear()
    history.pushState({}, '', '/trade/search/poe2/Standard/def')
    expect(linkPort.postMessage).toHaveBeenLastCalledWith({
      type: 'wake',
      url: asPoe2(),
      firstUrl: expect.any(String),
      served: false,
    })
    expect(linkPort.postMessage).toHaveBeenCalledOnce()
    a.stop()
    window.dispatchEvent(new Event('focus'))
    expect(linkPort.postMessage).toHaveBeenCalledOnce()
  })

  it("keeps Scalpel's price check for a closed sidebar, and takes it down when the search changes", async () => {
    history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
    let receive: (m: unknown) => void = () => {}
    connectLink.mockReturnValueOnce({
      ...linkPort,
      onMessage: (cb) => {
        receive = cb
      },
    })
    const bundle = fakeBundle()
    start(bundle.load)
    await flush()
    const handoff = { game: 'poe2', slug: 'abc', name: 'Doom Loop', baseType: 'Ruby Ring', rarity: 'Rare', filters: [] }
    receive({ type: 'handoff', handoff })
    // Closed: the card doesn't open the sidebar, it waits for the user to.
    expect(bundle.load).not.toHaveBeenCalled()
    bookmarksButton().click()
    await flush()
    const store = bundle.mountFn.mock.calls[0][0].fromScalpel
    expect(store.getState().handoff).toEqual(handoff)
    history.pushState({}, '', '/trade/search/poe2/Standard/def')
    expect(store.getState().handoff).toBeNull()
  })

  it('closes the link when the route leaves /trade, and opens a new one when it comes back', async () => {
    history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
    connectLink.mockClear()
    linkPort.disconnect.mockClear()
    start(fakeBundle().load)
    await flush()
    expect(connectLink).toHaveBeenCalledOnce()
    history.pushState({}, '', '/home')
    expect(linkPort.disconnect).toHaveBeenCalledOnce()
    linkPort.postMessage.mockClear()
    window.dispatchEvent(new Event('focus'))
    expect(linkPort.postMessage).not.toHaveBeenCalled()
    history.pushState({}, '', '/trade/search/poe2/Standard/abc')
    expect(connectLink).toHaveBeenCalledTimes(2)
    expect(linkPort.postMessage).toHaveBeenCalledOnce()
  })

  it('links only once the page is under /trade', async () => {
    linkPort.postMessage.mockClear()
    start(fakeBundle().load)
    await flush()
    window.dispatchEvent(new Event('focus'))
    history.pushState({}, '', '/forum')
    expect(linkPort.postMessage).not.toHaveBeenCalled()
    history.pushState({}, '', '/trade')
    expect(linkPort.postMessage).toHaveBeenCalledOnce()
  })

  describe('live search', () => {
    const SOCKET_PATH = '/api/trade2/live/poe2/Standard/abc'
    /** The page-world tap speaking. */
    const tap = (m: Record<string, unknown>) =>
      window.dispatchEvent(new MessageEvent('message', { source: window, data: { source: TAP_SOURCE, ...m } }))
    const search = (...ids: string[]) =>
      tap({
        kind: 'search',
        url: '/api/trade2/search/poe2/Standard',
        request: { query: { stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1' }] }] } },
        response: { id: 'abc', total: ids.length, result: ids },
      })
    const socketOpens = () => tap({ kind: 'live', url: SOCKET_PATH, results: [], request: null })
    const fetched = (...ids: string[]) =>
      tap({
        kind: 'fetch',
        url: '/api/trade2/fetch/x',
        response: {
          result: ids.map((id) => ({
            id,
            listing: { account: { name: 'acc' }, whisper: '@acc hi', hideout_token: 'secret' },
            item: {
              name: '',
              typeLine: 'Ruby Ring',
              explicitMods: [
                { description: '+41 to Life', hash: 'stat.explicit.stat_1' },
                { description: '+9 to Mana', hash: 'stat.explicit.stat_2' },
              ],
            },
          })),
        },
      })
    const posted = () =>
      linkPort.postMessage.mock.calls.map(([m]) => m as Record<string, unknown>).filter((m) => m.type === 'live')

    it('sends new listings to the background, never search results', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
      linkPort.postMessage.mockClear()
      start(fakeBundle().load)
      await flush()
      search('a', 'b')
      fetched('a', 'b')
      history.pushState({}, '', '/trade/search/poe2/Standard/abc/live')
      socketOpens()
      fetched('c')
      await flush()
      expect(posted()).toHaveLength(1)
      expect(posted()[0]).toMatchObject({
        game: 'poe2',
        league: 'Standard',
        slug: 'abc',
        listings: [{ id: 'c', baseType: 'Ruby Ring', matched: [{ text: '+41 to Life', kind: 'explicit' }] }],
      })
      expect(JSON.stringify(posted())).not.toMatch(/secret|whisper/)
    })

    it('a muted search sends nothing, even when listings arrive before the settings', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc/live')
      linkPort.postMessage.mockClear()
      const storage = createMemoryStorage()
      await storage.kv.set('settings', { rev: 1, writer: 'x', data: { ...defaultSettings(), liveMuted: ['abc'] } })
      start(fakeBundle().load, storage)
      socketOpens()
      fetched('c')
      await flush()
      fetched('d')
      await flush()
      expect(posted()).toEqual([])
    })

    it('turning live off and on again waits for the new socket', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc/live')
      linkPort.postMessage.mockClear()
      start(fakeBundle().load)
      await flush()
      socketOpens()
      history.pushState({}, '', '/trade/search/poe2/Standard/abc')
      history.pushState({}, '', '/trade/search/poe2/Standard/abc/live')
      fetched('c')
      await flush()
      expect(posted()).toEqual([])
      socketOpens()
      fetched('d')
      await flush()
      expect(posted()).toHaveLength(1)
    })

    describe('with the real tap in the page', () => {
      let restore = () => {}
      /** The site runs its search, and the tap hears it. */
      let siteSearches = async () => {}
      beforeEach(() => {
        history.replaceState({}, '', '/trade/search/poe2/Standard/abc/live')
        linkPort.postMessage.mockClear()
        class OpenSocket extends EventTarget {
          readyState = 1
          url = `wss://${window.location.host}${SOCKET_PATH}`
        }
        vi.stubGlobal('WebSocket', OpenSocket)
        const query = { stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1' }] }] }
        const response = JSON.stringify({ id: 'abc', total: 1, result: ['a'] })
        vi.stubGlobal('fetch', async () => new Response(response))
        // jsdom leaves the source and origin of a page message empty.
        const post = vi.spyOn(window, 'postMessage').mockImplementation(((data: unknown) => {
          window.dispatchEvent(new MessageEvent('message', { source: window, origin: window.location.origin, data }))
        }) as typeof window.postMessage)
        const uninstall = installTap(window, (m) => window.postMessage(m, window.location.origin))
        siteSearches = async () => {
          await window.fetch('/api/trade2/search/poe2/Standard', { method: 'POST', body: JSON.stringify({ query }) })
          await flush()
        }
        restore = () => {
          uninstall()
          post.mockRestore()
        }
      })
      afterEach(() => restore())
      const siteOpensSocket = () => new WebSocket(SOCKET_PATH).dispatchEvent(new Event('open'))
      const matched = () =>
        posted().map((m) => (m.listings as Array<{ matched: Array<{ text: string }> }>)[0].matched.map((l) => l.text))

      it('a page that loaded at /live with its socket already open still reports', async () => {
        siteOpensSocket()
        start(fakeBundle().load)
        await flush()
        fetched('c')
        await flush()
        expect(posted()).toHaveLength(1)
        expect(matched()).toEqual([[]])
      })

      it('a search answered before the app started still gives matched lines', async () => {
        await siteSearches()
        siteOpensSocket()
        start(fakeBundle().load)
        await flush()
        fetched('a', 'c')
        await flush()
        expect(posted()).toHaveLength(1)
        expect(posted()[0].listings).toMatchObject([{ id: 'c' }])
        expect(matched()).toEqual([['+41 to Life']])
      })

      it("with no known query, the page's filter labels pick the lines", async () => {
        siteOpensSocket()
        start(fakeBundle().load)
        await flush()
        const title = document.createElement('div')
        title.className = 'filter-title'
        title.innerHTML = '<span class="mutate-type">explicit</span> +# to Life'
        document.body.appendChild(title)
        fetched('c')
        await flush()
        expect(matched()).toEqual([['+41 to Life']])
      })

      it('coming back to /live with the socket still open keeps reporting', async () => {
        siteOpensSocket()
        start(fakeBundle().load)
        await flush()
        history.pushState({}, '', '/trade/search/poe2/Standard/abc')
        fetched('c')
        history.pushState({}, '', '/trade/search/poe2/Standard/abc/live')
        fetched('c', 'd')
        await flush()
        expect(posted()).toHaveLength(1)
        expect(posted()[0].listings).toMatchObject([{ id: 'd' }])
      })

      it('a live search goes on when Firefox updates the extension', async () => {
        const old = start(fakeBundle().load)
        await flush()
        await siteSearches()
        siteOpensSocket()
        old.stop()
        const uninstall = installTap(window, (m) => window.postMessage(m, window.location.origin))
        start(fakeBundle().load)
        await flush()
        fetched('a', 'c')
        await flush()
        expect(posted()).toHaveLength(1)
        expect(posted()[0].listings).toMatchObject([{ id: 'c' }])
        expect(matched()).toEqual([['+41 to Life']])
        uninstall()
      })
    })
  })

  it('compacts the header on trade pages only, while the option is on', async () => {
    const storage = createMemoryStorage()
    const settings = createSettingsStore({ kv: storage.kv, hub: storage.hub })
    await settings.hydrate()
    settings.getState().update({ compactHeader: true })
    await flush()
    const compact = () => document.documentElement.hasAttribute('data-st-compact-header')

    history.replaceState({}, '', '/home')
    start(fakeBundle().load, storage)
    await flush()
    expect(compact()).toBe(false)
    history.pushState({}, '', '/trade/settings')
    await flush()
    expect(compact()).toBe(true)
    settings.getState().update({ compactHeader: false })
    await flush()
    expect(compact()).toBe(false)
    settings.getState().update({ compactHeader: true })
    await flush()
    expect(compact()).toBe(true)
    history.pushState({}, '', '/home')
    await flush()
    expect(compact()).toBe(false)
    history.pushState({}, '', '/trade/settings')
    await flush()
    app?.stop()
    expect(compact()).toBe(false)
    settings.dispose()
  })

  describe('after Firefox updated the extension in an open tab', () => {
    /** Firefox kills the old copy without running any of its code, so what it added stays. */
    async function leaveDeadSidebar() {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
      const old = start(fakeBundle().load)
      await flush()
      bookmarksButton().click()
      await flush()
      const dead = host() as HTMLElement
      const style = document.body.getAttribute('style') as string
      old.stop()
      document.body.append(dead)
      document.body.setAttribute('style', style)
      return dead
    }

    it('one sidebar is left, the new one, and it closes to its rail', async () => {
      const dead = await leaveDeadSidebar()
      start(fakeBundle().load)
      await flush()
      expect(document.querySelectorAll(`#${SIDEBAR_HOST_ID}`)).toHaveLength(1)
      expect(host()).not.toBe(dead)
      bookmarksButton().click()
      await flush()
      expect(document.body.style.marginRight).toBe(`${RAIL_WIDTH}px`)
      history.pushState({}, '', '/home')
      await flush()
      expect(host()).toBeNull()
      expect(document.body.hasAttribute('style')).toBe(false)
    })

    it('rows the old copy collapsed show again, without its dead button', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
      const { root, set } = buildResults(['a', 'b', 'c', 'site'])
      document.body.append(root)
      const rows = [...set.children] as HTMLElement[]
      rows[2].style.color = 'red'
      rows[3].style.display = 'none'
      const old = createRegroupSimilars()
      const same = { ...listing('a'), seller: { account: 'x', character: null } }
      for (const r of rows.slice(0, 3)) old.apply(r, same, makeCtx()())
      expect(rows.map((r) => r.style.display)).toEqual(['', 'none', 'none', 'none'])
      expect(set.querySelectorAll('[data-st-regroup]')).toHaveLength(1)

      start(fakeBundle().load)
      // The site hid the last row itself.
      expect(rows.map((r) => r.getAttribute('style'))).toEqual([null, null, 'color: red;', 'display: none;'])
      expect(set.querySelector('[data-st-regroup]')).toBeNull()
    })

    it('the old sidebar goes on a page without one too', async () => {
      await leaveDeadSidebar()
      history.replaceState({}, '', '/home')
      start(fakeBundle().load)
      await flush()
      expect(host()).toBeNull()
      expect(document.body.hasAttribute('style')).toBe(false)
    })
  })

  it('stop() removes the sidebar and the page offset', async () => {
    history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
    const a = start(fakeBundle().load)
    await flush()
    expect(host()).not.toBeNull()
    a.stop()
    app = null
    expect(host()).toBeNull()
    expect(document.body.hasAttribute('style')).toBe(false)
  })

  it('the row observer waits for stored settings, so a disabled feature never prepares as enabled', async () => {
    const storage = createMemoryStorage()
    const base = defaultSettings()
    await storage.kv.set('settings', {
      rev: 1,
      writer: 'test',
      data: { ...base, enhancers: { ...base.enhancers, equivalentPricing: false } },
    })
    document.body.appendChild(buildResults(['a']).root)
    const preparedEnabled: boolean[] = []
    const spy: Enhancer = {
      name: 'equivalentPricing',
      prepare(ctx) {
        preparedEnabled.push(isEnabled(spy, ctx))
      },
      apply() {},
    }
    app = startContentApp({
      win: window,
      kv: storage.kv,
      hub: storage.hub,
      loadSidebar: fakeBundle().load,
      requestSelectors: async () => null,
      rebuildQuery: async () => null,
      connectLink: () => linkPort,
      getUrl: () => 'https://www.pathofexile.com/trade/search/Standard/abc',
      enhancers: () => [spy],
    })
    await flush()
    expect(preparedEnabled.length).toBeGreaterThan(0)
    expect(preparedEnabled).not.toContain(true)
  })
})
