#!/usr/bin/env node
/**
 * Tells what is new: a mod or a stat that the snapshot doesn't have. The rules that say "no item has this" were made for
 * the game of that day, so they count only for what is in there.
 *
 * snapshot-poe1.json and snapshot-poe2.json have every mod family and stat id of that day. They are frozen: no job and no
 * build changes them. Written again, they would let the old rules hide all that came since.
 *
 * "New" goes by family, a mod id without its number. A new tier of a known family counts as known, and so does any other
 * new mod whose id differs in the number alone.
 *
 * Usage, for the filter's first release only and never for a later one, because the old rules would then hide newer mods:
 * node scripts/mod-pools/snapshot.mjs --overwrite [--cache <dir>]
 */

import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { leafCategory } from './categories.mjs'
import { GONE_DOMAINS, NOT_ITEMS } from './curated.mjs'
import { loadSources } from './sources.mjs'
import { createStatIndex } from './stats.mjs'
import { warmed } from './tags.mjs'

/** A mod id without the number of its tier. */
export const familyOf = (id) => id.replace(/\d*_*$/, '')

/** The domains of the items that have a category. */
const itemDomains = warmed(
  ({ game, baseItems }) =>
    new Set(
      Object.values(baseItems)
        .filter((base) => base.release_state !== 'unreleased' && leafCategory(game, base))
        .map(({ domain }) => domain),
    ),
)

/**
 * Whether no tier of the mod was there on the day of the snapshot. The lists of domains that are on no item are from that
 * day too, so they count only for a domain that no item has: a new mod of monsters is none for us.
 */
export function isNewMod(sources, modId) {
  const { game, mods, snapshot } = sources
  if (!snapshot || !mods[modId] || snapshot.families.has(familyOf(modId))) return false
  const { domain } = mods[modId]
  const isListed = NOT_ITEMS[game].includes(domain) || !!GONE_DOMAINS[game][domain]
  return !isListed || itemDomains(sources).has(domain)
}

/** Whether the site didn't have the stat on the day of the snapshot. */
export const isNewStat = ({ snapshot }, siteId) => !!snapshot && !snapshot.ids.has(siteId)

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
/** What the snapshot has of these sources. */
export function takeSnapshot({ mods }, index) {
  return { families: [...new Set(Object.keys(mods).map(familyOf))].sort(byText), ids: [...index.ids].sort(byText) }
}

/** Stops before a frozen file is lost. */
export function assertMayWrite(files, overwrite) {
  const there = files.find((file) => fs.existsSync(file))
  if (there && !overwrite) {
    throw new Error(
      `${there} is frozen. Written again, it lets the old rules hide what is new. --overwrite does it anyway`,
    )
  }
}

async function main() {
  const { values: options } = parseArgs({
    options: { cache: { type: 'string' }, overwrite: { type: 'boolean', default: false } },
  })
  const games = ['poe1', 'poe2']
  const fileOf = (game) => fileURLToPath(new URL(`./snapshot-${game}.json`, import.meta.url))
  assertMayWrite(games.map(fileOf), options.overwrite)
  for (const game of games) {
    const sources = await loadSources(game, { cacheDir: options.cache })
    const snapshot = takeSnapshot(sources, createStatIndex(sources))
    fs.writeFileSync(fileOf(game), `${JSON.stringify(snapshot)}\n`)
    console.log(`${game}: ${snapshot.families.length} mod families, ${snapshot.ids.length} stats`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
