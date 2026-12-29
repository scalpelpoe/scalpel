// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryStorage } from '../storage/memory-kv'
import bundled from '../../data/selectors.json'
import {
  loadSelectors,
  loadSelectorsShared,
  parseSelectorTable,
  SELECTORS_SCHEMA_VERSION,
  SELECTORS_FAILURE_BACKOFF_MS,
  SELECTORS_TTL_MS,
  type SelectorTable,
  type SiteSelectors,
} from './selectors'
import { isGetSelectors, requestSelectors } from './selectors-client'

const KEYS: Array<keyof SiteSelectors> = [
  'appRoot',
  'tradeRoot',
  'resultsList',
  'resultRow',
  'rowIdAttr',
  'itemFrame',
  'modLine',
  'modStatAttr',
  'nativeTier',
  'detailsButtons',
  'filterLabel',
  'sellerLink',
  'itemHeader',
  'priceBlock',
  'uniqueItem',
  'skillLine',
  'unknownSearch',
]

/** Keys that only match a non-results page state; checked against their own fixture below. */
const STATE_KEYS = new Set<keyof SiteSelectors>([
  'rowIdAttr',
  'unknownSearch',
  'modStatAttr',
  'uniqueItem',
  'skillLine',
])

const fixture = (dir: string, file = 'results.html') =>
  new DOMParser().parseFromString(
    readFileSync(join(process.cwd(), 'packages/trade-extension/test/fixtures', dir, file), 'utf8'),
    'text/html',
  )

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

