// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ListingStore } from '../listings/store'
import { bundledSelectors } from '../site/selectors'
import { defaultSettings } from '../settings/store'
import { createCurrentSearch } from './current-search'
import { featureHealth } from './health'
import { startMount, waitForElement } from './mount'
import { buildResults, listing, markEnhancer, stubRaf } from './test-helpers'
import type { Enhancer } from './enhancers'

const SEARCH_URL = 'https://www.pathofexile.com/trade/search/Standard/abc'
const HOME_URL = 'https://www.pathofexile.com/'

let raf: ReturnType<typeof stubRaf>
beforeEach(() => {
  vi.useFakeTimers()
  raf = stubRaf()
  document.body.innerHTML = ''
  featureHealth.setState({ failures: {} })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const settle = async () => {
  await vi.advanceTimersByTimeAsync(0)
  raf.flushRaf()
  await vi.advanceTimersByTimeAsync(0)
}

function setup(url: () => string, enhancers: Enhancer[] = [markEnhancer('x')]) {
  const store = new ListingStore()
  store.put([listing('a'), listing('b')])
  const search = createCurrentSearch()
  const m = startMount({
    win: window,
    store,
    enhancers,
    selectors: () => bundledSelectors,
    settings: defaultSettings,
    search,
    getUrl: url,
  })
  return { store, search, m }
}

describe('startMount', () => {
  it('mount resolves when tradeRoot is inserted 500ms after start', async () => {
    const { m } = setup(() => SEARCH_URL)
    await vi.advanceTimersByTimeAsync(500)
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    await settle()
    expect(set.querySelectorAll('[data-test-deco="x"]').length).toBe(1)
    m.stop()
  })

  it('mount re-runs after watchRoute fires a pushState from /home to /trade/search/poe2/...', async () => {
    let url = HOME_URL
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const { m } = setup(() => url)
    await settle()
    expect(set.querySelectorAll('[data-test-deco]').length).toBe(0)
    url = 'https://pathofexile2.com/trade/search/poe2/Standard/xyz'
    history.pushState({}, '', '/trade/search/poe2/Standard/xyz')
    await settle()
    expect(set.querySelectorAll('[data-test-deco="x"]').length).toBe(1)
    m.stop()
  })

  it('does not throw on exchange or non-trade pages', async () => {
    const { m } = setup(() => 'https://www.pathofexile.com/trade/exchange/Standard/abc')
    await settle()
    expect(featureHealth.getState().failures).toEqual({})
    m.stop()
  })

  it('refreshEnhancers cleans and re-applies every processed row', async () => {
    const { root, set } = buildResults(['a', 'b'])
    document.body.appendChild(root)
    const cleanup = vi.fn()
    const e: Enhancer = { ...markEnhancer('x'), cleanup: (r) => (cleanup(), markEnhancer('x').cleanup?.(r)) }
    const { m } = setup(() => SEARCH_URL, [e])
    await settle()
    m.refreshEnhancers()
    expect(cleanup).toHaveBeenCalledTimes(2)
    raf.flushRaf()
    for (const r of set.children) expect(r.querySelectorAll('[data-test-deco="x"]').length).toBe(1)
    m.stop()
  })

  it('a changed search query re-runs prepare then refreshes', async () => {
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const prepare = vi.fn()
    const seen: unknown[] = []
    const e: Enhancer = {
      name: 'x',
      prepare,
      apply: (_r, _l, ctx) => void seen.push(ctx.searchQuery),
    }
    const { m, search } = setup(() => SEARCH_URL, [e])
    await settle()
    expect(prepare).toHaveBeenCalledTimes(1)
    search.setFromTap({ stats: [] })
    await settle()
    expect(prepare).toHaveBeenCalledTimes(2)
    expect(seen).toEqual([null, { stats: [] }])
    m.stop()
  })
})

describe('startMount recovery', () => {
  it('remounts when tradeRoot is replaced without a URL change (poll tick)', async () => {
    const first = buildResults(['a'])
    document.body.appendChild(first.root)
    const { m } = setup(() => SEARCH_URL)
    await settle()
    first.root.remove()
    const second = buildResults(['b'])
    document.body.appendChild(second.root)
    await vi.advanceTimersByTimeAsync(600)
    raf.flushRaf()
    expect(second.set.querySelectorAll('[data-test-deco="x"]').length).toBe(1)
    m.stop()
  })

  it('remounts via the route feed too', async () => {
    const first = buildResults(['a'])
    document.body.appendChild(first.root)
    const { m } = setup(() => SEARCH_URL)
    await settle()
    first.root.remove()
    const second = buildResults(['b'])
    document.body.appendChild(second.root)
    m.routeChanged()
    await settle()
    expect(second.set.querySelectorAll('[data-test-deco="x"]').length).toBe(1)
    m.stop()
  })

  it('a route to a non-search page tears down without re-preparing', async () => {
    let url = SEARCH_URL
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const prepare = vi.fn()
    const { m } = setup(() => url, [{ name: 'x', prepare, apply() {} }])
    await settle()
    url = 'https://www.pathofexile.com/trade/exchange/Standard/q'
    m.routeChanged()
    await settle()
    expect(prepare).toHaveBeenCalledTimes(1)
    m.stop()
  })

  it('re-prepares when the search location changes but the query does not', async () => {
    let url = 'https://www.pathofexile.com/trade/search/Standard/one'
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const prepare = vi.fn()
    const { m } = setup(() => url, [{ name: 'x', prepare, apply() {} }])
    await settle()
    url = 'https://www.pathofexile.com/trade/search/Standard/two'
    m.routeChanged()
    await settle()
    expect(prepare).toHaveBeenCalledTimes(2)
    m.stop()
  })

  it('one search gives one re-prepare, whether the tap or the route arrives first', async () => {
    let url = 'https://www.pathofexile.com/trade/search/Standard/one'
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const prepare = vi.fn()
    const { m, search } = setup(() => url, [{ name: 'x', prepare, apply() {} }])
    await settle()
    expect(prepare).toHaveBeenCalledTimes(1)

    // The site's order: search POST (tap, its id is the new slug), then pushState to that slug.
    search.setFromTap({ q: 2 }, 'two')
    url = 'https://www.pathofexile.com/trade/search/Standard/two'
    m.routeChanged()
    await settle()
    expect(prepare).toHaveBeenCalledTimes(2)

    // Route first (a link): one prepare for the route, one more once the site's search brings the query.
    url = 'https://www.pathofexile.com/trade/search/Standard/three'
    m.routeChanged()
    await settle()
    expect(prepare).toHaveBeenCalledTimes(3)
    search.setFromTap({ q: 3 }, 'three')
    await settle()
    expect(prepare).toHaveBeenCalledTimes(4)
    m.stop()
  })

  it('page load: the site search for the URL id brings the query, and re-prepares with it', async () => {
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const seen: unknown[] = []
    const { m, search } = setup(
      () => 'https://www.pathofexile.com/trade/search/Standard/abc',
      [{ name: 'x', prepare: (c) => void seen.push(c.searchQuery), apply() {} }],
    )
    await settle()
    search.setFromTap({ stats: [1] }, 'abc')
    await settle()
    expect(seen).toEqual([null, { stats: [1] }])
    m.stop()
  })

  it('re-running the identical search re-prepares (fresh query object, fresh rates)', async () => {
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const prepare = vi.fn()
    const { m, search } = setup(
      () => 'https://www.pathofexile.com/trade/search/Standard/abc',
      [{ name: 'x', prepare, apply() {} }],
    )
    await settle()
    search.setFromTap({ stats: [1] }, 'abc')
    await settle()
    search.setFromTap({ stats: [1] }, 'abc')
    await settle()
    expect(prepare).toHaveBeenCalledTimes(3)
    m.stop()
  })

  it('a league change on the same search still re-prepares', async () => {
    let url = 'https://www.pathofexile.com/trade/search/Standard/one'
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const prepare = vi.fn()
    const { m } = setup(() => url, [{ name: 'x', prepare, apply() {} }])
    await settle()
    url = 'https://www.pathofexile.com/trade/search/Hardcore/one'
    m.routeChanged()
    await settle()
    expect(prepare).toHaveBeenCalledTimes(2)
    m.stop()
  })

  it('reports tradeRoot not found after 15s but keeps waiting', async () => {
    const { m } = setup(() => SEARCH_URL)
    await vi.advanceTimersByTimeAsync(15_100)
    expect(featureHealth.getState().failures.mount).toBe('tradeRoot not found')
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    await settle()
    expect(set.querySelectorAll('[data-test-deco="x"]').length).toBe(1)
    m.stop()
  })
})

describe('selectors against captured pages', () => {
  const dirs = [
    ['poe1', 'poe1'],
    ['poe2', 'poe2'],
    ['poe2-legacy', 'poe2'],
  ] as const
  for (const [dir, game] of dirs) {
    it(`${dir}: tradeRoot is awaited and resultRow finds every row`, async () => {
      vi.useRealTimers()
      const html = readFileSync(
        join(process.cwd(), 'packages/trade-extension/test/fixtures', dir, 'results.html'),
        'utf8',
      )
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const sel = bundledSelectors.games[game]
      const root = await waitForElement(doc, sel.tradeRoot, new AbortController().signal)
      expect(root.querySelectorAll(sel.resultRow).length).toBeGreaterThan(0)
      const first = root.querySelector(sel.resultRow) as HTMLElement
      expect(first.getAttribute(sel.rowIdAttr)).toBeTruthy()
    })
  }
})
