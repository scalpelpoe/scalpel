import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { TierDataset } from '@shared/data/tiers/types'
import { createMemoryStorage } from '../storage/memory-kv'
import { type BlobStore, createCacheBlobStore, createMemoryBlobStore } from './blob-store'
import {
  getTierData,
  isTierContextRequest,
  resolveTierContext,
  TIER_FAILURE_BACKOFF_MS,
  TIER_TTL_MS,
  type TierContextRequest,
  type TierDeps,
} from './tiers'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

/** Life ladder on "Diamond Ring": three tiers, ascending by value (T3 -> T1). */
const dataset = (schemaVersion = 1): TierDataset => ({
  schemaVersion,
  mods: [
    { n: 'Healthy', l: 5, g: 'IncreasedLife', s: [['base_maximum_life', 10, 24]], t: '+(10-24) to maximum Life' },
    { n: 'Sanguine', l: 30, g: 'IncreasedLife', s: [['base_maximum_life', 40, 54]], t: '+(40-54) to maximum Life' },
    { n: 'Virile', l: 44, g: 'IncreasedLife', s: [['base_maximum_life', 100, 114]], t: '+(100-114) to maximum Life' },
  ],
  pools: [{ IncreasedLife: [0, 1, 2] }],
  bases: { 'Diamond Ring': 0 },
})

function setup(over: { data?: TierDataset; manifestSchema?: number; hash?: string; fail?: boolean } = {}) {
  const text = JSON.stringify(over.data ?? dataset())
  let now = 5_000_000
  const manifest = () => ({
    schemaVersion: over.manifestSchema ?? 1,
    perGameHash: { poe1: over.hash ?? sha(text), poe2: 'unused' },
    hash: 'x',
  })
  const fetchJson = vi.fn(async (_u: string): Promise<unknown> => {
    if (over.fail) throw new Error('offline')
    return manifest()
  })
  const fetchText = vi.fn(async (_u: string): Promise<string> => {
    if (over.fail) throw new Error('offline')
    return text
  })
  const storage = createMemoryStorage()
  const blobs = createMemoryBlobStore()
  const deps: TierDeps = { fetchJson, fetchText, kv: storage.kv, blobs, now: () => now }
  return {
    deps,
    storage,
    blobs,
    text,
    fetchJson,
    fetchText,
    advance(ms: number) {
      now += ms
    },
  }
}

