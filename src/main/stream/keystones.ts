import table from '@shared/data/stream/keystones-poe2.json'
import type { NinjaCharacter } from './sources/ninja-types'

interface KeystoneEntry {
  name: string
  /** Tree art path relative to poe.ninja's tree assets, e.g. "passives/vaalpact.webp". */
  icon: string | null
  stats: string[]
}

/** Keystone node id -> what the viewer shows. Refreshed by scripts/sync-stream-keystones.js. */
const KEYSTONES = table.keystones as Record<string, KeystoneEntry>

/** The keystones among a character's allocated passive node ids, by name. Ids the bundled
 *  tree doesn't know (a keystone added since the last sync) are left out. */
export function keystonesFor(hashes: Iterable<number>): NinjaCharacter['keystones'] {
  const found = new Map<string, KeystoneEntry>()
  for (const id of hashes) {
    const hit = KEYSTONES[String(id)]
    if (hit) found.set(hit.name, hit)
  }
  return [...found.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((k) => ({ name: k.name, icon: k.icon, stats: [...k.stats] }))
}
