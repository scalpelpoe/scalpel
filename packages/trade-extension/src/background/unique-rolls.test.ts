import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { UNIQUE_ROLLS_BASE_URL, UNIQUE_ROLLS_MANIFEST_URL } from '@shared/endpoints'
import { createMemoryStorage } from '../storage/memory-kv'
import type { UniqueRolls } from '../unique-rolls/types'
import { createMemoryBlobStore } from './blob-store'
import { createUniqueRolls, isUniqueRollsRequest } from './unique-rolls'

const file: UniqueRolls = { schemaVersion: 1, stats: ['explicit.life'], uniques: { Headhunter: { 0: [50, 60] } } }

function setup(data: unknown, urls?: { manifest: string; base: string }) {
  const text = JSON.stringify(data)
  const hash = createHash('sha256').update(text).digest('hex')
  const fetchJson = vi.fn(async (_u: string): Promise<unknown> => ({ schemaVersion: 1, perGameHash: { poe2: hash } }))
  const fetchText = vi.fn(async (_u: string) => text)
  const blobs = createMemoryBlobStore()
  const deps = { fetchJson, fetchText, kv: createMemoryStorage().kv, blobs, now: () => 1 }
  return { rolls: createUniqueRolls(deps, urls), fetchJson, fetchText, blobs }
}

describe('createUniqueRolls', () => {
  it('fetches from the repo by default', async () => {
    const { rolls, fetchJson, fetchText } = setup(file)
    expect(await rolls.get('poe2')).toEqual(file)
    expect(fetchJson).toHaveBeenCalledWith(UNIQUE_ROLLS_MANIFEST_URL)
    expect(fetchText).toHaveBeenCalledWith(`${UNIQUE_ROLLS_BASE_URL}unique-rolls-poe2.json`)
  })

  it('takes other URLs, for the packaged copy of a dev build', async () => {
    const { rolls, fetchText } = setup(file, { manifest: 'ext://m.json', base: 'ext://pools/' })
    await rolls.get('poe2')
    expect(fetchText).toHaveBeenCalledWith('ext://pools/unique-rolls-poe2.json')
  })

  it.each([
    ['another schema version', { ...file, schemaVersion: 2 }],
    ['stats that are no array', { ...file, stats: {} }],
    ['uniques that are an array', { ...file, uniques: [] }],
    ['not an object', 'rolls'],
  ])('rejects a file with %s', async (_, data) => {
    const { rolls, blobs } = setup(data)
    expect(await rolls.get('poe2')).toBeNull()
    expect(blobs.data.size).toBe(0)
  })
})

describe('isUniqueRollsRequest', () => {
  const ok = { type: 'uniqueRolls', game: 'poe1', name: 'Headhunter' }
  it('accepts a well-formed request', () => {
    expect(isUniqueRollsRequest(ok)).toBe(true)
    expect(isUniqueRollsRequest({ ...ok, game: 'poe2', name: 'x'.repeat(128) })).toBe(true)
  })
  it.each([
    null,
    { ...ok, type: 'statTiers' },
    { ...ok, game: 'poe3' },
    { ...ok, game: null },
    { ...ok, name: null },
    { ...ok, name: 'x'.repeat(129) },
  ])('rejects %o', (message) => expect(isUniqueRollsRequest(message)).toBe(false))
})
