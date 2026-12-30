// Packs what each base and unique can have into one file per game. packages/trade-extension/src/mod-pools/types.ts has
// its shape.

import { carriersOf, explainMissing } from './accounting.mjs'
import { createIsListed, sharedNames } from './categories.mjs'
import { MAP_DOMAINS } from './curated.mjs'
import { placeFresh } from './fresh.mjs'
import { looseUniqueIds } from './loose-uniques.mjs'
import { disprovedIds, guessedIds } from './placed.mjs'
import { categoryLeaves, leafCategory, onlyUniqueIds, rollableIds, uniqueIds } from './rule.mjs'
import { readChecked } from './site-checked.mjs'
import { skippedFamilies } from './skipped.mjs'
import { familyOf, isNewMod, isNewStat } from './snapshot.mjs'

export const SCHEMA_VERSION = 1

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const sortedEntries = (map) => [...map].sort(([a], [b]) => byText(a, b))
const union = (sets) => new Set(sets.flatMap((set) => [...set]))

/** The bases an item can have, by name: `{category, twins}`. Two bases of one name and category are one entry. */
export function basesByName(sources) {
  const { game, baseItems } = sources
  const isListed = createIsListed(sources)
  const shared = sharedNames(sources).all
  const byName = new Map()
  for (const base of Object.values(baseItems).filter(isListed)) {
    byName.set(base.name, [...(byName.get(base.name) ?? []), base])
  }
  const named = new Map()
  for (const [name, all] of byName) {
    // The search can't mean the quest item when another item has the same name
    const listed = all.filter((base) => leafCategory(game, base))
    const twins = listed.length ? listed : all
    named.set(name, { category: shared.has(name) ? null : leafCategory(game, twins[0]), twins })
  }
  return named
}

/** Unique name -> base name -> site ids. A unique whose mods we don't know isn't in it. `open` are the bases of those. */
function uniqueSets(sources, index, bases) {
  const known = new Map()
  const open = new Set()
  for (const unique of sources.uniques) {
    for (const name of unique.bases) {
      const ids = union((bases.get(name)?.twins ?? []).map((base) => uniqueIds(unique, base, sources, index)))
      if (!ids.size) {
        if (bases.has(name)) open.add(name)
        continue
      }
      if (!known.has(unique.name)) known.set(unique.name, new Map())
      const byBase = known.get(unique.name)
      byBase.set(name, union([byBase.get(name) ?? [], ids]))
    }
  }
  return { known, open }
}

const addTo = (set, ids) => {
  for (const id of ids) set.add(id)
}

/**
 * Adds the stats that nothing else has, or only by a guess, to the bases that may have them. Returns the ones that are on
 * all maps.
 */
function addSpares(baseSets, guessed) {
  const onSome = union(baseSets.flatMap(({ rollable, ofUniques }) => [rollable, ofUniques]))
  const isSpare = (id) => !onSome.has(id) || guessed.has(id)
  const strays = new Set()
  for (const { isMap, rollable, ofUniques, spare } of baseSets) {
    const [toRollable, toUniques] = ['rollable', 'ofUniques'].map((kind) =>
      [...union(spare.map((ids) => ids[kind]))].filter(isSpare),
    )
    addTo(rollable, toRollable)
    addTo(ofUniques, toUniques)
    if (isMap) addTo(strays, [...toRollable, ...toUniques])
  }
  return strays
}

/** Finds out why the other stats are on no item. Puts the ones that the trade site has shown on their items. */
function account(baseSets, known, sources, index) {
  const onSome = union([
    ...baseSets.flatMap(({ rollable, ofUniques }) => [rollable, ofUniques]),
    ...[...known.values()].flatMap((byBase) => [...byBase.values()]),
  ])
  const reasons = explainMissing(
    index.ids.filter((id) => !onSome.has(id)),
    sources,
    index,
  )
  // A mod with no place hides nothing. Its stats that no item has stay visible. One that an item has shows only there, but
  // is in doubt: a search has to tell whether other items have it too.
  const skipped = new Map()
  for (const { family, ids } of skippedFamilies(sources, index)) {
    for (const id of ids) skipped.set(id, new Set([...(skipped.get(id) ?? []), family]))
  }
  for (const id of skipped.keys()) reasons.delete(id)
  const open = index.ids.filter((id) => skipped.has(id) || (!onSome.has(id) && !reasons.has(id)))

  const disproved = disprovedIds(sources, index)
  const carriers = carriersOf(sources, index)
  const checks = {
    isOnSome: (id) => onSome.has(id),
    isDisproved: (id) => disproved.has(id),
    isNew: (id) => isNewStat(sources, id) || !!carriers.get(id)?.some((modId) => isNewMod(sources, modId)),
  }
  const { none, on, settled, conflicts, outdated, unknown } = readChecked(open, checks, sources)
  for (const [id, reason] of none) reasons.set(id, reason)
  for (const [id, { leaves, bases: named, uniques }] of on) {
    for (const { name, category, rollable } of baseSets) {
      if (leaves.includes(category) || named.includes(name)) rollable.add(id)
    }
    for (const { name, bases } of sources.uniques.filter((unique) => uniques.includes(unique.name))) {
      for (const set of known.get(name)?.values() ?? []) set.add(id)
      for (const base of baseSets) if (bases.includes(base.name)) base.ofUniques.add(id)
    }
  }
  const familiesOf = (id) => [...(skipped.get(id) ?? new Set((carriers.get(id) ?? []).map(familyOf)))].sort(byText)
  const searched = new Set([...none.keys(), ...on.keys(), ...settled, ...conflicts])
  const left = open.filter((id) => !searched.has(id))
  const withFamilies = (ids) => new Map(ids.map((id) => [id, familiesOf(id)]))
  return {
    ...{ reasons, conflicts, outdated, unknown },
    unexplained: withFamilies(left.filter((id) => !onSome.has(id))),
    inDoubt: withFamilies(left.filter((id) => onSome.has(id))),
  }
}

