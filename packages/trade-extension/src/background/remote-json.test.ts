import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryStorage } from '../storage/memory-kv'
import { createMemoryBlobStore } from './blob-store'
import { createRemoteJson, isObj } from './remote-json'

interface File {
  v: number
}
const text = JSON.stringify({ v: 1 })
const hash = createHash('sha256').update(text).digest('hex')

function setup() {
  const fetchJson = vi.fn(async (_u: string): Promise<unknown> => ({ schemaVersion: 3, perGameHash: { poe2: hash } }))
  const fetchText = vi.fn(async (_u: string) => text)
  const storage = createMemoryStorage()
  const blobs = createMemoryBlobStore()
  const remote = createRemoteJson<File>({
    name: 'things',
    manifestUrl: 'https://example.test/manifest.json',
    fileUrl: (game) => `https://example.test/${game}.json`,
    schemaVersion: 3,
    isValid: (v): v is File => isObj(v) && v.v === 1,
    deps: { fetchJson, fetchText, kv: storage.kv, blobs, now: () => 1_000 },
  })
  return { remote, fetchJson, fetchText, storage, blobs }
}

describe('createRemoteJson', () => {
  it('reads the manifest and the file of the game, and caches under its name', async () => {
    const { remote, fetchJson, fetchText, storage, blobs } = setup()
    expect(await remote.get('poe2')).toEqual({ v: 1 })
    expect(fetchJson).toHaveBeenCalledWith('https://example.test/manifest.json')
    expect(fetchText).toHaveBeenCalledWith('https://example.test/poe2.json')
    expect(storage.data.get('things:meta:poe2')).toEqual({ hash, fetchedAt: 1_000, schemaVersion: 3 })
    expect(await blobs.get(`things/poe2/${hash}`)).toBe(text)
  })

  it('answers null when the file fails its check, and notes the failure', async () => {
    const { remote, storage } = setup()
    expect(await remote.get('poe1')).toBeNull()
    expect(storage.data.get('things:failure:poe1')).toEqual({ failedAt: 1_000 })
  })
})
