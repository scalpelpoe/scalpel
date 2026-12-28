// Lists the item mods that nothing places and nothing retires, so that a mod is never left out in silence.

import { createIsListed, leafCategory, sharedNames } from './categories.mjs'
import {
  CRAFTED,
  GONE_DOMAINS,
  GUEST_DOMAINS,
  LOOSE_BASES,
  NOT_ITEMS,
  NOT_JEWELS,
  OPEN_UNIQUES,
  RETIRED_FAMILIES,
  RETIRED_MODS,
  TYPE,
  UNIQUE_POOLS,
} from './curated.mjs'
import { modPlace, namedTags, placedMods, rolls, siteIds } from './placed.mjs'
import { placementsOn } from './placements.mjs'
import { modsOfUnique } from './rule.mjs'
import { gemNames, skillIds } from './skills.mjs'
import { familyOf, isNewMod } from './snapshot.mjs'
import { itemTags, warmed } from './tags.mjs'

/** Whether a mod is a corruption, going by its id: the data gives some the type of a unique's own mods. */
export const isCorruption = (id) => /Corrupt(ed|ion)\d*_*$/.test(id) && !/Unique/.test(id)

/** The one base that LOOSE_BASES puts the mod on. Such a mod says nothing of any other base. */
export const oneBaseOf = (game, id) => LOOSE_BASES[game].find(({ mods }) => mods.test(id))?.base

/** The sections that would list a mod of an item, or null when it isn't one a base gets. */
function sectionsOf(game, id, mod) {
  if (mod.domain === 'crafted') return CRAFTED
  const place = modPlace(game, id, mod)
  // PoE2 lists what essences and the like add as crafted
  if (place?.kind === 'affix' && game === 'poe2') return [...place.sections, 'crafted']
  if (place) return place.sections
  if (mod.generation_type === TYPE.logbook) return ['implicit']
  // The type "unique" has the mods of uniques, and all that the game adds in some way of its own
  if (mod.generation_type !== TYPE.unique || /Unique/.test(id)) return null
  if (/Implicit/.test(id)) return ['implicit']
  if (/Enchant/.test(id) || isCorruption(id)) return ['enchant', 'implicit']
  return null
}

/** What RETIRED_FAMILIES can check in the data, by name. */
const CHECKS = {
  /** Its weights are all 0, and the items they name have all of its stats. */
  sameThere: (mod, { id, hasStats }) => !rolls(mod) && hasStats(id, mod),
  /** A base could have it by its type, and none does. */
  unplaced: (mod, { id, game }) => modPlace(game, id, mod) !== null,
  essenceOnly: (mod) => !!mod.is_essence_only,
  /** It rolls, on tags that bases of a known domain have, but no base has the right mix of them. */
  noSuchBase: (mod, { placed }) =>
    rolls(mod) &&
    placed.domains.has(mod.domain) &&
    mod.spawn_weights.every(({ tag, weight }) => !weight || placed.tags.has(tag)),
}

/** The new mods that give a stat to a base or unique of the data file. */
function newModsWithStats(tagged, sources, index) {
  const { game, uniques, snapshot } = sources
  const giving = new Set()
  if (!snapshot) return giving
  const shared = sharedNames(sources).all
  const isListed = createIsListed(sources)
  const inFile = tagged.filter(([base]) => isListed(base) && !shared.has(base.name))
  const give = (id, ids) => ids.length && isNewMod(sources, id) && giving.add(id)
  for (const [{ implicits = [] }] of inFile)
    for (const id of implicits) give(id, siteIds(id, ['implicit'], sources, index))
  const names = new Set(inFile.map(([{ name }]) => name))
  for (const unique of uniques) {
    if (OPEN_UNIQUES[game].includes(unique.name) || !unique.bases.some((name) => names.has(name))) continue
    for (const [id, ids] of modsOfUnique(unique, sources, index)) give(id, ids)
  }
  for (const { mod, ids, fits } of placedMods(sources, index)) {
    if (!giving.has(mod) && isNewMod(sources, mod) && inFile.some(([base, tags]) => fits(base, tags))) give(mod, ids)
  }
  return giving
}

/**
 * Mod ids and site ids that some base or unique has, and the tags and mod domains of the bases. `sections` has the site
 * sections of each mod that a base has, and `left` the stats that a placed mod has and its bases don't get from it.
 *
 * A new mod is in here only when it gives a stat to an item of the data file: a unique can be here before its base, and
 * the site can list a mod where we don't look.
 */
export const placedOn = warmed((sources, index) => {
  const { game, baseItems, mods, uniques, cultivated } = sources
  const bases = Object.values(baseItems).filter(
    (base) => base.release_state !== 'unreleased' && leafCategory(game, base),
  )
  const tagged = bases.map((base) => [base, itemTags(base, sources)])
  const onUniques = Object.values(UNIQUE_POOLS[game]).flatMap((pool) =>
    Object.keys(mods).filter((id) => pool.mods.test(id)),
  )
  const modIds = new Set([...bases.flatMap(({ implicits = [] }) => implicits), ...onUniques])
  for (const { name, lines } of uniques) for (const id of [...lines, ...(cultivated[name] ?? [])]) modIds.add(id)
  const ids = new Set([...modIds].flatMap((id) => siteIds(id, ['explicit', 'implicit', 'enchant'], sources, index)))
  const sections = new Map()
  const left = new Map()
  for (const { mod, sections: listed = [], ids: own, left: others = [], fits } of placedMods(sources, index)) {
    if (!tagged.some(([base, tags]) => fits(base, tags))) continue
    modIds.add(mod)
    if (others.length) left.set(mod, others)
    sections.set(mod, new Set([...(sections.get(mod) ?? []), ...listed]))
    for (const id of own) ids.add(id)
  }
  const giving = newModsWithStats(tagged, sources, index)
  for (const id of [...modIds]) {
    if (isNewMod(sources, id) && !giving.has(id)) for (const found of [modIds, sections, left]) found.delete(id)
  }
  const domains = new Set(bases.flatMap(({ domain }) => [domain, ...(GUEST_DOMAINS[game][domain] ?? [])]))
  return { modIds, ids, sections, left, domains, tagged, tags: new Set(tagged.flatMap(([, tags]) => [...tags.keys()])) }
})

