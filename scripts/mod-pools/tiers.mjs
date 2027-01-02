// The tiers of each stat on each base, numbered as the trade site labels them.
// packages/trade-extension/src/mod-tiers/types.ts has the shape. A list with a number in doubt is left out.

import { categoryLeaves } from './categories.mjs'
import { AFFIX, ALSO_ROLLS, HAND_WRAPS, INFLUENCES, VEILED_TAG } from './curated.mjs'
import { basesByName } from './pack.mjs'
import { placedMods, rolls } from './placed.mjs'
import { rollsOf } from './rolls.mjs'
import { flipped, textKey } from './stats.mjs'
import { ALWAYS, canSpawn, itemTags, liveTags, plain, runeFamily } from './tags.mjs'

export const TIERS_SCHEMA = 1

/** The site lists the stats of prefixes and suffixes in these. */
const SECTIONS = ['explicit', 'fractured']
const INFLUENCE_NAMES = { eyrie: 'Redeemer', basilisk: 'Hunter', adjudicator: 'Warlord' }
const INFLUENCE_TAG = new RegExp(`_(${INFLUENCES.join('|')})$`)
/** Mods of a game mode that is gone, to which RePoE still gives a weight. */
const ROYALE = /Royale_*$/
const WORST = 10

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const sortedEntries = (map) => [...map].sort(([a], [b]) => byText(a, b))
const capital = (word) => word[0].toUpperCase() + word.slice(1)
const oneLine = (text) => text.replace(/\n/g, ' ')

/**
 * Whether the numbers of ordinary mods are wrong on the base: it turns mods into others, scales their rolls, or adds
 * the mods of another class to its own.
 */
function changesMods({ implicits = [] }, { mods }) {
  return implicits.some(
    (id) => HAND_WRAPS.implicit.test(id) || ALSO_ROLLS[id] || /Modifier magnitudes/i.test(plain(mods[id]?.text ?? '')),
  )
}

/** The named prefixes and suffixes that still roll, each once: `{mod, fits, stats, gives}`. */
function rollingAffixes(sources, index) {
  const byMod = new Map()
  for (const { kind, mod: id, ids, fits } of placedMods(sources, index)) {
    const mod = kind === 'affix' && sources.mods[id]
    if (!mod || !AFFIX.test(mod.generation_type) || !mod.name || !mod.groups?.length || !rolls(mod)) continue
    if (ROYALE.test(id)) continue
    if (liveTags(mod).every((tag) => VEILED_TAG.test(tag))) continue
    if (!byMod.has(id)) byMod.set(id, { mod, placings: [], siteIds: new Set() })
    byMod.get(id).placings.push(fits)
    for (const siteId of ids) byMod.get(id).siteIds.add(siteId)
  }
  return [...byMod].map(([id, { mod, placings, siteIds }]) => ({
    mod,
    fits: (base, tags) => placings.some((fits) => fits(base, tags)),
    ...readStats(id, siteIds, sources, index),
  }))
}

/** Whether a stat is only what the enemies of a mod line get. RePoE repeats it in a line that the item doesn't have. */
function isOfEnemies(siteText, lines) {
  const enemies = lines.filter((line) => /^(Nearby )?Enemies /.test(line))
  const key = textKey(siteText)
  return lines.some((line) => textKey(line) === key && enemies.some((whole) => whole.endsWith(` have ${line}`)))
}

/**
 * `stats`: what a mod gives each stat that has a number, as `{tail, others, roll}`. `others` are its other stats, and
 * `roll` is missing when it can't be read. `gives` is the same for all mods with the same stats.
 */
function readStats(id, siteIds, sources, index) {
  const lines = plain(sources.mods[id].text ?? '').split('\n')
  const texts = new Map()
  for (const siteId of siteIds) {
    const at = siteId.indexOf('.')
    const text = index.text(siteId)
    if (SECTIONS.includes(siteId.slice(0, at)) && !isOfEnemies(text, lines)) texts.set(siteId.slice(at + 1), text)
  }
  const read = rollsOf(id, sources, index)
  // The site can have several stats of one wording. Those are not a hybrid.
  const wording = (text) => [textKey(text), flipped(textKey(text))].sort(byText)[0]
  const stats = [...texts].flatMap(([tail, text]) => {
    if (!text.includes('#')) return []
    const others = new Map()
    for (const other of texts.values()) if (wording(other) !== wording(text)) others.set(wording(other), oneLine(other))
    return [{ tail, others: [...others.values()].sort(byText).join(', '), roll: read.get(tail) }]
  })
  return { stats, gives: [...new Set([...texts.values()].map(wording))].sort(byText).join('\n') }
}

