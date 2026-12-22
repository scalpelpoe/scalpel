// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Rates } from '../background/prices'
import type { Enhancer } from '../content/enhancers'
import { featureHealth } from '../content/health'
import { observeRows } from '../content/row-observer'
import { buildResults, listing, location1, makeCtx, stubRaf, tick } from '../content/test-helpers'
import { defaultSettings } from '../settings/store'
import { ListingStore } from '../listings/store'
import type { Listing } from '../listings/types'
import type { TradeLocation } from '../site/location'
import { bundledSelectors } from '../site/selectors'
import { createEquivalentPricing, defaultGetRates } from './equivalent-pricing'
import { maxSockets } from './max-sockets'

const firstRow = (dir: 'poe1' | 'poe2'): HTMLElement => {
  const html = readFileSync(join(process.cwd(), 'packages/trade-extension/test/fixtures', dir, 'results.html'), 'utf8')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const row = doc.querySelector<HTMLElement>(bundledSelectors.games[dir].resultRow)
  if (!row) throw new Error('no row in fixture')
  return document.importNode(row, true)
}

const rates1: Rates = {
  game: 'poe1',
  league: 'Standard',
  chaosPerDivine: 200,
  chaosValue: { chaos: 1, divine: 200, exalted: 20 },
  fetchedAt: 0,
}
const rates2: Rates = {
  game: 'poe2',
  league: 'Standard',
  chaosPerDivine: 40,
  chaosValue: { exalted: 1, divine: 40 },
  fetchedAt: 0,
}
const priced = (amount: number, currency: string): Listing => ({ ...listing('x'), price: { amount, currency } })
const loc2: TradeLocation = { ...location1, game: 'poe2' }
const decos = (row: Element) => row.querySelectorAll('[data-st-equivalent]')
const chipsOf = (row: Element) => [...(decos(row)[0]?.shadowRoot?.querySelectorAll('.st-chip') ?? [])]
const textOf = (row: Element) => chipsOf(row).map((c) => c.textContent)

beforeEach(() => {
  featureHealth.setState({ failures: {} })
})
afterEach(() => vi.unstubAllGlobals())