describe('getTierData', () => {
  it('fetches the manifest then the per-game file, verifies the hash and returns the dataset', async () => {
    const { deps, fetchJson, fetchText } = setup()
    const d = await getTierData('poe1', deps)
    expect(d?.bases['Diamond Ring']).toBe(0)
    expect(fetchJson.mock.calls[0][0]).toMatch(/tier-manifest\.json$/)
    expect(fetchText.mock.calls[0][0]).toMatch(/tiers-poe1\.json$/)
  })

  it('uses tiers-poe2.json for poe2', async () => {
    const { deps, fetchText } = setup()
    deps.fetchJson = vi.fn(async () => ({ schemaVersion: 1, perGameHash: { poe2: sha(JSON.stringify(dataset())) } }))
    await getTierData('poe2', deps)
    expect(fetchText.mock.calls[0][0]).toMatch(/tiers-poe2\.json$/)
  })

  it('serves repeat calls from cache for 6 hours without refetching', async () => {
    const { deps, fetchJson, fetchText, advance } = setup()
    await getTierData('poe1', deps)
    advance(TIER_TTL_MS - 1000)
    expect(await getTierData('poe1', deps)).not.toBeNull()
    expect(fetchJson).toHaveBeenCalledTimes(1)
    expect(fetchText).toHaveBeenCalledTimes(1)
  })

  it('after the TTL revalidates by manifest hash and skips the big download when unchanged', async () => {
    const { deps, fetchJson, fetchText, advance } = setup()
    await getTierData('poe1', deps)
    advance(TIER_TTL_MS + 1000)
    expect(await getTierData('poe1', deps)).not.toBeNull()
    expect(fetchJson).toHaveBeenCalledTimes(2)
    expect(fetchText).toHaveBeenCalledTimes(1)
  })

  /** A new kv wrapper over the same data: the per-kv memory copy is gone, as after a service-worker restart. */
  const restarted = (deps: TierDeps): TierDeps => {
    const kv = deps.kv
    return { ...deps, kv: { get: kv.get.bind(kv), set: kv.set.bind(kv) } }
  }

  it('a cache hit after a service-worker restart skips the network entirely (I4)', async () => {
    const a = setup()
    await getTierData('poe1', a.deps)
    a.fetchJson.mockClear()
    a.fetchText.mockClear()
    expect(await getTierData('poe1', restarted(a.deps))).toEqual(dataset())
    expect(a.fetchJson).not.toHaveBeenCalled()
    expect(a.fetchText).not.toHaveBeenCalled()
  })

  it('never writes the dataset to kv: only a small meta record, the file goes to the blob cache (I4)', async () => {
    const { deps, storage, blobs, text } = setup()
    await getTierData('poe1', deps)
    for (const [k, v] of storage.data) {
      expect(k).not.toMatch(/^tiers:data/)
      expect(JSON.stringify(v).length).toBeLessThan(500)
    }
    const meta = storage.data.get('tiers:meta:poe1') as Record<string, unknown>
    expect(Object.keys(meta).sort()).toEqual(['fetchedAt', 'hash', 'schemaVersion'])
    expect(await blobs.get(`tiers/poe1/${meta.hash}`)).toBe(text)
  })

  it('a new upstream file replaces the cached one; the old blob is dropped', async () => {
    const { deps, blobs, advance } = setup()
    await getTierData('poe1', deps)
    const next = { ...dataset(), bases: { 'Diamond Ring': 0, 'Gold Ring': 0 } }
    const nextText = JSON.stringify(next)
    deps.fetchJson = vi.fn(async () => ({ schemaVersion: 1, perGameHash: { poe1: sha(nextText) } }))
    deps.fetchText = vi.fn(async () => nextText)
    advance(TIER_TTL_MS + 1)
    expect(await getTierData('poe1', deps)).toEqual(next)
    expect([...(blobs as ReturnType<typeof createMemoryBlobStore>).data.keys()]).toEqual([
      `tiers/poe1/${sha(nextText)}`,
    ])
  })

  it('without a blob cache (no Cache API) it keeps the dataset in memory only', async () => {
    const { deps, storage, fetchText } = setup()
    const memOnly = { ...deps, blobs: null }
    expect(await getTierData('poe1', memOnly)).toEqual(dataset())
    expect(await getTierData('poe1', memOnly)).toEqual(dataset())
    expect(fetchText).toHaveBeenCalledTimes(1)
    for (const v of storage.data.values()) expect(JSON.stringify(v).length).toBeLessThan(500)
  })

  it('a meta record from another schema version is not trusted', async () => {
    const a = setup()
    await getTierData('poe1', a.deps)
    const meta = a.storage.data.get('tiers:meta:poe1') as Record<string, unknown>
    a.storage.data.set('tiers:meta:poe1', { ...meta, schemaVersion: 999 })
    a.fetchText.mockClear()
    await getTierData('poe1', restarted(a.deps))
    expect(a.fetchText).toHaveBeenCalledTimes(1)
  })

  it('rejects a manifest with another schema version', async () => {
    const { deps, fetchText } = setup({ manifestSchema: 2 })
    expect(await getTierData('poe1', deps)).toBeNull()
    expect(fetchText).not.toHaveBeenCalled()
  })

  it('rejects a dataset file with another schema version and caches nothing', async () => {
    const { deps, fetchText, advance } = setup({ data: dataset(2) })
    expect(await getTierData('poe1', deps)).toBeNull()
    advance(TIER_FAILURE_BACKOFF_MS + 1)
    expect(await getTierData('poe1', deps)).toBeNull()
    expect(fetchText).toHaveBeenCalledTimes(2)
  })

  it('rejects a file whose hash differs from the manifest', async () => {
    const { deps } = setup({ hash: 'deadbeef' })
    expect(await getTierData('poe1', deps)).toBeNull()
  })

  it('returns null on a network failure and backs off before retrying', async () => {
    const { deps, fetchJson, advance } = setup({ fail: true })
    expect(await getTierData('poe1', deps)).toBeNull()
    expect(await getTierData('poe1', deps)).toBeNull()
    expect(fetchJson).toHaveBeenCalledTimes(1)
    advance(TIER_FAILURE_BACKOFF_MS + 1)
    await getTierData('poe1', deps)
    expect(fetchJson).toHaveBeenCalledTimes(2)
  })

  it('keeps serving the stale copy while the refresh fails', async () => {
    const { deps, advance } = setup()
    await getTierData('poe1', deps)
    advance(TIER_TTL_MS + 1000)
    deps.fetchJson = vi.fn(async () => {
      throw new Error('offline')
    })
    expect(await getTierData('poe1', deps)).not.toBeNull()
  })

  it('shares one fetch between concurrent callers', async () => {
    const { deps, fetchText } = setup()
    await Promise.all([getTierData('poe1', deps), getTierData('poe1', deps), getTierData('poe1', deps)])
    expect(fetchText).toHaveBeenCalledTimes(1)
  })
})

