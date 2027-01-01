import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_FILES, readLast } from './last.mjs'
import { TIERS_SCHEMA } from './tiers.mjs'
import { ROLLS_SCHEMA } from './unique-rolls.mjs'

const POOLS = {
  ids: ['explicit.A'],
  unexplained: [],
  sets: [[0]],
  bases: { Rope: ['accessory.belt', 0, 0] },
  uniques: {},
}
const STATS = [{ id: 'explicit.A', text: 'A' }]
const SIZES = { mods: 1, bench: 2 }
const TIERS = {
  schemaVersion: TIERS_SCHEMA,
  stats: ['life'],
  ladders: [{ affix: 'p', tiers: [[1, 'Hale', 1, 10, 19, '10–19']] }],
  sets: [{ 0: [0] }],
  bases: { Rope: ['accessory.belt', 0] },
  categories: { 'accessory.belt': { label: 'Belt', leaves: ['accessory.belt'] } },
}
const ROLLS = { schemaVersion: ROLLS_SCHEMA, stats: ['explicit.A'], uniques: { Headhunter: { 0: [40, 60] } } }
const ALL = {
  'mod-pools-poe1.json': POOLS,
  'mod-pools-poe2.json': POOLS,
  'source-sizes-poe1.json': SIZES,
  'source-sizes-poe2.json': SIZES,
  'site-stats-poe1.json': STATS,
  'site-stats-poe2.json': STATS,
  'mod-pools-manifest.json': {},
  'mod-tiers-poe1.json': TIERS,
  'mod-tiers-poe2.json': TIERS,
  'mod-tiers-manifest.json': {},
  'unique-rolls-poe1.json': ROLLS,
  'unique-rolls-poe2.json': ROLLS,
  'unique-rolls-manifest.json': {},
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
      poe1: { pools: POOLS, sizes: SIZES, siteStats: STATS, tiers: TIERS, rolls: ROLLS },
      poe2: { pools: POOLS, sizes: SIZES, siteStats: STATS, tiers: TIERS, rolls: ROLLS },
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

  it.each(
    Object.keys(ALL).filter((name) => name !== 'mod-pools-poe2.json'),
  )('stops when there is %s but not the lists of a game', (name) => {
    write({ [name]: ALL[name] })
    expect(() => readLast(dir)).toThrow(/^No (mod-pools|source-sizes)-poe\d\.json in .*--force/)
    expect(readLast(dir, { force: true }).poe2.pools).toBe(undefined)
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/WARNING: No mod-pools-poe2\.json/))
  })

  it('stops when only the sizes of a game are missing', () => {
    const { 'source-sizes-poe1.json': _, ...others } = ALL
    write(others)
    expect(() => readLast(dir)).toThrow(/^No source-sizes-poe1\.json in .*--force/)
    const rest = { pools: POOLS, sizes: undefined, siteStats: STATS, tiers: TIERS, rolls: ROLLS }
    expect(readLast(dir, { force: true }).poe1).toEqual(rest)
  })

  it('goes on without the stats, which only a build that the site refuses needs', () => {
    const { 'site-stats-poe1.json': _, ...others } = ALL
    write(others)
    expect(readLast(dir).poe1).toEqual({ pools: POOLS, sizes: SIZES, siteStats: undefined, tiers: TIERS, rolls: ROLLS })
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

  it('has no tiers on the first run that writes them, without a word', () => {
    const { 'mod-tiers-poe1.json': _, 'mod-tiers-poe2.json': __, 'mod-tiers-manifest.json': ___, ...others } = ALL
    write(others)
    expect(readLast(dir).poe1.tiers).toBe(undefined)
    expect(readLast(dir).poe2.pools).toEqual(POOLS)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it.each([
    ['half a file', long],
    ['nothing', ''],
    ['another shape', {}],
    ['another schema', { ...TIERS, schemaVersion: TIERS_SCHEMA + 1 }],
    ['no ladders', { ...TIERS, ladders: undefined }],
    ['a ladder without tiers', { ...TIERS, ladders: [{ affix: 'p' }] }],
    ['a set with a ladder that is not there', { ...TIERS, sets: [{ 0: [1] }] }],
    ['a set that is no record', { ...TIERS, sets: [null] }],
    ['a base with a set that is not there', { ...TIERS, bases: { Rope: ['accessory.belt', 1] } }],
    ['a base of another shape', { ...TIERS, bases: { Rope: 0 } }],
    ['no categories', { ...TIERS, categories: undefined }],
  ])('goes on without tiers when their file has %s, forced or not', (_, content) => {
    write({ ...ALL, 'mod-tiers-poe2.json': content })
    const { poe1, poe2 } = readLast(dir)
    expect(poe2).toEqual({ pools: POOLS, sizes: SIZES, siteStats: STATS, tiers: undefined, rolls: ROLLS })
    expect(poe1.tiers).toEqual(TIERS)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('mod-tiers-poe2.json'))
    expect(console.warn.mock.calls[0][0].length).toBeLessThan(400)
  })

  it.each([
    ['another schema', { ...ROLLS, schemaVersion: 0 }],
    ['a stat that it has no id for', { ...ROLLS, uniques: { Headhunter: { 1: [40, 60] } } }],
    ['a roll without an end', { ...ROLLS, uniques: { Headhunter: { 0: [40] } } }],
    ['half of its text', '{"schemaVersion":'],
  ])('goes on without rolls when their file has %s', (_, content) => {
    write({ ...ALL, 'unique-rolls-poe1.json': content })
    const { poe1, poe2 } = readLast(dir)
    expect(poe1).toEqual({ pools: POOLS, sizes: SIZES, siteStats: STATS, tiers: TIERS, rolls: undefined })
    expect(poe2.rolls).toEqual(ROLLS)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('unique-rolls-poe1.json'))
  })
})