describe('equivalentPricing', () => {
  it('renders the conversions in a chip line right after the price element', async () => {
    const e = createEquivalentPricing({ getRates: async () => rates1 })
    const ctx = makeCtx()()
    await e.prepare?.(ctx)
    const row = firstRow('poe1')
    e.apply(row, priced(500, 'chaos'), ctx)
    expect(decos(row)).toHaveLength(1)
    expect(textOf(row)).toEqual(['= 2.5x Divine Orb', '= 25x Exalted Orb'])
    const line = decos(row)[0].parentElement as HTMLElement
    expect(line.hasAttribute('data-st-host')).toBe(true)
    expect(line.previousElementSibling).toBe(row.querySelector(ctx.selectors.priceBlock))
  })

  it('renders nothing for null rates, no price, or a null format, without a health failure', async () => {
    const ctx = makeCtx()()
    const nullE = createEquivalentPricing({ getRates: async () => null })
    await nullE.prepare?.(ctx)
    const row = firstRow('poe1')
    nullE.apply(row, priced(500, 'chaos'), ctx)
    const e = createEquivalentPricing({ getRates: async () => rates1 })
    await e.prepare?.(ctx)
    e.apply(row, listing('x'), ctx)
    e.apply(row, priced(500, 'wat'), ctx)
    expect(row.querySelector('[data-st-chips]')).toBeNull()
    expect(featureHealth.getState().failures).toEqual({})
  })

  it('is idempotent per row and cleanup removes the decoration', async () => {
    const e = createEquivalentPricing({ getRates: async () => rates1 })
    const ctx = makeCtx()()
    await e.prepare?.(ctx)
    const row = firstRow('poe1')
    e.apply(row, priced(500, 'chaos'), ctx)
    e.apply(row, priced(500, 'chaos'), ctx)
    expect(decos(row)).toHaveLength(1)
    e.cleanup?.(row)
    expect(row.querySelector('[data-st-chips]')).toBeNull()
  })

  it('shares one line with the socket count, conversions first, whichever is applied first', async () => {
    const e = createEquivalentPricing({ getRates: async () => rates2 })
    const ctx = makeCtx({ location: loc2, selectors: bundledSelectors.games.poe2 })()
    await e.prepare?.(ctx)
    const l = priced(100, 'exalted')
    l.item = { ...l.item, category: 'Armours/BodyArmours', socketCount: 2 }
    for (const order of [
      [e, maxSockets],
      [maxSockets, e],
    ]) {
      const row = firstRow('poe2')
      for (const x of order) x.apply(row, l, ctx)
      const lines = row.querySelectorAll('[data-st-chips]')
      expect(lines).toHaveLength(1)
      expect([...lines[0].children].map((h) => h.hasAttribute('data-st-equivalent'))).toEqual([true, false])
      e.cleanup?.(row)
      expect(row.querySelectorAll('[data-st-chips] > [data-st-max-sockets]')).toHaveLength(1)
      maxSockets.cleanup?.(row)
      expect(row.querySelector('[data-st-chips]')).toBeNull()
    }
  })

  it('shows the packaged currency icon instead of the name', async () => {
    vi.stubGlobal('chrome', { runtime: { getURL: (p: string) => `chrome-extension://id${p}` } })
    const e = createEquivalentPricing({ getRates: async () => rates1 })
    const ctx = makeCtx()()
    await e.prepare?.(ctx)
    const row = firstRow('poe1')
    e.apply(row, priced(500, 'chaos'), ctx)
    expect(textOf(row)).toEqual(['= 2.5x', '= 25x'])
    expect(chipsOf(row).map((c) => c.querySelector('img')?.src)).toEqual([
      'chrome-extension://id/folder-icons/divine.png',
      'chrome-extension://id/folder-icons/exalt.png',
    ])
  })

  it('fetches rates once per prepare for the location game and league', async () => {
    const getRates = vi.fn(async () => rates1)
    const e = createEquivalentPricing({ getRates })
    await e.prepare?.(makeCtx()())
    expect(getRates).toHaveBeenCalledWith('poe1', 'Standard')
  })

  it('renders the divine equivalent for a poe2 exalted price', async () => {
    const e = createEquivalentPricing({ getRates: async () => rates2 })
    const ctx = makeCtx({ location: loc2, selectors: bundledSelectors.games.poe2 })()
    await e.prepare?.(ctx)
    const row = firstRow('poe2')
    e.apply(row, priced(100, 'exalted'), ctx)
    expect(textOf(row)).toEqual(['= 2.5x Divine Orb'])
  })

  it('still renders through observeRows when another enhancer throws', async () => {
    const raf = stubRaf()
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const price = document.createElement('div')
    price.className = 'details'
    price.innerHTML = '<span class="price">x</span>'
    set.firstElementChild?.appendChild(price)
    const store = new ListingStore()
    store.put([{ ...priced(500, 'chaos'), id: 'a' }])
    const bad: Enhancer = {
      name: 'bad',
      apply() {
        throw new Error('boom')
      },
    }
    const e = createEquivalentPricing({ getRates: async () => rates1 })
    const ctx = makeCtx()
    await e.prepare?.(ctx())
    observeRows(root, ctx().selectors, store, [bad, e], ctx)
    await tick()
    raf.flushRaf()
    expect(textOf(set.firstElementChild as Element)).toEqual(['= 2.5x Divine Orb', '= 25x Exalted Orb'])
    expect(featureHealth.getState().failures.bad).toContain('boom')
  })
})

