// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import poe2Fetch from '../../test/fixtures/poe2/fetch-response.json'
import { createBookmarksStore } from '../bookmarks/store'
import { createRegroupSimilars } from '../enhancers/regroup-similars'
import type { HistoryChange } from '../history/types'
import type { PagePort } from '../link/client'
import { STAT_FIELD_EVENT, STAT_FIELDS_ASK_EVENT, STAT_FIELDS_EVENT } from '../page/messages'
import { startSearchForm } from '../page/search-form'
import { mountForm } from '../page/test-helpers'
import type { MountSidebar } from '../sidebar/contract'
import { RAIL_WIDTH } from '../sidebar/layout'
import { defaultSettings } from '../settings/store'
import { createSettingsStore } from '../settings/store'
import { createMemoryStorage } from '../storage/memory-kv'
import { TAP_SOURCE } from '../tap/messages'
import { installTap } from '../tap/tap'
import { type ContentApp, type ContentAppDeps, startContentApp } from './app'
import { type Enhancer, isEnabled } from './enhancers'
import { featureHealth } from './health'
import { SIDEBAR_HOST_ID } from './sidebar-host'
import { buildResults, fixtureRows, listing, makeCtx } from './test-helpers'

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
const requestItemMods = vi.fn(
  async (): Promise<unknown> => ({ status: 'filtered', label: 'Jewel', hide: ['a'], keep: [], spare: 300 }),
)

const requestStatTiers = vi.fn(async (): Promise<unknown> => {
  const tiers = [{ tier: 1, name: 'Blasting', ilvl: 65, min: 26.5, max: 30, text: '20–24 · 33–36' }]
  const sections = [{ affix: 'prefix', with: null, source: null, tiers }]
  return { status: 'tiers', groups: [{ label: null, sections }] }
})

const requestAffixes = vi.fn(async (): Promise<unknown> => null)
const requestUniqueRolls = vi.fn(
  async (): Promise<unknown> => ({ status: 'rolls', rolls: { 'explicit.life': { min: 50, max: 60, decimals: 0 } } }),
)

const requestCopyText = vi.fn(async (): Promise<unknown> => 'Item Class: Bows')
const learnItemMods = vi.fn(async (): Promise<unknown> => ({ learned: 0, mods: 0, hidden: [] }))

const changeHistory = vi.fn(async (_c: HistoryChange): Promise<unknown> => ({ error: null }))
const shareFinds = vi.fn()
/** What the background would call. */
let showInPage = (_id: string) => {}
const offShowListing = vi.fn()