describe('resolveTierContext', () => {
  const req = (over: Partial<TierContextRequest['items'][number]['mods'][number]> = {}): TierContextRequest => ({
    type: 'tierContext',
    game: 'poe1',
    items: [
      {
        listingId: 'L1',
        baseType: 'Diamond Ring',
        mods: [
          {
            statId: 'explicit.stat_life',
            affixName: 'Sanguine',
            tier: 'P2',
            ranges: [{ min: 40, max: 54 }],
            aggregated: false,
            ...over,
          },
        ],
      },
    ],
  })

  it("answers the ladder size only (rank is the site's)", () => {
    expect(resolveTierContext(dataset(), req())).toEqual({
      L1: { 'explicit.stat_life': { count: 3 } },
    })
  })

  it('a "__proto__" listing id cannot pollute Object.prototype (I2)', () => {
    const r = req({ statId: 'count' })
    r.items[0].listingId = '__proto__'
    try {
      const out = resolveTierContext(dataset(), r)
      expect(({} as Record<string, unknown>).count).toBeUndefined()
      expect(Object.hasOwn(out, '__proto__')).toBe(true)
    } finally {
      delete (Object.prototype as Record<string, unknown>).count
    }
  })

  it('omits the count when the site tier exceeds the ladder (R29)', () => {
    expect(resolveTierContext(dataset(), req({ tier: 'P4' }))).toEqual({})
  })

  it('counts a repeated name at the same range once (real dataset, duplicate-name group)', () => {
    const real = JSON.parse(readFileSync(join(process.cwd(), 'src/shared/data/tiers/tiers-poe1.json'), 'utf8'))
    const r = req({
      affixName: 'of Elevated Shaping',
      tier: 'S1',
      ranges: [
        { min: 11, max: 12 },
        { min: 0, max: 0 },
      ],
      aggregated: true,
    })
    r.items[0].baseType = 'Iron Greaves'
    expect(resolveTierContext(real, r).L1['explicit.stat_life']).toEqual({ count: 3 })
  })

  it('omits the count when a name repeats at different ranges (ambiguous group)', () => {
    const real = JSON.parse(readFileSync(join(process.cwd(), 'src/shared/data/tiers/tiers-poe1.json'), 'utf8'))
    const r = req({ affixName: 'of Snuffing', tier: 'S4', ranges: [{ min: 7, max: 8 }] })
    r.items[0].baseType = 'Random Evasion Body'
    expect(resolveTierContext(real, r)).toEqual({})
  })

  it('ignores nameless special-domain entries when ranking', () => {
    const d = dataset()
    d.mods.push({ n: '', l: 45, g: 'IncreasedLife', s: [['base_maximum_life', 120, 130]], t: '' })
    d.pools[0].IncreasedLife = [0, 1, 2, 3]
    expect(resolveTierContext(d, req()).L1['explicit.stat_life']).toEqual({ count: 3 })
  })

  it('does not take a same-range group of another stat that comes first', () => {
    const d = dataset()
    d.mods.push({ n: 'Decoy', l: 1, g: 'Other', s: [['base_maximum_mana', 40, 54]], t: '' })
    d.pools[0] = { Other: [3], IncreasedLife: [0, 1, 2] }
    expect(resolveTierContext(d, req()).L1['explicit.stat_life']).toEqual({ count: 3 })
  })

  it('answers nothing without an affix name (never guesses the group)', () => {
    expect(resolveTierContext(dataset(), req({ affixName: null }))).toEqual({})
    expect(resolveTierContext(dataset(), req({ affixName: 'Localised' }))).toEqual({})
  })

  it('ranks against the real PoE1 dataset the way the site numbers tiers', () => {
    const real = JSON.parse(readFileSync(join(process.cwd(), 'src/shared/data/tiers/tiers-poe1.json'), 'utf8'))
    const r = req({ affixName: 'Stalwart', tier: 'P5', ranges: [{ min: 40, max: 54 }] })
    expect(resolveTierContext(real, r).L1['explicit.stat_life']).toEqual({ count: 8 })
    const s = req({ affixName: 'of the Leviathan', tier: 'S3', ranges: [{ min: 38, max: 42 }] })
    expect(resolveTierContext(real, s).L1['explicit.stat_life']).toEqual({ count: 9 })
  })

  it('omits mods the ladder cannot resolve (unknown base, no range match, bad tier)', () => {
    expect(resolveTierContext(dataset(), req({ ranges: [{ min: 1, max: 2 }] }))).toEqual({})
    expect(resolveTierContext(dataset(), req({ tier: 'X' }))).toEqual({})
    const unknown = req()
    unknown.items[0].baseType = 'Nope'
    expect(resolveTierContext(dataset(), unknown)).toEqual({})
  })
})