describe('switched off', () => {
  it('a disabled feature sends zero rate requests, in prepare or through the row observer', async () => {
    const raf = stubRaf()
    const getRates = vi.fn(async () => rates1)
    const e = createEquivalentPricing({ getRates })
    const off = defaultSettings()
    off.enhancers.equivalentPricing = false
    const ctx = makeCtx({ settings: off })
    await e.prepare?.(ctx())
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([{ ...priced(500, 'chaos'), id: 'a' }])
    const stop = observeRows(root, bundledSelectors.games.poe1, store, [e], ctx)
    await tick()
    raf.flushRaf()
    expect(getRates).not.toHaveBeenCalled()
    stop()
    root.remove()
  })
})

describe('stale rates guard', () => {
  it('keeps the newer prepare result when an older one resolves last', async () => {
    let resolveA: (r: Rates | null) => void = () => {}
    const slowA = new Promise<Rates | null>((res) => {
      resolveA = res
    })
    const ratesB: Rates = { ...rates1, league: 'Other', chaosPerDivine: 100, chaosValue: { chaos: 1, divine: 100 } }
    const getRates = vi.fn((_g: string, league: string) => (league === 'Standard' ? slowA : Promise.resolve(ratesB)))
    const e = createEquivalentPricing({ getRates })
    const ctxA = makeCtx()()
    const ctxB = makeCtx({ location: { ...location1, league: 'Other' } })()
    const pa = e.prepare?.(ctxA)
    await e.prepare?.(ctxB)
    resolveA(rates1)
    await pa
    const row = firstRow('poe1')
    e.apply(row, priced(500, 'chaos'), ctxB)
    expect(textOf(row)).toEqual(['= 5x Divine Orb'])
  })

  it('skips apply when the rates belong to another league', async () => {
    const e = createEquivalentPricing({ getRates: async () => rates1 })
    await e.prepare?.(makeCtx()())
    const row = firstRow('poe1')
    e.apply(row, priced(500, 'chaos'), makeCtx({ location: { ...location1, league: 'Other' } })())
    expect(decos(row)).toHaveLength(0)
  })
})

describe('shared stylesheet', () => {
  it('adopts the shared sheet and creates no per-row <style>', async () => {
    class FakeSheet {
      replaceSync() {}
    }
    vi.stubGlobal('CSSStyleSheet', FakeSheet)
    Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
      configurable: true,
      writable: true,
      value: [],
    })
    try {
      const e = createEquivalentPricing({ getRates: async () => rates1 })
      const ctx = makeCtx()()
      await e.prepare?.(ctx)
      const row = firstRow('poe1')
      e.apply(row, priced(500, 'chaos'), ctx)
      const root = decos(row)[0].shadowRoot as ShadowRoot
      expect(root.querySelectorAll('style')).toHaveLength(0)
      expect(root.adoptedStyleSheets).toHaveLength(1)
      expect(root.adoptedStyleSheets[0]).toBeInstanceOf(FakeSheet)
      expect(root.querySelector('span')?.className).toBe('st-chip')
    } finally {
      // biome-ignore lint/performance/noDelete: restore jsdom's prototype
      delete (ShadowRoot.prototype as unknown as Record<string, unknown>).adoptedStyleSheets
    }
  })
})

describe('defaultGetRates', () => {
  it('resolves null without chrome.runtime or on a rejected message', async () => {
    vi.stubGlobal('chrome', undefined)
    expect(await defaultGetRates('poe1', 'Standard')).toBeNull()
    vi.stubGlobal('chrome', { runtime: { sendMessage: vi.fn().mockRejectedValue(new Error('x')) } })
    expect(await defaultGetRates('poe1', 'Standard')).toBeNull()
  })

  it('sends the getRates message and returns the response', async () => {
    const sendMessage = vi.fn().mockResolvedValue(rates1)
    vi.stubGlobal('chrome', { runtime: { sendMessage } })
    expect(await defaultGetRates('poe1', 'Standard')).toEqual(rates1)
    expect(sendMessage).toHaveBeenCalledWith({ type: 'getRates', game: 'poe1', league: 'Standard' })
  })
})
