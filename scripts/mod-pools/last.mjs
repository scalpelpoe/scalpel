// Reads the files of the build before, which tell whether a source broke.

import fs from 'node:fs'
import path from 'node:path'
import { TIERS_SCHEMA } from './tiers.mjs'
import { ROLLS_SCHEMA } from './unique-rolls.mjs'

export const GAMES = ['poe1', 'poe2']
export const MANIFEST = 'mod-pools-manifest.json'
export const poolsFile = (game) => `mod-pools-${game}.json`
export const siteStatsFile = (game) => `site-stats-${game}.json`
export const sizesFile = (game) => `source-sizes-${game}.json`
export const TIERS_MANIFEST = 'mod-tiers-manifest.json'
export const tiersFile = (game) => `mod-tiers-${game}.json`
export const ROLLS_MANIFEST = 'unique-rolls-manifest.json'
export const rollsFile = (game) => `unique-rolls-${game}.json`
/** All that a build writes. */
export const DATA_FILES = [
  ...GAMES.flatMap((game) => [poolsFile(game), siteStatsFile(game), sizesFile(game)]),
  MANIFEST,
  ...GAMES.map(tiersFile),
  TIERS_MANIFEST,
  ...GAMES.map(rollsFile),
  ROLLS_MANIFEST,
]

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const isPools = (file) =>
  isRecord(file) &&
  [file.ids, file.unexplained, file.sets].every(Array.isArray) &&
  [file.bases, file.uniques].every(isRecord)
const isSiteStats = (stats) => Array.isArray(stats) && stats.every((stat) => typeof stat?.id === 'string')
const isSizes = (sizes) => isRecord(sizes) && Object.values(sizes).every(Number.isInteger)
const isAt = (list, at) => Number.isInteger(at) && at >= 0 && at < list.length
/** As far as the comparison and the extension read it, down to each index into another list. */
function isTiers(file) {
  if (!isRecord(file) || file.schemaVersion !== TIERS_SCHEMA) return false
  const { stats, ladders, sets, bases, categories } = file
  return (
    [stats, ladders, sets].every(Array.isArray) &&
    [bases, categories].every(isRecord) &&
    ladders.every((ladder) => Array.isArray(ladder?.tiers) && ladder.tiers.every(Array.isArray)) &&
    sets.every(
      (set) =>
        isRecord(set) && Object.values(set).every((at) => Array.isArray(at) && at.every((i) => isAt(ladders, i))),
    ) &&
    Object.values(bases).every((base) => Array.isArray(base) && isAt(sets, base[1])) &&
    Object.values(categories).every((category) => Array.isArray(category?.leaves))
  )
}
function isRolls(file) {
  if (!isRecord(file) || file.schemaVersion !== ROLLS_SCHEMA) return false
  const { stats, uniques } = file
  const isRoll = (roll) => Array.isArray(roll) && roll.length >= 2 && roll.every(Number.isFinite)
  return (
    Array.isArray(stats) &&
    isRecord(uniques) &&
    Object.values(uniques).every(
      (rolls) =>
        isRecord(rolls) && Object.entries(rolls).every(([at, roll]) => isAt(stats, Number(at)) && isRoll(roll)),
    )
  )
}

/** Undefined for text that isn't JSON. Its error would print the whole file, which is one line of a megabyte. */
function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * `{poe1, poe2}`, each with `pools`, `sizes`, `siteStats`, `tiers` and `rolls`. Undefined for a file that isn't there. A folder without
 * any is the first run. In any other, the lists of both games and the sizes of their sources have to be there and whole, as
 * without them nothing would notice what is lost. `force` goes on without them. Tiers and rolls never stop a build: a broken
 * file of them counts as not there.
 */
export function readLast(dir, { force = false } = {}) {
  const isThere = (name) => fs.existsSync(path.join(dir, name))
  const refuse = (problem) => {
    if (!force) throw new Error(`${problem}. --force goes on without it`)
    console.warn(`WARNING: ${problem}`)
  }
  const read = (name, isWhole) => {
    if (!isThere(name)) return undefined
    const content = parse(fs.readFileSync(path.join(dir, name), 'utf8'))
    if (isWhole(content)) return content
    refuse(`${path.join(dir, name)} is broken`)
  }
  const readExtra = (name, isWhole) => {
    if (!isThere(name)) return undefined
    const content = parse(fs.readFileSync(path.join(dir, name), 'utf8'))
    if (isWhole(content)) return content
    console.warn(`WARNING: ${path.join(dir, name)} is broken or of another schema, so it counts as not there`)
  }
  if (DATA_FILES.some(isThere)) {
    const needed = GAMES.flatMap((game) => [poolsFile(game), sizesFile(game)])
    for (const name of needed) if (!isThere(name)) refuse(`No ${name} in ${dir}, but other files are there`)
  }
  return Object.fromEntries(
    GAMES.map((game) => [
      game,
      {
        pools: read(poolsFile(game), isPools),
        sizes: read(sizesFile(game), isSizes),
        siteStats: read(siteStatsFile(game), isSiteStats),
        tiers: readExtra(tiersFile(game), isTiers),
        rolls: readExtra(rollsFile(game), isRolls),
      },
    ]),
  )
}
