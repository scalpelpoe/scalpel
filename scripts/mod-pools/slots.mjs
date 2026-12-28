// Reads the lists that are JSON files: slots.json and cultivated.json from pages of poedb.tw and poe2db.tw, site-checked.json
// from searches on the trade site, and the snapshots of the game itself. All are frozen, and nobody has to touch them. The
// `note` at the top of a file says how to correct it. The snapshots have none, as they must stay as they are.

import fs from 'node:fs'
import { localFits } from './locals.mjs'

const readJson = (name) => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'))
const snapshot = readJson('./slots.json')
/**
 * {family: {mod id: slots}} for a game. A slot is "Ring", "Boots/int_armour" or "Jewel/Ruby": an item class, and an attribute
 * tag or base name where the class pages differ. The families have the names of those pages: `incursion` is the temple,
 * `sentinel` the recombinator, `bestiary` has the Aspects, and `breach_caster` and `breach_minion` are what the Genesis Tree
 * makes.
 */
export const loadSlots = (game) => snapshot[game]
/**
 * What searches on the trade site found: `{league, date, none, on, settled}`. An id that the data decides without it does no
 * harm.
 * - `none`: the stats that no listing had
 * - `on`: {id: the categories, bases or uniques that had it}, for stats that the data doesn't put there
 * - `settled`: stats of a mod without a place that no item has beyond those the data gives it, so they are not in doubt
 */
export const loadChecked = (game) => readJson('./site-checked.json')[game]
/**
 * The mod families and stat ids of the day of the snapshot. The file is frozen: see snapshot.mjs, and never write it again
 * for a new patch or league.
 */
export function loadSnapshot(game) {
  const { families, ids } = readJson(`./snapshot-${game}.json`)
  return { families: new Set(families), ids: new Set(ids) }
}
/** Unique name -> the mods that a Vaal Cultivation Orb can put on it. Only PoE2 has the orb. */
export const loadCultivated = (game) => (game === 'poe2' ? readJson('./cultivated.json').uniques : {})

/** The slots the pages list for a mod, in any family. Undefined when they don't have it. */
export function slotsOf(id, families) {
  const found = Object.values(families).flatMap((byId) => byId[id] ?? [])
  return found.length ? found : undefined
}

const ATTRIBUTE = /_armour$/
/** Whether a mod with these slots can be on the base. */
export function slotFits(slots, mod, base) {
  const parts = slots.filter((slot) => slot.split('/')[0] === base.item_class).map((slot) => slot.split('/')[1])
  if (parts.some((part) => !part || part === base.name || base.tags.includes(part))) return true
  // The few bases of no attribute, or of all three, have no page. They get what others of their class do.
  const plain = !base.tags.some((tag) => /^(str|dex|int)(_(dex|int))?_armour$/.test(tag))
  return plain && parts.some((part) => ATTRIBUTE.test(part)) && localFits(mod, base)
}
