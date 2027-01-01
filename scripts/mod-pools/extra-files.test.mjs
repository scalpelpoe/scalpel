import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { rollFiles, tierFiles } from './extra-files.mjs'
import { TIERS_SCHEMA } from './tiers.mjs'
import { ROLLS_SCHEMA } from './unique-rolls.mjs'

/** A file with `count` tiers of one stat on one base. */
const tiers = (count) => ({
  schemaVersion: TIERS_SCHEMA,
  stats: ['life'],
  ladders: [{ affix: 'p', tiers: Array.from({ length: count }, (_, i) => [i + 1, 'Hale', 1, 10, 19, '10–19']) }],
  sets: [{ 0: [0] }],
  bases: { 'Iron Ring': ['accessory.ring', 0] },
  categories: {},
})
const both = (poe1, poe2 = poe1) => ({ poe1, poe2 })
const NAMES = ['mod-tiers-manifest.json', 'mod-tiers-poe1.json', 'mod-tiers-poe2.json']
const names = ({ files }) => [...files.keys()].sort()
const fileOf = ({ files }, name) => JSON.parse(files.get(name))
/** The manifest has the hash of what is written, for each game that is. */
function expectHashes({ files }) {
  const { schemaVersion, perGameHash } = JSON.parse(files.get('mod-tiers-manifest.json'))
  expect(schemaVersion).toBe(TIERS_SCHEMA)
  const written = [...files.keys()].filter((name) => name !== 'mod-tiers-manifest.json')
  expect(Object.keys(perGameHash).map((game) => `mod-tiers-${game}.json`)).toEqual(written)
  for (const [game, hash] of Object.entries(perGameHash)) {
    expect(hash).toBe(
      createHash('sha256')
        .update(files.get(`mod-tiers-${game}.json`))
        .digest('hex'),
    )
  }
}

describe('tierFiles', () => {
  it('writes both games and the manifest', () => {
    const result = tierFiles(both(tiers(3), tiers(4)), both(tiers(2)))
    expect(names(result)).toEqual(NAMES)
    expect(result.files.get('mod-tiers-poe1.json')).toBe(`${JSON.stringify(tiers(3))}\n`)
    expect(fileOf(result, 'mod-tiers-poe2.json')).toEqual(tiers(4))
    expectHashes(result)
    expect(result).toMatchObject({ problems: [], taken: [] })
  })

  it('has no problem on the first run, without last files', () => {
    const result = tierFiles(both(tiers(3)), both(undefined))
    expect(names(result)).toEqual(NAMES)
    expect(result.problems).toEqual([])
  })

  it.each([
    ['an error', new Error('no tiers to be had'), 'poe2: no tiers to be had'],
    ['a loss', tiers(1), 'poe2 tiers: 10 last time, 1 now'],
  ])('keeps the last files of both games after %s in one', (_, broken, problem) => {
    const result = tierFiles(both(tiers(12), broken), both(tiers(10)))
    expect(names(result)).toEqual(NAMES)
    expect(fileOf(result, 'mod-tiers-poe1.json')).toEqual(tiers(10))
    expect(fileOf(result, 'mod-tiers-poe2.json')).toEqual(tiers(10))
    expectHashes(result)
    expect(result).toMatchObject({ problems: [problem], taken: [] })
  })

  it('writes no files after an error when there are no last ones', () => {
    const result = tierFiles(both(tiers(12), new Error('boom')), both(undefined))
    expect(result.files.size).toBe(0)
    expect(result.problems).toEqual(['poe2: boom'])
  })

  it('keeps the one last file that there is, as each publish replaces the whole branch', () => {
    const result = tierFiles(both(new Error('boom'), tiers(12)), both(undefined, tiers(10)))
    expect(names(result)).toEqual(['mod-tiers-manifest.json', 'mod-tiers-poe2.json'])
    expect(fileOf(result, 'mod-tiers-poe2.json')).toEqual(tiers(10))
    expectHashes(result)
  })

  it('takes a loss when forced, and says so', () => {
    const result = tierFiles(both(tiers(12), tiers(1)), both(tiers(10)), { force: true })
    expect(fileOf(result, 'mod-tiers-poe2.json')).toEqual(tiers(1))
    expectHashes(result)
    expect(result).toMatchObject({ problems: [], taken: ['poe2 tiers: 10 last time, 1 now'] })
  })

  it('keeps the last files after an error, forced or not', () => {
    const result = tierFiles(both(new Error('boom'), tiers(1)), both(tiers(10)), { force: true })
    expect(fileOf(result, 'mod-tiers-poe2.json')).toEqual(tiers(10))
    expect(result.problems).toEqual(['poe1: boom'])
  })
})

describe('rollFiles', () => {
  const rolls = (count) => ({
    schemaVersion: ROLLS_SCHEMA,
    stats: ['explicit.life'],
    uniques: Object.fromEntries(Array.from({ length: count }, (_, i) => [`Ring ${i}`, { 0: [10, 19] }])),
  })

  it('writes both games and a manifest of their own', () => {
    const { files, problems } = rollFiles(both(rolls(3), rolls(4)), both(undefined))
    expect(problems).toEqual([])
    expect([...files.keys()]).toEqual([
      'unique-rolls-poe1.json',
      'unique-rolls-poe2.json',
      'unique-rolls-manifest.json',
    ])
    const { schemaVersion, perGameHash } = JSON.parse(files.get('unique-rolls-manifest.json'))
    expect(schemaVersion).toBe(ROLLS_SCHEMA)
    expect(perGameHash.poe2).toBe(createHash('sha256').update(files.get('unique-rolls-poe2.json')).digest('hex'))
  })

  it('keeps the last files of both games after a loss in one', () => {
    const result = rollFiles(both(rolls(10), rolls(8)), both(rolls(10)))
    expect(fileOf(result, 'unique-rolls-poe2.json')).toEqual(rolls(10))
    expect(result.problems).toEqual(['poe2 uniques: 10 last time, 8 now', 'poe2 rolls: 10 last time, 8 now'])
  })
})
