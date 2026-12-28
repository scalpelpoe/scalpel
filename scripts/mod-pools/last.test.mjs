import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_FILES, readLast } from './last.mjs'

const POOLS = { ids: ['explicit.A'], unexplained: [], sets: [[0]], bases: { Rope: ['accessory.belt', 0, 0] }, uniques: {} }
const STATS = [{ id: 'explicit.A', text: 'A' }]
const SIZES = { mods: 1, bench: 2 }
const ALL = {
  'mod-pools-poe1.json': POOLS,
  'mod-pools-poe2.json': POOLS,
  'source-sizes-poe1.json': SIZES,
  'source-sizes-poe2.json': SIZES,
  'site-stats-poe1.json': STATS,
  'site-stats-poe2.json': STATS,
  'mod-pools-manifest.json': {},
}

describe('readLast', () => {
  let dir
  const write = (files) => {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content))
    }
  }
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-data-'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true })
    vi.restoreAllMocks()
  })

  it('names all the files that the build writes', () => {
    expect([...DATA_FILES].sort()).toEqual(Object.keys(ALL).sort())
  })

  it('reads the lists, the sizes and the stats of both games', () => {
    write(ALL)
    expect(readLast(dir)).toEqual({
      poe1: { pools: POOLS, sizes: SIZES, siteStats: STATS },
      poe2: { pools: POOLS, sizes: SIZES, siteStats: STATS },
    })
    expect(console.warn).not.toHaveBeenCalled()
  })

  const none = { pools: undefined, sizes: undefined, siteStats: undefined }
  const nothing = { poe1: none, poe2: none }
  it('has nothing on the first run', () => {
    write({ 'selectors.json': {} })
    expect(readLast(dir)).toEqual(nothing)
    expect(readLast(path.join(dir, 'not-there'))).toEqual(nothing)
  })

  it.each(Object.keys(ALL).filter((name) => name !== 'mod-pools-poe2.json'))(
    'stops when there is %s but not the lists of a game',
    (name) => {
      write({ [name]: ALL[name] })
      expect(() => readLast(dir)).toThrow(/^No (mod-pools|source-sizes)-poe\d\.json in .*--force/)
      expect(readLast(dir, { force: true }).poe2.pools).toBe(undefined)
      expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/WARNING: No mod-pools-poe2\.json/))
    },
  )

  it('stops when only the sizes of a game are missing', () => {
    const { 'source-sizes-poe1.json': _, ...others } = ALL
    write(others)
    expect(() => readLast(dir)).toThrow(/^No source-sizes-poe1\.json in .*--force/)
    expect(readLast(dir, { force: true }).poe1).toEqual({ pools: POOLS, sizes: undefined, siteStats: STATS })
  })

  it('goes on without the stats, which only a build that the site refuses needs', () => {
    const { 'site-stats-poe1.json': _, ...others } = ALL
    write(others)
    expect(readLast(dir).poe1).toEqual({ pools: POOLS, sizes: SIZES, siteStats: undefined })
  })

  const long = `{"ids":[${'"explicit.stat_1",'.repeat(50_000)}`
  it.each([
    ['mod-pools-poe1.json', 'half a file', long],
    ['mod-pools-poe1.json', 'nothing', ''],
    ['mod-pools-poe1.json', 'another shape', {}],
    ['source-sizes-poe2.json', 'half a file', '{"mods":'],
    ['source-sizes-poe2.json', 'another shape', { mods: '1' }],
    ['site-stats-poe2.json', 'half a file', long],
    ['site-stats-poe2.json', 'another shape', { result: [] }],
  ])('stops with a short error when %s has %s, and goes on without it when forced', (name, _, content) => {
    write({ ...ALL, [name]: content })
    let error
    try {
      readLast(dir)
    } catch (thrown) {
      error = thrown
    }
    expect(error?.message).toContain(name)
    expect(error.message).toContain('--force')
    expect(error.message.length).toBeLessThan(400)
    expect(error.cause).toBe(undefined)

    const game = name.match(/poe\d/)[0]
    const forced = readLast(dir, { force: true })[game]
    const kind = { mod: 'pools', source: 'sizes', site: 'siteStats' }[name.split('-')[0]]
    expect(forced[kind]).toBe(undefined)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(name))
  })
})