/**
 * The sources a mod has on a base: '' is none. Empty when it doesn't count there. It may need a tag that something else
 * has to add, or only an essence can put it there.
 */
function sourcesOn(mod, tags, sources) {
  if (mod.domain === 'delve') return ['Delve']
  const always = new Map([...tags].filter(([, when]) => when === ALWAYS))
  if (canSpawn(mod, always)) return ['']
  // A tag that it always has decides, so those after it do nothing
  const end = mod.spawn_weights.findIndex(({ tag }) => always.has(tag))
  const added = liveTags({ spawn_weights: mod.spawn_weights.slice(0, end < 0 ? undefined : end) })
  const named = added
    .filter((tag) => tags.has(tag))
    .map((tag) => {
      const influence = INFLUENCE_TAG.exec(tag)?.[1]
      return influence ? (INFLUENCE_NAMES[influence] ?? capital(influence)) : runeFamily(tag, sources)
    })
  return [...new Set(named.filter(Boolean))]
}

/** The mods that count on a base, as `{affix, source}`. */
function modsOn(base, affixes, sources) {
  if (changesMods(base, sources)) return []
  const tags = itemTags(base, sources)
  return affixes.flatMap((affix) => {
    const { mod, fits } = affix
    if (mod.domain !== base.domain && mod.domain !== 'delve') return []
    if (!fits(base, tags)) return []
    return sourcesOn(mod, tags, sources).map((source) => ({ affix, source }))
  })
}

/** Why the ranges of a list are not certain, or nothing. */
function rangeDoubtOf(tiers, source) {
  if (tiers.some(({ roll }) => !roll)) return 'a roll that cannot be read'
  // All tiers of an influence or a rune mod share a name
  if (source) return
  const byName = new Map(tiers.map(({ mod, roll }) => [mod.name, roll]))
  const isOther = ({ mod, roll }) => byName.get(mod.name).min !== roll.min || byName.get(mod.name).max !== roll.max
  if (tiers.some(isOther)) return 'one name at two ranges'
}

/**
 * The lists of mods with the same affix type, group, source and stats: `{tail, ladder}`, or `{tail, reason}` for one
 * that is left out. The game and the site number the mods of a group apart by the stats they give: "+2 to Level of all
 * Physical Spell Skills" on a wand is P3, though 12 mods of its group have a higher level.
 *
 * Tiers are numbered by level. But the site numbers light radius and accuracy on a weapon by the size of the light radius,
 * the first stat of the mod, which goes down there while the level goes up. Where the two orders differ, there is no sure
 * number.
 */
function laddersOf(members) {
  const sorted = members.toSorted((a, b) => b.affix.mod.required_level - a.affix.mod.required_level)
  const [{ affix: first, source }] = sorted
  const isTied = sorted.some(({ affix }, i) => affix.mod.required_level === sorted[i + 1]?.affix.mod.required_level)
  // By level from the top, so the sizes must not go up. Negative numbers grow downwards
  const sizes = sorted.flatMap(({ affix: { mod } }) => {
    const max = mod.stats?.[0]?.max
    return max === undefined ? [] : [Math.abs(max)]
  })
  const isReordered = sizes.some((size, i) => size < sizes[i + 1])
  const doubt =
    (isTied && 'two mods at the same level') || (isReordered && 'its first number has another order than its level')
  const found = sorted.flatMap(({ affix: { mod, stats } }, i) => stats.map((stat) => ({ number: i + 1, mod, ...stat })))
  return [...Map.groupBy(found, ({ tail }) => tail)].map(([tail, tiers]) => {
    const reason = doubt || rangeDoubtOf(tiers, source)
    if (reason) return { tail, reason }
    const [{ others }] = tiers
    const ladder = {
      affix: first.mod.generation_type[0],
      ...(others && { with: others }),
      ...(source && { source }),
      tiers: tiers.map(({ number, mod, roll }) => {
        return [number, plain(mod.name), mod.required_level, roll.min, roll.max, roll.text]
      }),
    }
    return { tail, ladder }
  })
}

