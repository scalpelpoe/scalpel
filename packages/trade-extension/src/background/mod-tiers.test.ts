import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { MOD_TIERS_BASE_URL, MOD_TIERS_MANIFEST_URL } from '@shared/endpoints'
import type { ModTiers } from '../mod-tiers/types'
import { createMemoryStorage } from '../storage/memory-kv'
import { createMemoryBlobStore } from './blob-store'
import { createModTiers, isSearchedTiersRequest, isStatTiersRequest } from './mod-tiers'

const file: ModTiers = { schemaVersion: 1, stats: [], ladders: [], sets: [], bases: {}, categories: {} }

function setup(data: unknown, urls?: { manifest: string; base: string }) {
  const text = JSON.stringify(data)
  const hash = createHash('sha256').update(text).digest('hex')
  const fetchJson = vi.fn(async (_u: string): Promise<unknown> => ({ schemaVersion: 1, perGameHash: { poe1: hash } }))
  const fetchText = vi.fn(async (_u: string) => text)
  const blobs = createMemoryBlobStore()
  const deps = { fetchJson, fetchText, kv: createMemoryStorage().kv, blobs, now: () => 1 }
  return { tiers: createModTiers(deps, urls), fetchJson, fetchText, blobs }
}

describe('createModTiers', () => {
  it('fetches from the repo by default', async () => {
    const { tiers, fetchJson, fetchText } = setup(file)
    expect(await tiers.get('poe1')).toEqual(file)
    expect(fetchJson).toHaveBeenCalledWith(MOD_TIERS_MANIFEST_URL)
    expect(fetchText).toHaveBeenCalledWith(`${MOD_TIERS_BASE_URL}mod-tiers-poe1.json`)
  })

  it('takes other URLs, for the packaged copy of a dev build', async () => {
    const { tiers, fetchJson, fetchText } = setup(file, { manifest: 'ext://m.json', base: 'ext://pools/' })
    await tiers.get('poe1')
    expect(fetchJson).toHaveBeenCalledWith('ext://m.json')
    expect(fetchText).toHaveBeenCalledWith('ext://pools/mod-tiers-poe1.json')
  })

  it.each([
    ['another schema version', { ...file, schemaVersion: 2 }],
    ['stats that are no array', { ...file, stats: {} }],
    ['no ladders', { ...file, ladders: undefined }],
    ['no sets', { ...file, sets: undefined }],
    ['bases that are an array', { ...file, bases: [] }],
    ['categories that are null', { ...file, categories: null }],
    ['not an object', 'mod tiers'],
  ])('rejects a file with %s', async (_, data) => {
    const { tiers, blobs } = setup(data)
    expect(await tiers.get('poe1')).toBeNull()
    expect(blobs.data.size).toBe(0)
  })
})

describe('isStatTiersRequest', () => {
  const item = { name: null, type: 'Iron Ring', category: null, rarity: 'rare' }
  const ok = { type: 'statTiers', game: 'poe1', statId: 'explicit.stat_1', item }

  it('accepts a well-formed request', () => {
    expect(isStatTiersRequest(ok)).toBe(true)
    expect(isStatTiersRequest({ ...ok, game: 'poe2', statId: 'x'.repeat(128) })).toBe(true)
  })

  it.each([
    null,
    { ...ok, type: 'itemMods' },
    { ...ok, game: 'poe3' },
    { ...ok, statId: 1 },
    { ...ok, statId: undefined },
    { ...ok, statId: 'x'.repeat(129) },
    { ...ok, item: null },
    { ...ok, item: { ...item, type: 1 } },
  ])('rejects %o', (message) => expect(isStatTiersRequest(message)).toBe(false))
})

describe('isSearchedTiersRequest', () => {
  const ok = {
    type: 'searchedTiers',
    game: 'poe2',
    stats: [{ statId: 'explicit.stat_1', min: [5], max: [] }],
    bases: ['Iron Ring'],
  }

  it('accepts a well-formed request', () => {
    expect(isSearchedTiersRequest(ok)).toBe(true)
    expect(isSearchedTiersRequest({ ...ok, stats: [{ statId: 'a', min: [], max: [-3.5] }], bases: [] })).toBe(true)
  })

  it.each([
    null,
    { ...ok, type: 'statTiers' },
    { ...ok, game: 'poe3' },
    { ...ok, stats: {} },
    { ...ok, stats: [null] },
    { ...ok, stats: [{ statId: 1, min: [], max: [] }] },
    { ...ok, stats: [{ statId: 'a', min: ['5'], max: [] }] },
    { ...ok, stats: [{ statId: 'a', min: 5, max: [] }] },
    { ...ok, stats: [{ statId: 'a', min: Array(51).fill(5), max: [] }] },
    { ...ok, stats: Array(101).fill(ok.stats[0]) },
    { ...ok, bases: 'Iron Ring' },
    { ...ok, bases: [1] },
    { ...ok, bases: ['x'.repeat(129)] },
    { ...ok, bases: Array(201).fill('Iron Ring') },
  ])('rejects %o', (message) => expect(isSearchedTiersRequest(message)).toBe(false))
})