/** [category, its bases without a stat], for the categories where other bases have some. */
function unevenCategories(baseSets) {
  const uneven = []
  for (const [category, bases] of Map.groupBy(baseSets, (base) => base.category)) {
    const empty = bases.filter(({ rollable }) => !rollable.size)
    if (category && empty.length && empty.length < bases.length) uneven.push([category, empty.map(({ name }) => name)])
  }
  return uneven.sort(([a], [b]) => byText(a, b))
}

/**
 * @returns {{file: object, report: object}} the file to write, and what the build prints. `report.inDoubt` has the stats
 *   that a check on the site, per category, should test: `[id, text, the mods without a place that have it]`
 */
export function packPools(sources, index) {
  const { game } = sources
  const bases = basesByName(sources)
  const { known, open } = uniqueSets(sources, index, bases)

  const baseSets = sortedEntries(bases).map(([name, { category, twins }]) => {
    const loose = category ? twins.map((base) => looseUniqueIds(base, sources, index)) : []
    const own = twins.map((base) => rollableIds(base, sources, index))
    const ofUniques = [
      ...[...known.values()].flatMap((byBase) => byBase.get(name) ?? []),
      ...twins.map((base) => onlyUniqueIds(base, sources, index)),
    ]
    return {
      name,
      category,
      twins,
      isMap: twins.some(({ domain }) => MAP_DOMAINS.includes(domain)),
      rollable: union([...own, ...loose.map((ids) => ids.rollable)]),
      ofUniques: union([...ofUniques, ...loose.map((ids) => ids.ofUniques)]),
      spare: loose.map((ids) => ids.spare),
      ofBase: union(loose.map((ids) => ids.ofBase)),
    }
  })
  const strays = addSpares(baseSets, guessedIds(sources, index))
  // Only now: what one base alone has says nothing of what is spare for the others. What only its mods carry counts as
  // on an item from here on.
  const carriers = carriersOf(sources, index)
  for (const { rollable, ofBase } of baseSets)
    addTo(
      rollable,
      [...ofBase].filter((id) => !carriers.has(id)),
    )
  const accounts = account(baseSets, known, sources, index)
  const { reasons, inDoubt, conflicts, outdated, unknown } = accounts
  const { unexplained, unmatched } = placeFresh(baseSets, known, { unexplained: accounts.unexplained, sources, index })
  // What other mods carry too comes last, so that the other bases have it as they would without the mods of this one
  for (const { rollable, ofBase } of baseSets) addTo(rollable, ofBase)

  const ids = [...index.ids].sort(byText)
  const positions = new Map(ids.map((id, i) => [id, i]))
  const toNumbers = (set) => [...set].map((id) => positions.get(id)).sort((a, b) => a - b)
  const sets = []
  const interned = new Map()
  const intern = (set) => {
    const steps = toNumbers(set).map((at, i, all) => at - (all[i - 1] ?? 0))
    const key = steps.join()
    if (!interned.has(key)) interned.set(key, sets.push(steps) - 1)
    return interned.get(key)
  }
  const packedBases = baseSets.map(({ name, category, rollable, ofUniques }) => [
    name,
    [category, intern(rollable), intern(ofUniques)],
  ])
  const packedUniques = sortedEntries(known).map(([name, byBase]) => [
    name,
    Object.fromEntries(sortedEntries(byBase).map(([base, set]) => [base, intern(set)])),
  ])

  const categories = sources.categories.map(({ id, text }) => [
    id,
    { label: text.replace(/^Any /, ''), leaves: categoryLeaves(game, id) },
  ])

  const counts = {}
  for (const [, { reason }] of sortedEntries(reasons)) counts[reason] = (counts[reason] ?? 0) + 1
  const withTexts = (list) => [...list].sort(byText).map((id) => [id, index.text(id)])
  const withCarriers = (map) => sortedEntries(map).map(([id, families]) => [id, index.text(id), families])

  const file = {
    schemaVersion: SCHEMA_VERSION,
    ids,
    unexplained: toNumbers(unexplained.keys()),
    sets,
    bases: Object.fromEntries(packedBases),
    uniques: Object.fromEntries(packedUniques),
    categories: Object.fromEntries(categories),
    unmatched,
  }
  const warnings = [
    ...sharedNames(sources).unknown.map(
      ([name, all]) => `${name} is a base in two categories, so it is never filtered: ${all.join(', ')}`,
    ),
  ]
  const report = {
    unknownChecks: unknown,
    warnings,
    reasons: counts,
    explained: reasons,
    unexplained: withCarriers(unexplained),
    inDoubt: withCarriers(inDoubt),
    conflicts: withTexts(conflicts),
    openBases: [...open].sort(byText),
    strays: withTexts(strays),
    outdatedChecks: outdated,
    unevenCategories: unevenCategories(baseSets),
    unknownCultivated: Object.keys(sources.cultivated).filter((name) => !known.has(name)),
  }
  return { file, report }
}
