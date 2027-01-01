#!/usr/bin/env node
/**
 * Builds mod-pools-poe{1,2}.json and their manifest: which stats of the trade site each item can have. Also
 * site-stats-poe{1,2}.json, the site's stat list, for a build that the site refuses, and source-sizes-poe{1,2}.json, how
 * many entries each source has, for the next build to compare with. And mod-tiers-poe{1,2}.json with a manifest of their
 * own: the tiers of each stat on each base. And unique-rolls-poe{1,2}.json with theirs: how far each stat of a unique
 * rolls. scripts/mod-pools has the parts.
 * publish-mod-data.yml runs it every day and publishes the files.
 *
 * Usage: node scripts/build-mod-pools.mjs [--cache <dir>] [--last <dir>] [--out <dir>] [--force] [--report]
 *   --cache  keeps the downloads in a folder and reads them from there the next time
 *   --last   the folder with the files of the build before. Default: packages/trade-extension/data
 *   --out    the folder to write to. Default: the same
 *   --force  writes the files even when a source looks broken, or when a last file is broken or missing. It builds with what
 *            can be read, and goes on without a source that is gone for good. It still stops without mods, base items,
 *            translations, categories or the site's stat list, as nothing works without those
 *   --report prints the stats that are unexplained, in doubt or on no item, and why. The warnings always print
 *
 * A source looks broken when a field or value that the build needs is gone from it, when it has over 10% fewer entries than
 * last time, or when the lists made of it lose too much. Then the build says what, writes nothing and exits with 1. A folder
 * without any last file is the first run, which has nothing to compare with.
 *
 * The tiers and the rolls never hold back the other files. When either can't be built or loses too much, the build writes its
 * last files again, writes the rest as usual and exits with 3. --force takes a loss, not a build that failed.
 *
 * GITHUB_TOKEN, when set, goes to api.github.com only, for its rate limit.
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { findLosses } from './mod-pools/compare.mjs'
import { rollFiles, tierFiles } from './mod-pools/extra-files.mjs'
import { GAMES, MANIFEST, poolsFile, readLast, siteStatsFile, sizesFile } from './mod-pools/last.mjs'
import { packPools, SCHEMA_VERSION } from './mod-pools/pack.mjs'
import { checkSizes, checkSources, sizesOf } from './mod-pools/source-check.mjs'
import { fetchSources, joinSources } from './mod-pools/sources.mjs'
import { createStatIndex } from './mod-pools/stats.mjs'
import { packTiers } from './mod-pools/tiers.mjs'
import { packRolls } from './mod-pools/unique-rolls.mjs'

const DATA = fileURLToPath(new URL('../packages/trade-extension/data/', import.meta.url))

const oneLine = (text) => text.replace(/\n/g, ' / ')
const listStats = (stats) => stats.map(([id, text]) => `    ${id}  ${oneLine(text)}`).join('\n')
/** With the mods that carry each stat, and the stats of the same mods together: one search can settle those. */
const listByFamily = (stats) =>
  stats
    .map(([id, text, families]) => [families.length ? families.join(', ') : 'no mod', id, text])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([families, id, text]) => `    ${id}  ${oneLine(text)}  [${families}]`)
    .join('\n')

const kb = (bytes) => `${Math.round(bytes / 1000)} kB`
const sizeOf = (content) => `${kb(Buffer.byteLength(content))}, ${kb(gzipSync(content).length)} with gzip`
function printSummary(game, content, file, report) {
  const size = sizeOf(content)
  console.log(
    `${game}: ${file.ids.length} stats, ${Object.keys(file.bases).length} bases, ${file.sets.length} sets, ${size}`,
  )
  console.log(`  ${report.unexplained.length} unexplained, ${report.inDoubt.length} in doubt. --report lists them`)
  for (const warning of report.warnings) console.warn(`  WARNING: ${warning}`)
}

function printTierSummary(game, { file, report }) {
  const size = sizeOf(`${JSON.stringify(file)}\n`)
  console.log(
    `${game} tiers: ${Object.keys(file.bases).length} bases, ${file.stats.length} stats, ${file.ladders.length} lists, ${size}`,
  )
  const unsure = Object.entries(report.unsure).map(([reason, count]) => `${count} with ${reason}`)
  console.log(`  unsure lists, left out: ${unsure.join(', ') || 'none'}`)
  if (options.report && report.worst.length)
    console.log(`  groups that lose the most:\n    ${report.worst.join('\n    ')}`)
}

function printRollSummary(game, { file, report }) {
  const size = sizeOf(`${JSON.stringify(file)}\n`)
  console.log(`${game} rolls: ${Object.keys(file.uniques).length} uniques, ${file.stats.length} stats, ${size}`)
  // Most of them don't roll: the site has a number where the mod has a word
  if (options.report) console.log(`  left out, as they can't be read:\n    ${report.unread.join('\n    ')}`)
}

