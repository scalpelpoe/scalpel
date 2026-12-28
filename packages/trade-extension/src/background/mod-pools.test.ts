import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { MOD_POOLS_BASE_URL, MOD_POOLS_MANIFEST_URL } from '@shared/endpoints'
import type { ModPools } from '../mod-pools/types'
import { createMemoryStorage } from '../storage/memory-kv'
import { createMemoryBlobStore } from './blob-store'
import { createModPools, isItemModsRequest } from './mod-pools'

const file: ModPools = {
  schemaVersion: 1,
  ids: [],
  unexplained: [],
  sets: [],
  bases: {},
  uniques: {},
  categories: {},
  unmatched: 0,
}

function setup(data: unknown, urls?: { manifest: string; base: string }) {
  const text = JSON.stringify(data)
  const hash = createHash('sha256').update(text).digest('hex')
  const fetchJson = vi.fn(async (_u: string): Promise<unknown> => ({ schemaVersion: 1, perGameHash: { poe1: hash } }))
  const fetchText = vi.fn(async (_u: string) => text)
  const blobs = createMemoryBlobStore()
  const deps = { fetchJson, fetchText, kv: createMemoryStorage().kv, blobs, now: () => 1 }
  return { pools: createModPools(deps, urls), fetchJson, fetchText, blobs }
}

describe('createModPools', () => {
  it('fetches from the repo by default', async () => {
    const { pools, fetchJson, fetchText } = setup(file)
    expect(await pools.get('poe1')).toEqual(file)
    expect(fetchJson).toHaveBeenCalledWith(MOD_POOLS_MANIFEST_URL)
    expect(fetchText).toHaveBeenCalledWith(`${MOD_POOLS_BASE_URL}mod-pools-poe1.json`)
  })

  it('takes other URLs, for the packaged copy of a dev build', async () => {
    const { pools, fetchJson, fetchText } = setup(file, { manifest: 'ext://m.json', base: 'ext://pools/' })
    await pools.get('poe1')
    expect(fetchJson).toHaveBeenCalledWith('ext://m.json')
    expect(fetchText).toHaveBeenCalledWith('ext://pools/mod-pools-poe1.json')
  })

  it.each([
    ['another schema version', { ...file, schemaVersion: 2 }],
    ['ids that are no array', { ...file, ids: {} }],
    ['no sets', { ...file, sets: undefined }],
    ['bases that are an array', { ...file, bases: [] }],
    ['categories that are null', { ...file, categories: null }],
    ['no count of unmatched stats', { ...file, unmatched: undefined }],
    ['a count of unmatched stats that is no number', { ...file, unmatched: '0' }],
    ['not an object', 'mod pools'],
  ])('rejects a file with %s', async (_, data) => {
    const { pools, blobs } = setup(data)
    expect(await pools.get('poe1')).toBeNull()
    expect(blobs.data.size).toBe(0)
  })
})

describe('isItemModsRequest', () => {
  const item = { name: null, type: 'Cobalt Jewel', category: null, rarity: 'rare' }
  const ok = { type: 'itemMods', game: 'poe1', item }

  it('accepts a well-formed request', () => {
    expect(isItemModsRequest(ok)).toBe(true)
    expect(isItemModsRequest({ ...ok, game: 'poe2', item: { ...item, type: 'x'.repeat(128) } })).toBe(true)
  })

  it.each([
    null,
    { ...ok, type: 'other' },
    { ...ok, game: 'poe3' },
    { ...ok, item: null },
    { ...ok, item: { ...item, name: 1 } },
    { ...ok, item: { ...item, rarity: undefined } },
    { ...ok, item: { ...item, category: 'x'.repeat(129) } },
  ])('rejects %o', (message) => expect(isItemModsRequest(message)).toBe(false))
})