/** Tells whether every item that the weights of a mod name can have all of its stats. False when they name none. */
function createHasStats(sources, index) {
  const { game } = sources
  const { tagged } = placedOn(sources, index)
  const idsOn = new Map()
  const allOn = (base) => {
    if (!idsOn.has(base)) idsOn.set(base, new Set(placementsOn(base, sources, index).map(([, id]) => id)))
    return idsOn.get(base)
  }
  return (id, mod) => {
    const isGear = !NOT_JEWELS.domains.includes(mod.domain)
    const named = namedTags(mod).filter((tag) => isGear || !NOT_JEWELS.tags.test(tag))
    const items = tagged.filter(
      ([base, tags]) =>
        (base.domain === mod.domain || GUEST_DOMAINS[game][base.domain]?.includes(mod.domain)) &&
        named.some((tag) => tags.has(tag)),
    )
    const ids = items.length ? siteIds(id, sectionsOf(game, id, mod) ?? [], sources, index) : []
    return ids.length > 0 && items.every(([base]) => ids.every((siteId) => allOn(base).has(siteId)))
  }
}

/** Tells whether curated.mjs names a mod as one that no current item can get. It knows nothing of a new one. */
export const createIsRetired = warmed((sources, index) => {
  const { game, mods } = sources
  const placed = placedOn(sources, index)
  const hasStats = createHasStats(sources, index)
  return (id) => {
    if (placed.modIds.has(id) || isNewMod(sources, id)) return false
    const mod = mods[id]
    if (RETIRED_MODS[game](mod)) return true
    return RETIRED_FAMILIES[game].some(
      ({ mods: pattern, domain, type, check }) =>
        (!pattern || pattern.test(id)) &&
        (!domain || domain === mod.domain) &&
        (!type || type.test(mod.generation_type)) &&
        (!check || CHECKS[check](mod, { id, game, placed, hasStats })),
    )
  }
})

/** Finds the site stat ids that a mod has in the sections that would list it. */
export const createStatsOf = warmed((sources, index) => {
  const { game, mods } = sources
  const allSections = [...new Set(index.ids.map((id) => id.slice(0, id.indexOf('.'))))].filter((s) => s !== 'pseudo')
  return (id) => {
    const mod = mods[id]
    const sections = sectionsOf(game, id, mod)
    const ids = sections ? siteIds(id, sections, sources, index) : []
    if (!isNewMod(sources, id)) return ids
    // Nothing says where the site lists a new mod of a type that we skip, or one that it doesn't have where we look
    const found = ids.length ? ids : siteIds(id, allSections, sources, index)
    return [...found, ...skillIds(gemNames(mod.grants_skill_gems, sources), index)]
  }
})

/**
 * The mods of items that aren't on a base or unique and aren't retired: `{id, ids}`, with their site stat ids. Of a mod that
 * some base has, those are the stats that its other bases don't get from it. Those of oneBaseOf have their place.
 */
export const unplacedMods = warmed((sources, index) => {
  const { game, mods } = sources
  const placed = placedOn(sources, index)
  const isRetired = createIsRetired(sources, index)
  const statsOf = createStatsOf(sources, index)
  return Object.entries(mods).flatMap(([id, { domain }]) => {
    if ((NOT_ITEMS[game].includes(domain) || GONE_DOMAINS[game][domain]) && !isNewMod(sources, id)) return []
    if (oneBaseOf(game, id) || (placed.modIds.has(id) && !placed.left.has(id))) return []
    const ids = placed.left.get(id) ?? statsOf(id)
    return ids.length && !isRetired(id) ? [{ id, ids }] : []
  })
})

/**
 * The families of unplacedMods: `{family, domain, type, mods, ids, shared}`.
 * `mods` counts them, `ids` are their site stat ids, and `shared` says whether another item has all of those.
 */
export function skippedFamilies(sources, index) {
  const placed = placedOn(sources, index)
  const families = new Map()
  for (const { id, ids } of unplacedMods(sources, index)) {
    const { domain, generation_type: type } = sources.mods[id]
    const family = familyOf(id)
    const key = [family, domain, type].join()
    if (!families.has(key)) families.set(key, { family, domain, type, mods: 0, ids: new Set() })
    const entry = families.get(key)
    entry.mods++
    for (const siteId of ids) entry.ids.add(siteId)
  }
  return [...families.values()]
    .map((entry) => ({
      ...entry,
      ids: [...entry.ids].sort(),
      shared: [...entry.ids].every((id) => placed.ids.has(id)),
    }))
    .sort((a, b) => (a.family < b.family ? -1 : a.family > b.family ? 1 : 0))
}
