// Puts what has no place on every base of its kind: the new mods, and the stats that nothing explains.

import { carriersOf } from './accounting.mjs'
import { AFFIX, DEFAULT_TAG, TYPE } from './curated.mjs'
import { domainOf } from './loose-uniques.mjs'
import { modsOfUnique } from './rule.mjs'
import { createStatsOf, placedOn, unplacedMods } from './skipped.mjs'
import { isNewMod, isNewStat } from './snapshot.mjs'
import { fitsDomain, itemTags, liveTags } from './tags.mjs'

/**
 * Finds the bases, of these, that are of the kind of a mod. None when nothing says what the mod is for.
 *
 * A new league often keeps its mods in a domain of its own, though they go on ordinary items. No base has that domain, so
 * there the tags that the mod can roll on say which items. They do so too when they name none of the items of the mod's own
 * domain: the game keeps the enchantments of flasks among the mods of gear. Bench mods have a domain that no base has, and
 * are for gear.
 */
function createBasesOfKind(bases, sources) {
  const { game, mods } = sources
  const cached = new Map()
  const once = (key, find) => {
    if (!cached.has(key)) cached.set(key, find())
    return cached.get(key)
  }
  const inDomains = (domains) => bases.filter((base) => domains.some((domain) => fitsDomain(game, { domain }, base)))
  const tagged = () => once('tags', () => bases.map((base) => [base, itemTags(base, sources)]))
  const withTags = (wanted) => tagged().flatMap(([base, tags]) => (wanted.some((tag) => tags.has(tag)) ? [base] : []))
  return (modId) => {
    const mod = mods[modId]
    const domains = [mod.domain, domainOf(game, modId, mod)]
    const live = liveTags(mod)
    return once(`${domains}/${live}`, () => {
      // Every item has the tag "default": it names none, and lets the mod roll on all of its own domain
      const [ofDomain, ofTags] = [inDomains(domains), withTags(live.filter((tag) => tag !== DEFAULT_TAG))]
      if (!ofDomain.length) return ofTags.length || mod.domain !== 'crafted' ? ofTags : inDomains(['item'])
      if (live.includes(DEFAULT_TAG)) return ofDomain
      const inBoth = new Set(ofDomain).intersection(new Set(ofTags))
      return inBoth.size ? ofDomain : [...ofDomain, ...ofTags]
    })
  }
}

/** Finds the sets of the bases that are of the kind of a mod, and those of the named uniques on them. */
function createPlaces(baseSets, known, sources) {
  const uniqueSets = [...known.values()].flatMap((byBase) => [...byBase])
  const basesOfKind = createBasesOfKind(
    baseSets.flatMap(({ category, twins }) => (category ? twins : [])),
    sources,
  )
  const cached = new Map() // the bases of a kind -> their sets
  return (modId) => {
    const kind = basesOfKind(modId)
    if (!cached.has(kind)) {
      const names = new Set(kind.map(({ name }) => name))
      cached.set(kind, {
        bases: baseSets.filter(({ name }) => names.has(name)),
        uniques: uniqueSets.flatMap(([name, set]) => (names.has(name) ? [set] : [])),
      })
    }
    return cached.get(kind)
  }
}

/**
 * Adds to the sets, in place, what the rules leave without a place:
 * - A stat that is still unexplained goes on the kinds of item that its mods are for. It stays unexplained, and so on every
 *   item, when no mod has it or nothing says what one of them is for. For a new stat only the new mods without a place count:
 *   an old one says nothing of the items that got the stat now.
 * - The stats of a new mod without a place go on every base of its kind.
 * - A base or unique that has a new mod by name shows it, also where the rules look for its stats elsewhere.
 *
 * Without a snapshot nothing can be told to be new, and all stays as it is.
 *
 * @returns {{unexplained: Map<string, string[]>, unmatched: number}} the stats that are left, and how many of them are new.
 *   The browser turns the filter off when those are too many.
 */
export function placeFresh(baseSets, known, { unexplained, sources, index }) {
  const { mods, snapshot } = sources
  if (!snapshot) return { unexplained, unmatched: 0 }
  const carriers = carriersOf(sources, index)
  const placesOf = createPlaces(baseSets, known, sources)

  const place = (id, modId) => {
    const { bases, uniques } = placesOf(modId)
    const { generation_type: type } = mods[modId]
    // The mods of the uniques that we know are known, so it is on another one
    const isOfUnique = type === TYPE.unique && /Unique/.test(modId)
    for (const { rollable, ofUniques } of bases) {
      if (!isOfUnique) rollable.add(id)
      ofUniques.add(id)
    }
    if (!isOfUnique && !AFFIX.test(type)) for (const set of uniques) set.add(id)
  }

  const { modIds: placed } = placedOn(sources, index)
  const isWithoutPlace = (modId) => isNewMod(sources, modId) && !placed.has(modId)
  const left = new Map(unexplained)
  for (const id of unexplained.keys()) {
    const own = (carriers.get(id) ?? []).filter((modId) => !isNewStat(sources, id) || isWithoutPlace(modId))
    if (!own.length || own.some((modId) => !placesOf(modId).bases.length)) continue
    for (const modId of own) place(id, modId)
    left.delete(id)
  }
  for (const { id: modId, ids } of unplacedMods(sources, index)) {
    if (!isNewMod(sources, modId)) continue
    // What is left shows on every item already
    for (const id of ids) if (!left.has(id)) place(id, modId)
  }

  const statsOf = createStatsOf(sources, index)
  /** Shows the mod in these sets, unless the first of them has a stat of it. */
  const show = (modId, sets) => {
    const ids = isNewMod(sources, modId) ? statsOf(modId) : []
    if (ids.some((id) => left.has(id) || sets[0].has(id))) return
    for (const set of sets) for (const id of ids) set.add(id)
  }
  const baseSetOf = new Map(baseSets.map((baseSet) => [baseSet.name, baseSet]))
  for (const { name, category, twins, rollable, ofUniques } of baseSets) {
    if (!category) continue
    const onUniques = [...known.values()].flatMap((byBase) => byBase.get(name) ?? [])
    for (const id of twins.flatMap(({ implicits = [] }) => implicits)) show(id, [rollable, ofUniques, ...onUniques])
  }
  for (const unique of sources.uniques) {
    for (const [name, set] of known.get(unique.name) ?? []) {
      // Another form of it can have other mods, on another base
      if (!unique.bases.includes(name)) continue
      for (const [id] of modsOfUnique(unique, sources, index)) show(id, [set, baseSetOf.get(name).ofUniques])
    }
  }

  const isUnmatched = (id) => isNewStat(sources, id) && !id.startsWith('pseudo.')
  return { unexplained: left, unmatched: [...left.keys()].filter(isUnmatched).length }
}