/** Plain, then hybrids, then those with a source. */
const inOrder = (a, b) =>
  byText(a.source ?? '', b.source ?? '') || byText(a.with ?? '', b.with ?? '') || byText(a.affix, b.affix)

/** Gives each different value a number, by its JSON. */
function interner() {
  const values = []
  const known = new Map()
  const intern = (value) => {
    const key = JSON.stringify(value)
    if (!known.has(key)) known.set(key, values.push(value) - 1)
    return known.get(key)
  }
  return { values, intern }
}

/**
 * What each stat has on the bases of one name, as laddersOf gives it, with the `group`. The search has only the name,
 * so the bases have to agree.
 */
function mergeTwins(all) {
  const [merged, ...rest] = all
  for (const [tail, lists] of rest.flatMap((stats) => [...stats])) {
    const known = merged.get(tail)
    if (!known) merged.set(tail, lists)
    else if (JSON.stringify(known) !== JSON.stringify(lists)) {
      merged.set(tail, [{ group: known[0].group, reason: 'two bases of one name' }])
    }
  }
  return merged
}

/**
 * Which stats the prefixes and the suffixes of each type of item give: `{stats, byLeaf}`, where `byLeaf` has places in
 * `stats`. Unlike the tiers, these also have the stats without a number, and those of essences and other mods that don't
 * roll. Bases of one type rarely differ in this.
 */
function packAffixes(sources, index, bases) {
  const affixes = placedMods(sources, index).flatMap(({ mod: id, ids, fits }) => {
    const type = sources.mods[id]?.generation_type
    const tails = ids.filter((siteId) => siteId.startsWith('explicit.')).map((siteId) => siteId.slice('explicit.'.length))
    return AFFIX.test(type) && tails.length ? [{ affix: type[0], tails, fits }] : []
  })
  const found = new Map()
  const addFrom = (isOdd) => {
    const before = new Map([...found].map(([leaf, { p, s }]) => [leaf, new Set([...p, ...s])]))
    for (const { category, twins } of bases.values()) {
      if (!category) continue
      if (!found.has(category)) found.set(category, { p: new Set(), s: new Set() })
      for (const base of twins.filter((twin) => changesMods(twin, sources) === isOdd)) {
        const tags = itemTags(base, sources)
        for (const { affix, tails, fits } of affixes) {
          const known = found.get(category)[affix]
          const fresh = tails.filter((tail) => !known.has(tail) && !before.get(category)?.has(tail))
          if (fresh.length && fits(base, tags)) for (const tail of fresh) known.add(tail)
        }
      }
    }
  }
  addFrom(false)
  // These only add stats that the other bases of their type don't have. Fists of Stone has a suffix with maximum Life,
  // and on all other gloves that is a prefix.
  addFrom(true)
  const stats = [...new Set([...found.values()].flatMap(({ p, s }) => [...p, ...s]))].sort(byText)
  const positions = new Map(stats.map((tail, i) => [tail, i]))
  const places = (tails) => [...tails].map((tail) => positions.get(tail)).sort((a, b) => a - b)
  const byLeaf = sortedEntries(found).map(([leaf, { p, s }]) => [leaf, { p: places(p), s: places(s) }])
  return { stats, byLeaf: Object.fromEntries(byLeaf) }
}

/**
 * @returns {{file: object, report: {unread: number, unsure: Record<string, number>, worst: string[]}}} the file to
 *   write, and what it lacks. `unread` counts the stats that a mod gives and that can't be read. `unsure` counts the
 *   lists that are left out, by reason: one list is a stat on a base. `worst` has the groups that lose the most.
 */