describe('isTierContextRequest', () => {
  const ok = {
    type: 'tierContext',
    game: 'poe1',
    items: [
      {
        listingId: 'a',
        baseType: 'Diamond Ring',
        mods: [{ statId: 's', affixName: null, tier: 'P1', ranges: [{ min: 1, max: 2 }], aggregated: false }],
      },
    ],
  }
  it('accepts a well-formed request', () => expect(isTierContextRequest(ok)).toBe(true))
  it('rejects an unknown game', () => expect(isTierContextRequest({ ...ok, game: 'poe3' })).toBe(false))
  it('rejects oversized requests', () => {
    expect(isTierContextRequest({ ...ok, items: Array.from({ length: 201 }, () => ok.items[0]) })).toBe(false)
  })
  it.each(['__proto__', 'constructor', 'prototype'])('rejects %s as a listing id or a stat id', (key) => {
    const a = structuredClone(ok)
    a.items[0].listingId = key
    expect(isTierContextRequest(a)).toBe(false)
    const b = structuredClone(ok)
    b.items[0].mods[0].statId = key
    expect(isTierContextRequest(b)).toBe(false)
  })
  it('caps id lengths at 128', () => {
    const a = structuredClone(ok)
    a.items[0].listingId = 'x'.repeat(128)
    expect(isTierContextRequest(a)).toBe(true)
    a.items[0].listingId = 'x'.repeat(129)
    expect(isTierContextRequest(a)).toBe(false)
    const b = structuredClone(ok)
    b.items[0].mods[0].statId = 's'.repeat(129)
    expect(isTierContextRequest(b)).toBe(false)
  })
  it('rejects non-finite ranges and non-objects', () => {
    const bad = structuredClone(ok)
    bad.items[0].mods[0].ranges = [{ min: Number.NaN, max: 2 }]
    expect(isTierContextRequest(bad)).toBe(false)
    expect(isTierContextRequest(null)).toBe(false)
  })
})

describe('createCacheBlobStore', () => {
  it('is null where the Cache API is missing', () => {
    expect(createCacheBlobStore('x', undefined)).toBeNull()
  })

  it('stores text by key and prunes other keys under the prefix', async () => {
    const entries = new Map<string, string>()
    const cache = {
      match: async (u: string) => (entries.has(u) ? new Response(entries.get(u)) : undefined),
      put: async (u: string, r: Response) => void entries.set(u, await r.text()),
      keys: async () => [...entries.keys()].map((u) => new Request(u)),
      delete: async (r: Request) => entries.delete(r.url),
    }
    const store = createCacheBlobStore('x', { open: async () => cache } as unknown as CacheStorage) as BlobStore
    await store.put('tiers/poe1/a', 'A', 'tiers/poe1/')
    await store.put('tiers/poe2/z', 'Z', 'tiers/poe2/')
    await store.put('tiers/poe1/b', 'B', 'tiers/poe1/')
    expect(await store.get('tiers/poe1/b')).toBe('B')
    expect(await store.get('tiers/poe1/a')).toBeNull()
    expect(await store.get('tiers/poe2/z')).toBe('Z')
  })
})