let app: ContentApp | null = null
function start(load: () => Promise<MountSidebar>, storage = createMemoryStorage(), over: Partial<ContentAppDeps> = {}) {
  app = startContentApp({
    win: window,
    kv: storage.kv,
    hub: storage.hub,
    loadSidebar: load,
    requestSelectors: async () => null,
    rebuildQuery: async () => null,
    requestItemMods,
    requestStatTiers,
    requestAffixes,
    requestUniqueRolls,
    learnItemMods,
    requestCopyText,
    connectLink,
    shareFinds,
    changeHistory,
    onShowListing: (cb) => {
      showInPage = cb
      return offShowListing
    },
    getUrl: asPoe2,
    enhancers: () => [],
    ...over,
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

    it('the sidebar gets what the site loaded, without listings whose rows are gone', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
      const { load, mountFn } = fakeBundle()
      start(load)
      await flush()
      bookmarksButton().click()
      await flush()
      const sidebar = mountFn.mock.calls[0][0]
      const ids = () => sidebar.listings.loaded().map((l) => l.id)
      const draw = (...rows: string[]) => {
        document.querySelector('.resultset')?.remove()
        const set = document.body.appendChild(document.createElement('div'))
        set.className = 'resultset'
        for (const id of rows) {
          const row = set.appendChild(document.createElement('div'))
          row.className = 'row'
          row.dataset.id = id
          row.scrollIntoView = vi.fn()
          row.animate = vi.fn()
        }
      }
      search('a', 'b', 'c')
      fetched('a', 'b', 'c')
      draw('a', 'b')
      expect(ids()).toEqual(['a', 'b', 'c'])
      sidebar.showListing('a')
      expect(ids()).toEqual(['a', 'b'])
      expect(document.querySelector<HTMLElement>('[data-id="a"]')?.scrollIntoView).toHaveBeenCalledOnce()

      vi.useFakeTimers()
      try {
        history.pushState({}, '', '/trade/search/poe2/Standard/abc/live')
        fetched('live')
        draw('live')
        vi.advanceTimersByTime(1000)
        expect(ids()).toEqual(['live'])
      } finally {
        vi.useRealTimers()
      }
    })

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

    it('hands every new listing to the shared list, muted or not', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc/live')
      linkPort.postMessage.mockClear()
      shareFinds.mockClear()
      const storage = createMemoryStorage()
      await storage.kv.set('settings', { rev: 1, writer: 'x', data: { ...defaultSettings(), liveMuted: ['abc'] } })
      start(fakeBundle().load, storage)
      await flush()
      search('a')
      socketOpens()
      fetched('a', 'c')
      await flush()
      expect(posted()).toEqual([])
      expect(shareFinds).toHaveBeenCalledOnce()
      expect(shareFinds.mock.calls[0][0]).toMatchObject({
        type: 'liveFound',
        game: 'poe2',
        slug: 'abc',
        url: 'https://pathofexile2.com/trade/search/poe2/Standard/abc/live',
        listings: [{ id: 'c' }],
      })
    })

    it('goes to a listing on the page', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc/live')
      offShowListing.mockClear()
      start(fakeBundle().load)
      const { root, set } = buildResults(['a', 'b'])
      document.body.appendChild(root)
      const rows = [...set.children] as HTMLElement[]
      await flush()
      const scrolled: Element[] = []
      const flashed: Element[] = []
      for (const row of rows) {
        row.scrollIntoView = () => void scrolled.push(row)
        row.animate = () => (flashed.push(row), {}) as Animation
      }
      showInPage(rows[1].getAttribute('data-id') ?? '')
      showInPage('gone')
      expect(scrolled).toEqual([rows[1]])
      expect(flashed).toEqual([rows[1]])
      app?.stop()
      expect(offShowListing).toHaveBeenCalled()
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

  it('adds a mod from a listing, then searches with the bar, until the setting is off', async () => {
    const storage = createMemoryStorage()
    const settings = createSettingsStore({ kv: storage.kv, hub: storage.hub })
    await settings.hydrate()
    history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
    const raw = poe2Fetch.result[0]
    const mod = raw.item.explicitMods[0]
    const statId = mod.hash.replace('stat.', '')
    const { root } = buildResults([])
    const form = mountForm([{ type: 'and', filters: [] }], { [statId]: { text: '#% increased Physical Damage' } })
    const search = document.createElement('button')
    search.className = 'search-btn'
    const pressed = vi.fn()
    search.addEventListener('click', pressed)
    document.body.append(root, search)
    const stopForm = startSearchForm(window)
    start(fakeBundle().load, storage, { enhancers: undefined })
    await flush()
    const { rows } = fixtureRows('poe2', 4)
    const row = rows.find((r) => r.getAttribute('data-id') === raw.id) as HTMLElement
    const post = (data: object) =>
      window.dispatchEvent(new MessageEvent('message', { source: window, data: { source: TAP_SOURCE, ...data } }))
    post({ kind: 'fetch', url: '/api/trade/fetch/a', response: { result: [raw] } })
    root.querySelector('.resultset')?.append(row)
    await flush()

    const line = row.querySelector(`[data-field="${mod.hash}"]`)?.closest('.item-mod') as HTMLElement
    const button = () => line.querySelector('[data-st-add-mod]')?.shadowRoot?.querySelector('button')
    const bar = () => document.getElementById('st-search-bar')?.shadowRoot
    line.dispatchEvent(new Event('pointerover', { bubbles: true }))
    button()?.click()
    expect(form.stats[0].filters).toEqual([{ id: statId, value: { min: 65 }, disabled: false }])
    expect(bar()?.textContent).toContain('1 mod added')
    expect(pressed).not.toHaveBeenCalled()
    bar()?.querySelector('button')?.click()
    expect(pressed).toHaveBeenCalledTimes(1)

    const searched = (ids: string[]) =>
      post({
        kind: 'search',
        url: '/api/trade/search',
        request: { query: { stats: [{ type: 'and', filters: ids.map((id) => ({ id })) }] } },
        response: { id: 'x', total: 0, result: [] },
      })
    searched([statId])
    button()?.click()
    expect(bar()?.textContent).toContain('1 mod removed')
    searched([])
    expect(bar()).toBeUndefined()

    form.stats[0].filters.push({ id: statId })
    settings.getState().update({ enhancers: { addMods: false } })
    await flush()
    line.dispatchEvent(new Event('pointerover', { bubbles: true }))
    expect(button()).toBeUndefined()
    stopForm()
    settings.dispose()
  })

  describe('the tab title', () => {
    const SITE = 'Trade - Path of Exile'
    const panel = () => {
      const el = document.createElement('div')
      el.className = 'search-panel'
      const left = el.appendChild(document.createElement('div'))
      left.className = 'search-left'
      const input = left.appendChild(document.createElement('input'))
      input.value = 'Headhunter'
      document.body.append(el)
    }
    const searched = (query: object = {}) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          data: {
            source: TAP_SOURCE,
            kind: 'search',
            url: '/api/trade2/search/poe2/Standard',
            request: { query },
            response: { id: 'x', total: 1, result: ['a'] },
          },
        }),
      )
    beforeEach(() => {
      document.title = SITE
    })

    it('names the tab after a search, until the setting is off', async () => {
      const storage = createMemoryStorage()
      const settings = createSettingsStore({ kv: storage.kv, hub: storage.hub })
      await settings.hydrate()
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
      panel()
      start(fakeBundle().load, storage)
      await flush()
      searched()
      await flush()
      expect(document.title).toBe('Headhunter')
      settings.getState().update({ tabTitle: false })
      await flush()
      expect(document.title).toBe(SITE)
      settings.dispose()
    })

    it('leaves out the mods a new search excludes', async () => {
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
      panel()
      const filter = document.querySelector('.search-panel')?.appendChild(document.createElement('div')) as HTMLElement
      filter.className = 'filter'
      const label = filter.appendChild(document.createElement('div'))
      label.className = 'filter-title'
      const kind = label.appendChild(document.createElement('span'))
      kind.className = 'mutate-type'
      kind.textContent = 'explicit'
      label.append('maximum Life')
      start(fakeBundle().load)
      await flush()
      searched({ stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1' }] }] })
      await flush()
      expect(document.title).toBe('Headhunter: Life')
      searched({ stats: [{ type: 'not', filters: [{ id: 'explicit.stat_1' }] }] })
      await flush()
      expect(document.title).toBe('Headhunter')
    })

    it('uses the name of the bookmark, but not before the site has started', async () => {
      const storage = createMemoryStorage()
      const bookmarks = createBookmarksStore({ kv: storage.kv, hub: storage.hub })
      await bookmarks.hydrate()
      history.replaceState({}, '', '/trade/search/poe2/Standard/abc/live')
      start(fakeBundle().load, storage)
      const folder = bookmarks.getState().addFolder('poe2', 'F', null)
      const location = { game: 'poe2', type: 'search', league: 'Standard', slug: 'abc', query: null } as const
      bookmarks.getState().addTrade(folder, { title: 'My belt', ...location })
      await flush()
      expect(document.title).toBe(SITE)
      panel()
      searched()
      await flush()
      expect(document.title).toBe('⚡ My belt')
      app?.stop()
      expect(document.title).toBe(SITE)
      bookmarks.dispose()
    })
  })

  it('copies a PoE2 listing through the background', async () => {
    const written = vi.fn(async (_text: string) => {})
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: written } }))
    history.replaceState({}, '', '/trade/search/poe2/Standard/abc')
    const { rows } = fixtureRows('poe2', 1)
    const [raw] = poe2Fetch.result
    rows[0].setAttribute('data-id', raw.id)
    const { root, set } = buildResults([])
    set.append(rows[0])
    document.body.append(root)
    start(fakeBundle().load, undefined, { enhancers: undefined })
    await flush()
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: { source: TAP_SOURCE, kind: 'fetch', url: '/api/trade2/fetch/x', response: { result: [raw] } },
      }),
    )
    await vi.waitFor(() => expect(rows[0].querySelector('[data-st-copy]')).not.toBeNull())
    rows[0].querySelector<HTMLElement>('[data-st-copy]')?.click()
    await vi.waitFor(() => expect(written).toHaveBeenCalledWith('Item Class: Bows'))
    expect(requestCopyText).toHaveBeenCalledWith({ type: 'copyText', item: raw.item })
  })

  describe('the item mod filter', () => {
    const item = { name: null, type: null, category: 'jewel', rarity: null }
    const fromPage = (message: Record<string, unknown>) =>
      window.dispatchEvent(new MessageEvent('message', { source: window, data: { source: TAP_SOURCE, ...message } }))
    const pageItem = () => fromPage({ kind: 'item', item })
    /** Of someone who turned the setting off. */
    const turnedOff = () => {
      const storage = createMemoryStorage()
      storage.data.set('settings', { rev: 1, writer: 'x', data: { itemMods: false } })
      return storage
    }
    let posted: unknown[]
    const hides = () =>
      (posted as Array<{ kind: string; hide: unknown }>).filter((m) => m.kind === 'stat-hide').map((m) => m.hide)

    beforeEach(() => {
      requestItemMods.mockClear()
      learnItemMods.mockClear()
      posted = []
      vi.spyOn(window, 'postMessage').mockImplementation((m: unknown) => void posted.push(m))
      history.replaceState({}, '', '/trade/search/poe2/Standard')
    })
    afterEach(() => vi.restoreAllMocks())

    it('works without any setting saved', async () => {
      start(fakeBundle().load)
      await flush()
      pageItem()
      await flush()
      expect(hides()).toEqual([null, ['a']])
      searchAndFetch()
      expect(learnItemMods).toHaveBeenCalledOnce()
    })

    it('waits for the settings, which can say that it is off', async () => {
      const storage = turnedOff()
      const { get } = storage.kv
      let read = () => {}
      const reading = new Promise<void>((resolve) => (read = resolve))
      storage.kv.get = async <T>(key: string) => {
        await reading
        return get<T>(key)
      }
      start(fakeBundle().load, storage)
      await flush()
      pageItem()
      searchAndFetch()
      read()
      await flush()
      expect(requestItemMods).not.toHaveBeenCalled()
      expect(learnItemMods).not.toHaveBeenCalled()
    })

    it('follows the setting and the route, and stop() leaves the full list', async () => {
      const storage = turnedOff()
      const settings = createSettingsStore({ kv: storage.kv, hub: storage.hub })
      await settings.hydrate()
      start(fakeBundle().load, storage)
      await flush()
      pageItem()
      await flush()
      expect(requestItemMods).not.toHaveBeenCalled()
      settings.getState().update({ itemMods: true })
      await flush()
      expect(requestItemMods).toHaveBeenCalledExactlyOnceWith({ type: 'itemMods', game: 'poe2', item })
      expect(hides()).toEqual([null, ['a']])
      history.pushState({}, '', '/home')
      expect(hides()).toEqual([null, ['a'], null])
      history.pushState({}, '', '/trade/search/poe2/Standard')
      pageItem()
      expect(hides()).toEqual([null, ['a'], null, ['a']])
      app?.stop()
      expect(hides()).toEqual([null, ['a'], null, ['a'], null])
      settings.dispose()
    })

    const chip = () => document.getElementById('st-item-mods-chip')
    /** Opens a stat box, types a backtick, and has the page script say that the list is filtered. */
    const flipInBox = async () => {
      const box = document.createElement('div')
      box.className = 'multiselect filter-select-mutate'
      box.innerHTML = '<input class="multiselect__input">'
      document.body.appendChild(box)
      const input = box.firstElementChild as HTMLInputElement
      input.focus()
      input.value = '`'
      input.dispatchEvent(new InputEvent('input', { bubbles: true }))
      await flush()
      fromPage({ kind: 'stat-list', filtered: true })
      return input
    }

    /** The tap's messages of a ring search and of its results. */
    const searchAndFetch = () => {
      const filters = { type_filters: { filters: { category: { option: 'accessory.ring' } } } }
      const response = { id: 'abc', total: 1, result: ['a'] }
      fromPage({ kind: 'search', url: '/api/trade/search/poe2/Standard', request: { query: { filters } }, response })
      const item = { baseType: 'Iron Ring', rarity: 'Rare' }
      fromPage({
        kind: 'fetch',
        url: '/api/trade/fetch/a?query=abc&realm=poe2',
        response: { result: [{ id: 'a', item }] },
      })
    }

    it('learns from the results with the setting on, and asks again after a new correction', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => {})
      const storage = turnedOff()
      const settings = createSettingsStore({ kv: storage.kv, hub: storage.hub })
      await settings.hydrate()
      start(fakeBundle().load, storage)
      await flush()
      searchAndFetch()
      expect(learnItemMods).not.toHaveBeenCalled()
      settings.getState().update({ itemMods: true })
      await flush()
      pageItem()
      await flush()
      learnItemMods.mockResolvedValueOnce({ learned: 1, mods: 1, hidden: [] })
      searchAndFetch()
      expect(learnItemMods).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ game: 'poe2', league: 'Standard', category: 'accessory.ring' }),
      )
      await flush()
      expect(requestItemMods).toHaveBeenCalledTimes(2)
      settings.dispose()
    })

    it('learns from the results after a backtick, with the setting off', async () => {
      start(fakeBundle().load, turnedOff())
      await flush()
      pageItem()
      const input = await flipInBox()
      input.blur()
      searchAndFetch()
      expect(learnItemMods).toHaveBeenCalledOnce()
    })

    it('a backtick in the stat box turns it on for that search', async () => {
      start(fakeBundle().load, turnedOff())
      await flush()
      pageItem()
      const input = await flipInBox()
      expect(hides()).toEqual([null, ['a']])
      input.blur()
      expect(hides()).toEqual([null, ['a'], null])
    })

    it('the chip shows it, turns it off, and goes with stop()', async () => {
      start(fakeBundle().load, turnedOff())
      await flush()
      pageItem()
      const input = await flipInBox()
      expect(chip()?.shadowRoot?.textContent).toContain('Jewel mods only')
      chip()?.shadowRoot?.querySelector('button')?.click()
      expect(hides()).toEqual([null, ['a'], null])
      expect(chip()).toBeNull()
      input.blur()
      await flipInBox()
      expect(chip()).not.toBeNull()
      app?.stop()
      expect(chip()).toBeNull()
    })

    describe('after an earlier copy in the same page', () => {
      const chips = () => document.querySelectorAll('#st-item-mods-chip')
      const box = () => document.querySelector('.multiselect') as HTMLElement
      /** The extension is gone, so `chrome.runtime.sendMessage` throws before it returns a promise. */
      const orphaned = vi.fn((): Promise<unknown> => {
        throw new Error('Extension context invalidated.')
      })
      beforeEach(() => {
        orphaned.mockClear()
      })

      /** Starts a copy, filters the open box with it, and then takes its background away. */
      const startOld = async () => {
        let alive = true
        const send = (reply: () => Promise<unknown>) => () => (alive ? reply() : orphaned())
        const old = start(fakeBundle().load, turnedOff(), {
          requestItemMods: send(requestItemMods),
          learnItemMods: send(learnItemMods),
        })
        await flush()
        pageItem()
        const input = await flipInBox()
        expect(chips()).toHaveLength(1)
        alive = false
        requestItemMods.mockClear()
        posted.length = 0
        return { old, input }
      }

      it('removes what a dead copy left in the box, and nothing else', async () => {
        const { old } = await startOld()
        const list = document.createElement('div')
        list.className = 'multiselect__content-wrapper'
        box().append(list)
        // Again, now that there is a list for "Show all mods".
        fromPage({ kind: 'stat-list', filtered: false })
        fromPage({ kind: 'stat-list', filtered: true })
        expect(document.getElementById('st-item-mods-all')).not.toBeNull()
        const left = document.body.innerHTML
        old.stop()
        document.body.innerHTML = left
        expect(chips()).toHaveLength(1)
        expect(host()).not.toBeNull()

        start(fakeBundle().load, turnedOff())
        expect(chips()).toHaveLength(0)
        expect(document.getElementById('st-item-mods-all')).toBeNull()
        expect(box().hasAttribute('data-st-item-mods')).toBe(false)
        expect(box().style.getPropertyValue('--st-item-mods-room')).toBe('')
        expect(box().querySelector('.multiselect__content-wrapper')).not.toBeNull()
      })

      it('takes over from one that still runs: one chip, one switch for each backtick', async () => {
        const { old, input } = await startOld()
        const now = start(fakeBundle().load, turnedOff())
        expect(chips()).toHaveLength(0)
        await flush()
        // Neither the page's messages nor the focus bring the old one back.
        pageItem()
        fromPage({ kind: 'stat-list', filtered: true })
        input.blur()
        input.focus()
        await flush()
        expect(chips()).toHaveLength(0)

        input.value = '`'
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
        await flush()
        fromPage({ kind: 'stat-list', filtered: true })
        expect(input.value).toBe('')
        expect(requestItemMods).toHaveBeenCalledOnce()
        expect(hides().at(-1)).toEqual(['a'])
        expect(chips()).toHaveLength(1)

        searchAndFetch()
        expect(learnItemMods).toHaveBeenCalledOnce()
        expect(orphaned).not.toHaveBeenCalled()

        // The old one has nothing left to stop.
        const before = posted.length
        old.stop()
        expect(posted).toHaveLength(before)
        expect(chips()).toHaveLength(1)
        input.blur()
        expect(chips()).toHaveLength(0)
        app = now
      })

      it('a late answer to the old one changes nothing', async () => {
        let answer: (r: unknown) => void = () => {}
        start(fakeBundle().load, turnedOff(), {
          requestItemMods: () =>
            new Promise((resolve) => {
              answer = resolve
            }),
        })
        const old = app
        await flush()
        pageItem()
        await flipInBox()
        start(fakeBundle().load, turnedOff())
        await flush()
        posted.length = 0
        answer({ status: 'no-data', label: 'Jewel' })
        await flush()
        expect(hides()).toEqual([])
        expect(chips()).toHaveLength(0)
        old?.stop()
      })

      it('without a new copy, an orphaned one takes its chip away when the item changes or the box closes', async () => {
        const { input } = await startOld()
        fromPage({ kind: 'item', item: { ...item, category: 'accessory.ring' } })
        await flush()
        expect(orphaned).toHaveBeenCalled()
        expect(hides().at(-1)).toBeNull()
        expect(chips()[0]?.shadowRoot?.textContent).toContain('No mod data right now')
        input.blur()
        expect(chips()).toHaveLength(0)
        expect(() => searchAndFetch()).not.toThrow()
      })
    })
  })

  describe('typing t for tiers', () => {
    const lists = () => document.querySelectorAll('#st-tier-list')
    const press = (el: Element, key: string) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

    /** The page script: which stat the box with the focus is for. */
    const tell = (e: Event) => {
      const at = [...document.querySelectorAll('input.minmax')].indexOf(e.target as Element)
      const item = { name: null, type: 'Ruby Ring', category: null, rarity: null }
      const detail = JSON.stringify({ at, statId: 'explicit.stat_1', item })
      document.dispatchEvent(new CustomEvent(STAT_FIELD_EVENT, { detail }))
    }
    /** A stat row whose min has the focus. */
    const focusMin = async () => {
      const body = document.createElement('div')
      body.className = 'filter-group-body'
      const boxes = '<input class="minmax" placeholder="min"><input class="minmax" placeholder="max">'
      body.innerHTML = `<div class="filter"><span>${boxes}</span></div>`
      document.body.append(body)
      const [min] = body.querySelectorAll('input')
      min.focus()
      await flush()
      return min
    }

    beforeEach(() => {
      requestStatTiers.mockClear()
      history.replaceState({}, '', '/trade/search/poe2/Standard')
      document.addEventListener('focusin', tell, true)
    })
    afterEach(() => document.removeEventListener('focusin', tell, true))

    it('fills in a tier by key or by click', async () => {
      start(fakeBundle().load)
      const min = await focusMin()
      press(min, 't')
      press(min, 'Enter')
      expect(min.value).toBe('26.5')
      min.value = ''
      press(min, 't')
      lists()[0].shadowRoot?.querySelector<HTMLElement>('[role="option"]')?.click()
      expect(min.value).toBe('26.5')
      expect(lists()).toHaveLength(0)
    })

    it('works on trade pages only, while the setting is on, until stop()', async () => {
      const storage = createMemoryStorage()
      const settings = createSettingsStore({ kv: storage.kv, hub: storage.hub })
      await settings.hydrate()
      start(fakeBundle().load, storage)
      const min = await focusMin()
      press(min, 't')
      expect(lists()).toHaveLength(1)
      history.pushState({}, '', '/home')
      expect(lists()).toHaveLength(0)
      expect(press(min, 't')).toBe(true)

      history.pushState({}, '', '/trade/search/poe2/Standard')
      press(min, 't')
      expect(lists()).toHaveLength(1)
      settings.getState().update({ tierEntry: false })
      await flush()
      expect(lists()).toHaveLength(0)
      expect(press(min, 't')).toBe(true)

      settings.getState().update({ tierEntry: true })
      await flush()
      press(min, 't')
      expect(lists()).toHaveLength(1)
      app?.stop()
      expect(lists()).toHaveLength(0)
      expect(press(min, 't')).toBe(true)
      settings.dispose()
    })

    it('removes what a dead copy left in the page', async () => {
      const old = start(fakeBundle().load)
      const min = await focusMin()
      press(min, 't')
      const left = document.body.innerHTML
      old.stop()
      document.body.innerHTML = left
      const again = document.querySelector('input.minmax') as HTMLInputElement
      again.setAttribute('data-st-tiers', '')
      expect(lists()).toHaveLength(1)

      start(fakeBundle().load)
      expect(lists()).toHaveLength(0)
      expect(again.outerHTML).toBe('<input class="minmax" placeholder="min">')
    })

    it('takes over from a copy that still runs: one list for each t', async () => {
      const old = start(fakeBundle().load)
      const min = await focusMin()
      press(min, 't')
      const now = start(fakeBundle().load)
      expect(lists()).toHaveLength(0)
      requestStatTiers.mockClear()
      min.blur()
      min.focus()
      await flush()
      expect(requestStatTiers).toHaveBeenCalledOnce()
      press(min, 't')
      expect(lists()).toHaveLength(1)
      // The old one has nothing left to stop.
      old.stop()
      expect(lists()).toHaveLength(1)
      press(min, 'Enter')
      expect(min.value).toBe('26.5')
      app = now
    })
  })

  describe('roll sliders', () => {
    /** The page script's answer for a unique with one mod. */
    const answer = () => {
      const item = { name: 'Headhunter', type: 'Leather Belt', category: null, rarity: null }
      const stats = [...document.querySelectorAll('input.minmax')].map(() => 'explicit.life')
      document.dispatchEvent(new CustomEvent(STAT_FIELDS_EVENT, { detail: JSON.stringify({ stats, item }) }))
    }
    const sliders = () => document.querySelectorAll('[data-st-roll-slider]')
    const settle = () => new Promise((resolve) => setTimeout(resolve, 80))

    beforeEach(() => {
      history.replaceState({}, '', '/trade/search/poe2/Standard')
      document.addEventListener(STAT_FIELDS_ASK_EVENT, answer)
      const form = document.createElement('div')
      form.className = 'search-panel'
      const box = '<input type="number" class="form-control minmax">'
      form.innerHTML = `<div class="filter"><span class="filter-body">${box}${box}</span></div>`
      document.body.append(form)
    })
    afterEach(() => document.removeEventListener(STAT_FIELDS_ASK_EVENT, answer))

    it('are on trade pages only, while the setting is on, until stop()', async () => {
      const storage = createMemoryStorage()
      const settings = createSettingsStore({ kv: storage.kv, hub: storage.hub })
      await settings.hydrate()
      start(fakeBundle().load, storage)
      await settle()
      expect(sliders()).toHaveLength(1)
      history.pushState({}, '', '/home')
      expect(sliders()).toHaveLength(0)
      history.pushState({}, '', '/trade/search/poe2/Standard')
      await settle()
      expect(sliders()).toHaveLength(1)
      settings.getState().update({ rollSliders: false })
      await flush()
      expect(sliders()).toHaveLength(0)
      settings.getState().update({ rollSliders: true })
      await settle()
      expect(sliders()).toHaveLength(1)
      app?.stop()
      expect(sliders()).toHaveLength(0)
      settings.dispose()
    })

    it('are taken over by a later copy, and a dead one leaves none', async () => {
      start(fakeBundle().load)
      await settle()
      const left = document.createElement('div')
      left.setAttribute('data-st-roll-slider', '')
      document.body.append(left)
      start(fakeBundle().load)
      expect(sliders()).toHaveLength(0)
      await settle()
      expect(sliders()).toHaveLength(1)
    })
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
      requestItemMods,
      requestStatTiers,
      requestAffixes,
      requestUniqueRolls,
      learnItemMods,
      requestCopyText,
      connectLink: () => linkPort,
      shareFinds,
      changeHistory,
      onShowListing: () => () => {},
      getUrl: () => 'https://www.pathofexile.com/trade/search/Standard/abc',
      enhancers: () => [spy],
    })
    await flush()
    expect(preparedEnabled.length).toBeGreaterThan(0)
    expect(preparedEnabled).not.toContain(true)
  })
})