function printReport(report) {
  const whys = new Map()
  for (const { reason, why } of report.explained.values()) {
    const line = `${reason}: ${why}`
    whys.set(line, (whys.get(line) ?? 0) + 1)
  }
  console.log(`  on no item: ${JSON.stringify(report.reasons)}`)
  for (const [line, count] of [...whys].sort((a, b) => b[1] - a[1])) console.log(`    ${count}  ${line}`)
  if (report.outdatedChecks.length) {
    console.log(`  in site-checked.json, but the data decides without it: ${report.outdatedChecks.join(', ')}`)
  }
  for (const [id, name] of report.unknownChecks) {
    console.log(`  site-checked.json has ${name} for ${id}, which is no category, base or unique`)
  }
  if (report.conflicts.length) {
    console.log(
      `  ${report.conflicts.length} that no listing had, and the data puts on an item:\n${listStats(report.conflicts)}`,
    )
  }
  console.log(`  ${report.inDoubt.length} in doubt: an item has them, and so does a mod without a place`)
  for (const [category, bases] of report.unevenCategories) {
    console.log(`  ${category}: some bases have stats, but not ${bases.join(', ')}`)
  }
  if (report.unknownCultivated.length) {
    console.log(`  in cultivated.json, but no unique with data: ${report.unknownCultivated.join(', ')}`)
  }
  if (report.openBases.length) console.log(`  bases of uniques without data: ${report.openBases.join(', ')}`)
  console.log(`  ${report.strays.length} stats that some map has, and no mod says which:\n${listStats(report.strays)}`)
  console.log(`  ${report.unexplained.length} unexplained:\n${listByFamily(report.unexplained)}\n`)
}

const { values: options } = parseArgs({
  options: {
    cache: { type: 'string' },
    last: { type: 'string', default: DATA },
    out: { type: 'string', default: DATA },
    force: { type: 'boolean', default: false },
    report: { type: 'boolean', default: false },
  },
})
const lastOf = readLast(options.last, { force: options.force })

/** Prints what is wrong. True when the build has to stop for it. */
function mustStop(problems) {
  if (!problems.length) return false
  console.error(`A source looks broken:\n${problems.map((problem) => `  ${problem}`).join('\n')}`)
  if (options.force) return false
  console.error('So nothing is written. --force builds with what can be read.')
  process.exitCode = 1
  return true
}

/** The new file of `pack`, or the error that it ended with. */
function tryPack(pack, print) {
  try {
    const packed = pack()
    print(packed)
    return packed.file
  } catch (error) {
    return error
  }
}

/** What `filesOf` makes of the tiers or the rolls. Says what is wrong with them, and then the build goes on. */
function extraFiles(kind, filesOf, built) {
  const last = Object.fromEntries(GAMES.map((game) => [game, lastOf[game][`${kind}s`]]))
  const { files, problems, taken } = filesOf(built, last, { force: options.force })
  for (const loss of taken) console.warn(`WARNING: ${kind} files, ${loss}`)
  if (problems.length) {
    console.error(`The ${kind} files look broken:\n${problems.map((problem) => `  ${problem}`).join('\n')}`)
    const kept = GAMES.filter((game) => last[game])
    console.error(kept.length ? `So the last ones of ${kept.join(' and ')} stay.` : `So no ${kind} files are written.`)
    process.exitCode = 3
  }
  return files
}

/** The files to write, by name, or null when a source is broken. */
async function build() {
  const files = new Map()
  const problems = []
  const fetched = new Map()
  for (const game of GAMES) {
    const last = lastOf[game]
    const sources = await fetchSources(game, {
      cacheDir: options.cache,
      lastSiteStats: last.siteStats,
      lastCategories: last.pools?.categories,
      force: options.force,
    })
    const sizes = sizesOf(sources)
    const found = checkSources(sources)
    problems.push(...found.problems, ...checkSizes(game, last.sizes, sizes))
    for (const warning of found.warnings) console.warn(`WARNING: ${warning}`)
    if (!last.sizes) console.warn(`WARNING: no last ${sizesFile(game)}, so nothing tells whether a source got smaller`)
    fetched.set(game, sources)
    files.set(sizesFile(game), `${JSON.stringify(sizes)}\n`)
  }
  // Before the lists are made: the rules may not get through a broken source
  if (mustStop(problems)) return null

  const perGameHash = {}
  const losses = []
  const tiers = {}
  const rolls = {}
  for (const game of GAMES) {
    const sources = joinSources(fetched.get(game), { force: options.force })
    // For all the lists. None changes it
    const index = createStatIndex(sources)
    const { file, report } = packPools(sources, index)
    const content = `${JSON.stringify(file)}\n`
    printSummary(game, content, file, report)
    if (options.report) printReport(report)
    const last = lastOf[game].pools
    if (last) {
      const found = findLosses(last, file)
      losses.push(...found.problems.map((loss) => `${game} ${loss}`))
      for (const loss of found.warnings) console.warn(`  WARNING: ${game} ${loss}`)
    } else console.warn(`  WARNING: no last ${poolsFile(game)}, so nothing tells whether the lists got shorter`)
    files.set(poolsFile(game), content)
    files.set(siteStatsFile(game), `${JSON.stringify(sources.siteStats)}\n`)
    perGameHash[game] = createHash('sha256').update(content).digest('hex')
    tiers[game] = tryPack(
      () => packTiers(sources, index),
      (packed) => printTierSummary(game, packed),
    )
    rolls[game] = tryPack(
      () => packRolls(sources, index),
      (packed) => printRollSummary(game, packed),
    )
  }
  files.set(MANIFEST, `${JSON.stringify({ schemaVersion: SCHEMA_VERSION, perGameHash }, null, 2)}\n`)
  if (mustStop(losses)) return null

  return new Map([...files, ...extraFiles('tier', tierFiles, tiers), ...extraFiles('roll', rollFiles, rolls)])
}

const files = await build()
if (files) {
  // Only now, so that a failure leaves both games as they were
  fs.mkdirSync(options.out, { recursive: true })
  for (const [name, content] of files) {
    fs.writeFileSync(path.join(options.out, name), content)
    console.log(`${name}: written`)
  }
}