describe('bundled selector table', () => {
  const table = bundled as SelectorTable
  it('has every key as a non-empty string for both games', () => {
    expect(table.schemaVersion).toBe(SELECTORS_SCHEMA_VERSION)
    for (const g of ['poe1', 'poe2'] as const)
      for (const k of KEYS) expect(typeof table.games[g][k]).toBe('string'), expect(table.games[g][k]).not.toBe('')
  })

  const cases: Array<[string, 'poe1' | 'poe2', number]> = [
    ['poe1', 'poe1', 10],
    ['poe2', 'poe2', 10],
    ['poe2-legacy', 'poe2', 4],
  ]
  for (const [dir, game, rows] of cases) {
    describe(`${dir} fixture`, () => {
      const doc = fixture(dir)
      const sel = table.games[game]
      for (const k of KEYS) {
        if (STATE_KEYS.has(k)) continue
        it(`${k} matches`, () => {
          expect(doc.querySelectorAll(sel[k]).length).toBeGreaterThan(0)
        })
      }
      it('resultRow matches exactly the rows, each with the id attr', () => {
        const found = doc.querySelectorAll(sel.resultRow)
        expect(found.length).toBe(rows)
        for (const r of found) expect(r.getAttribute(sel.rowIdAttr)).toBeTruthy()
      })
      it('unknownSearch matches only the dead-slug page', () => {
        expect(fixture(dir, 'unknown-search.html').querySelectorAll(sel.unknownSearch).length).toBe(1)
        expect(doc.querySelectorAll(sel.unknownSearch).length).toBe(0)
      })
      it('nativeTier matches tier spans inside mod lines, not tierless range spans', () => {
        const row = doc.querySelector(sel.resultRow)!
        const spans = [...row.querySelectorAll(sel.nativeTier)]
        expect(spans.length).toBeGreaterThan(0)
        for (const s of spans) {
          expect(s.closest(sel.modLine)).not.toBeNull()
          expect(s.textContent).toMatch(/^[PS]\d+\s*\[/)
        }
      })
      it('modLine finds mod text inside a row', () => {
        const row = doc.querySelector(sel.resultRow)!
        const text = [...row.querySelectorAll(sel.modLine)].map((e) => e.textContent).join('\n')
        expect(text).toMatch(/to maximum Life|increased/)
      })
      it('row-scoped selectors resolve inside the row', () => {
        const row = doc.querySelector(sel.resultRow)!
        for (const k of ['itemFrame', 'itemHeader', 'detailsButtons', 'sellerLink', 'priceBlock'] as const)
          expect(row.querySelector(sel[k])).not.toBeNull()
      })
    })
  }
})

describe('bundled manifest', () => {
  it('hash equals sha256 of selectors.json bytes (run npm run build-trade-selectors)', () => {
    const dir = join(process.cwd(), 'packages/trade-extension/data')
    const manifest = JSON.parse(readFileSync(join(dir, 'selectors-manifest.json'), 'utf8'))
    expect(manifest.hash).toBe(
      createHash('sha256')
        .update(readFileSync(join(dir, 'selectors.json')))
        .digest('hex'),
    )
  })
})

describe('loadSelectors', () => {
  const NOW = 1_000_000_000
  const bundledTable = bundled as SelectorTable
  const remoteTable: SelectorTable = {
    schemaVersion: 1,
    games: {
      poe1: { ...bundledTable.games.poe1, resultRow: '.remote-row' },
      poe2: bundledTable.games.poe2,
    },
  }
  const mk = (over: Partial<Parameters<typeof loadSelectors>[0]> = {}) => {
    const mem = createMemoryStorage()
    const calls: string[] = []
    const text = JSON.stringify(remoteTable)
    const deps = {
      fetchJson: async (u: string) => {
        calls.push(u)
        return { schemaVersion: 1, hash: sha(text) }
      },
      fetchText: async (u: string) => {
        calls.push(u)
        return text
      },
      cache: mem.kv,
      now: () => NOW,
      ...over,
    }
    return { deps, mem, calls, text }
  }

  it('returns the bundled table with no cache and a failing remote', async () => {
    const { deps } = mk({
      fetchJson: async () => {
        throw new Error('offline')
      },
    })
    expect(await loadSelectors(deps)).toEqual(bundledTable)
  })

  it('uses a hash-matching remote table and caches it with a timestamp', async () => {
    const { deps, mem } = mk()
    expect(await loadSelectors(deps)).toEqual(remoteTable)
    const cached = (await mem.kv.get<{ table: SelectorTable; fetchedAt: number }>('selectors:cache'))!
    expect(cached.fetchedAt).toBe(NOW)
    expect(cached.table).toEqual(remoteTable)
  })

  it('keeps the bundled table on a hash mismatch', async () => {
    const { deps } = mk({ fetchJson: async () => ({ schemaVersion: 1, hash: 'bad' }) })
    expect(await loadSelectors(deps)).toEqual(bundledTable)
  })

  it('keeps the cached table on a hash mismatch', async () => {
    const { deps, mem } = mk({ fetchJson: async () => ({ schemaVersion: 1, hash: 'bad' }) })
    await mem.kv.set('selectors:cache', { table: remoteTable, fetchedAt: NOW - SELECTORS_TTL_MS - 1 })
    expect(await loadSelectors(deps)).toEqual(remoteTable)
  })

  it('rejects a remote schemaVersion 2', async () => {
    const text = JSON.stringify({ ...remoteTable, schemaVersion: 2 })
    const { deps } = mk({
      fetchJson: async () => ({ schemaVersion: 2, hash: sha(text) }),
      fetchText: async () => text,
    })
    expect(await loadSelectors(deps)).toEqual(bundledTable)
  })

  it('rejects a remote table with a non-string selector', async () => {
    const bad = { ...remoteTable, games: { ...remoteTable.games, poe1: { ...remoteTable.games.poe1, modLine: 5 } } }
    const text = JSON.stringify(bad)
    const { deps } = mk({
      fetchJson: async () => ({ schemaVersion: 1, hash: sha(text) }),
      fetchText: async () => text,
    })
    expect(await loadSelectors(deps)).toEqual(bundledTable)
  })

  it('skips the network when the cache is younger than 6 hours', async () => {
    const { deps, mem, calls } = mk()
    await mem.kv.set('selectors:cache', { table: remoteTable, fetchedAt: NOW - 5 * 3600_000 })
    expect(await loadSelectors(deps)).toEqual(remoteTable)
    expect(calls).toEqual([])
  })

  it('refetches when the cache is older than 6 hours', async () => {
    const { deps, mem, calls } = mk()
    await mem.kv.set('selectors:cache', { table: bundledTable, fetchedAt: NOW - 7 * 3600_000 })
    expect(await loadSelectors(deps)).toEqual(remoteTable)
    expect(calls.length).toBe(2)
  })

  it('rejects a hash-valid remote table with an invalid selector', async () => {
    const bad = { ...remoteTable, games: { ...remoteTable.games, poe1: { ...remoteTable.games.poe1, modLine: '[[' } } }
    const text = JSON.stringify(bad)
    const { deps } = mk({
      fetchJson: async () => ({ schemaVersion: 1, hash: sha(text) }),
      fetchText: async () => text,
    })
    expect(await loadSelectors(deps)).toEqual(bundledTable)
  })

  it.each([
    ['modStatAttr', 'a]'],
    ['rowIdAttr', 'x"'],
  ])('rejects a hash-valid remote table whose %s is not an attribute name (%s)', async (key, value) => {
    const bad = { ...remoteTable, games: { ...remoteTable.games, poe1: { ...remoteTable.games.poe1, [key]: value } } }
    const text = JSON.stringify(bad)
    const { deps } = mk({
      fetchJson: async () => ({ schemaVersion: 1, hash: sha(text) }),
      fetchText: async () => text,
    })
    expect(await loadSelectors(deps)).toEqual(bundledTable)
  })

  it('treats a future fetchedAt as stale', async () => {
    const { deps, mem, calls } = mk()
    await mem.kv.set('selectors:cache', { table: bundledTable, fetchedAt: NOW + 3600_000 })
    expect(await loadSelectors(deps)).toEqual(remoteTable)
    expect(calls.length).toBe(2)
  })

  it('backs off 30 minutes after a failure', async () => {
    let now = NOW
    let n = 0
    const { deps } = mk({
      now: () => now,
      fetchJson: async () => {
        n++
        throw new Error('offline')
      },
    })
    await loadSelectors(deps)
    now += 10 * 60_000
    await loadSelectors(deps)
    expect(n).toBe(1)
    now += SELECTORS_FAILURE_BACKOFF_MS
    await loadSelectors(deps)
    expect(n).toBe(2)
  })
})

describe('selectors via the background', () => {
  it('loadSelectorsShared shares one load between concurrent callers', async () => {
    const mem = createMemoryStorage()
    const fetchJson = vi.fn(async () => {
      throw new Error('offline')
    })
    const deps = { fetchJson, fetchText: async () => '', cache: mem.kv, now: () => 1 }
    const [a, b] = await Promise.all([loadSelectorsShared(deps), loadSelectorsShared(deps)])
    expect(a).toBe(b)
    expect(fetchJson).toHaveBeenCalledTimes(1)
  })

  it('parseSelectorTable accepts the bundled table and rejects junk or a bad selector', () => {
    expect(parseSelectorTable(bundled)).toEqual(bundled)
    expect(parseSelectorTable(null)).toBeNull()
    expect(parseSelectorTable({ schemaVersion: 1 })).toBeNull()
    const bad = structuredClone(bundled) as SelectorTable
    bad.games.poe1.resultRow = 'div[['
    expect(parseSelectorTable(bad)).toBeNull()
  })

  it('requestSelectors sends one getSelectors message and returns the raw reply', async () => {
    const send = vi.fn(async () => ({ any: 'thing' }))
    expect(await requestSelectors(send)).toEqual({ any: 'thing' })
    expect(send).toHaveBeenCalledWith({ type: 'getSelectors' })
    expect(isGetSelectors({ type: 'getSelectors' })).toBe(true)
    expect(isGetSelectors({ type: 'getRates' })).toBe(false)
  })
})