export function packTiers(sources, index) {
  const { game } = sources
  const affixes = rollingAffixes(sources, index)
  const numbers = new Map(affixes.map((affix, i) => [affix, i]))
  const used = new Set()
  const known = new Map() // mods with the same stats on a base -> their lists. Most bases share them
  const listsOf = (group, members) => {
    const key = members.map(({ affix, source }) => `${numbers.get(affix)}/${source}`).join()
    if (!known.has(key)) {
      for (const { affix } of members) used.add(affix)
      known.set(
        key,
        laddersOf(members).map((list) => ({ group, ...list })),
      )
    }
    return known.get(key)
  }
  const statsOn = (base) => {
    const groups = Map.groupBy(modsOn(base, affixes, sources), ({ affix: { mod }, source }) =>
      [mod.generation_type, mod.groups[0], source].filter(Boolean).join(' '),
    )
    return Map.groupBy(
      [...groups].flatMap(([group, members]) =>
        [...Map.groupBy(members, ({ affix }) => affix.gives).values()].flatMap((part) => listsOf(group, part)),
      ),
      ({ tail }) => tail,
    )
  }

  const unsure = {}
  const lost = new Map()
  const named = basesByName(sources)
  const byBase = sortedEntries(named).map(([name, { category, twins }]) => {
    const ladders = new Map()
    for (const [tail, lists] of mergeTwins(twins.map(statsOn))) {
      for (const { reason, group } of lists.filter((list) => list.reason)) {
        unsure[reason] = (unsure[reason] ?? 0) + 1
        lost.set(group, (lost.get(group) ?? 0) + 1)
      }
      const sure = lists.flatMap(({ ladder }) => ladder ?? [])
      if (sure.length) ladders.set(tail, sure.sort(inOrder))
    }
    return { name, category, ladders }
  })

  const stats = [...new Set(byBase.flatMap(({ ladders }) => [...ladders.keys()]))].sort(byText)
  const positions = new Map(stats.map((tail, i) => [tail, i]))
  const ladders = interner()
  const sets = interner()
  const bases = byBase.map((base) => {
    const set = sortedEntries(base.ladders).map(([tail, list]) => [positions.get(tail), list.map(ladders.intern)])
    return [base.name, [base.category, sets.intern(Object.fromEntries(set))]]
  })
  const categories = sources.categories.map(({ id, text }) => [
    id,
    { label: text.replace(/^Any /, ''), leaves: categoryLeaves(game, id) },
  ])

  const file = {
    schemaVersion: TIERS_SCHEMA,
    stats,
    ladders: ladders.values,
    sets: sets.values,
    bases: Object.fromEntries(bases),
    categories: Object.fromEntries(categories),
    affixes: packAffixes(sources, index, named),
  }
  const worst = sortedEntries(lost).sort(([, a], [, b]) => b - a)
  const report = {
    unread: [...used].flatMap(({ stats }) => stats).filter(({ roll }) => !roll).length,
    unsure,
    worst: worst.slice(0, WORST).map(([group, count]) => `${group}: ${count}`),
  }
  return { file, report }
}

/** How many of each a file has. `tiers` counts them on every base. Files from before 2027 have no `affixes`. */
function countsOf({ stats, ladders, sets, bases, affixes }) {
  const inSet = sets.map((set) =>
    Object.values(set)
      .flat()
      .reduce((sum, at) => sum + ladders[at].tiers.length, 0),
  )
  const withTiers = Object.values(bases).filter(([, set]) => inSet[set])
  return {
    bases: withTiers.length,
    stats: stats.length,
    tiers: withTiers.reduce((sum, [, set]) => sum + inSet[set], 0),
    affixes: affixes?.stats.length ?? 0,
  }
}

/**
 * Compares with the last file, and gives one line for each count that is much lower: over 10% fewer bases or stats with
 * tiers or stats of prefixes and suffixes, or over half of the tiers gone. Without a last file there is nothing to compare.
 */
export function findTierLosses(last, next) {
  if (!last) return []
  const before = countsOf(last)
  const after = countsOf(next)
  const lowest = { bases: 0.9, stats: 0.9, tiers: 0.5, affixes: 0.9 }
  return Object.keys(before)
    .filter((kind) => after[kind] < before[kind] * lowest[kind])
    .map((kind) => `${kind}: ${before[kind]} last time, ${after[kind]} now`)
}
