// Reads the files of the build before, which tell whether a source broke.

import fs from 'node:fs'
import path from 'node:path'

export const GAMES = ['poe1', 'poe2']
export const MANIFEST = 'mod-pools-manifest.json'
export const poolsFile = (game) => `mod-pools-${game}.json`
export const siteStatsFile = (game) => `site-stats-${game}.json`
export const sizesFile = (game) => `source-sizes-${game}.json`
/** All that a build writes. */
export const DATA_FILES = [
  ...GAMES.flatMap((game) => [poolsFile(game), siteStatsFile(game), sizesFile(game)]),
  MANIFEST,
]

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const isPools = (file) =>
  isRecord(file) &&
  [file.ids, file.unexplained, file.sets].every(Array.isArray) &&
  [file.bases, file.uniques].every(isRecord)
const isSiteStats = (stats) => Array.isArray(stats) && stats.every((stat) => typeof stat?.id === 'string')
const isSizes = (sizes) => isRecord(sizes) && Object.values(sizes).every(Number.isInteger)

/** Undefined for text that isn't JSON. Its error would print the whole file, which is one line of a megabyte. */
function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * `{poe1, poe2}`, each with `pools`, `sizes` and `siteStats`. Undefined for a file that isn't there. A folder without any is the
 * first run. In any other, the lists of both games and the sizes of their sources have to be there and whole, as without them
 * nothing would notice what is lost. `force` goes on without them.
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
      },
    ]),
  )
}
