import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { vi } from 'vitest'
import bundled from '../../data/selectors.json'
import type { Listing } from '../listings/types'
import { defaultSettings } from '../settings/store'
import type { TradeLocation } from '../site/location'
import { bundledSelectors, type SiteSelectors } from '../site/selectors'
import type { Enhancer, EnhancerContext } from './enhancers'

export const poe1Sel = bundled.games.poe1 as SiteSelectors

export const listing = (id: string): Listing => ({
  id,
  seller: { account: `acc-${id}`, character: null },
  price: null,
  icon: null,
  indexed: null,
  instant: false,
  item: { name: 'N', typeLine: 'T', ilvl: null, socketCount: 0, category: null, mods: [] },
})

export const location1: TradeLocation = {
  game: 'poe1',
  origin: 'https://www.pathofexile.com',
  basePath: '/trade',
  realm: null,
  type: 'search',
  league: 'Standard',
  slug: null,
  live: false,
}

export const makeCtx = (over: Partial<EnhancerContext> = {}): (() => EnhancerContext) => {
  return () => ({
    location: location1,
    selectors: poe1Sel,
    settings: defaultSettings(),
    searchQuery: null,
    ...over,
  })
}

/** Deterministic rAF: callbacks run only when flushRaf() is called. */
export function stubRaf() {
  let q: Array<[number, FrameRequestCallback]> = []
  let n = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    q.push([++n, cb])
    return n
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    q = q.filter(([i]) => i !== id)
  })
  return {
    flushRaf() {
      const run = q
      q = []
      for (const [, cb] of run) cb(0)
    },
    pending: () => q.length,
  }
}

/** A DOM-only enhancer that appends a tagged span via textContent (never innerHTML). */
export const markEnhancer = (name: string): Enhancer => ({
  name,
  apply(row, l) {
    const s = row.ownerDocument.createElement('span')
    s.setAttribute('data-test-deco', name)
    s.textContent = l.seller.account
    row.appendChild(s)
  },
  cleanup(row) {
    for (const el of row.querySelectorAll(`[data-test-deco="${name}"]`)) el.remove()
  },
})

export const row = (id: string) => {
  const r = document.createElement('div')
  r.className = 'row'
  r.setAttribute('data-id', id)
  return r
}

export const buildResults = (ids: string[]) => {
  const root = document.createElement('div')
  root.id = 'trade'
  const set = document.createElement('div')
  set.className = 'resultset'
  for (const id of ids) set.appendChild(row(id))
  const results = document.createElement('div')
  results.className = 'results'
  results.appendChild(set)
  root.appendChild(results)
  return { root, set }
}

export const tick = () => new Promise<void>((r) => setTimeout(r, 0))

/** Real fixture rows (imported into `document`), appended to a `.resultset` in the body, in order. */
export function fixtureRows(
  dir: 'poe1' | 'poe2' | 'poe2-legacy',
  count: number,
): { set: HTMLElement; rows: HTMLElement[] } {
  const html = readFileSync(join(process.cwd(), 'packages/trade-extension/test/fixtures', dir, 'results.html'), 'utf8')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const set = document.createElement('div')
  set.className = 'resultset'
  const game = dir === 'poe1' ? 'poe1' : 'poe2'
  const rows = [...doc.querySelectorAll<HTMLElement>(bundledSelectors.games[game].resultRow)]
    .slice(0, count)
    .map((r) => set.appendChild(document.importNode(r, true)))
  document.body.appendChild(set)
  return { set, rows }
}
