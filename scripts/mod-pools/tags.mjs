// The tags a base can count as. A mod's spawn weights are matched against them.

import {
  ADDED_TAGS,
  AFFIX,
  AUGMENT_CLASSES,
  CATARINA,
  DEFAULT_TAG,
  GUEST_DOMAINS,
  INFLUENCES,
  INFLUENCE_TAGS,
  VEILED_TAG,
} from './curated.mjs'

/** In itemTags: the item has the tag whatever happens to it. */
export const ALWAYS = 'always'
const MAYBE = 'maybe'

export const plain = (text) => text.replace(/\[(?:[^\]|]*\|)?([^\]|]*)\]/g, '$1')
/** Builds once per sources object and index. */
export const warmed = (build) => {
  const cache = new WeakMap()
  return (sources, index = sources) => {
    if (!cache.has(sources)) cache.set(sources, new WeakMap())
    const built = cache.get(sources)
    if (!built.has(index)) built.set(index, build(sources, index))
    return built.get(index)
  }
}

/** The tags that let a mod roll. */
export const liveTags = (mod) => (mod.spawn_weights ?? []).filter(({ weight }) => weight > 0).map(({ tag }) => tag)
/** Whether mods of its domain go on the base. */
export const fitsDomain = (game, mod, base) =>
  mod.domain === base.domain || !!GUEST_DOMAINS[game][base.domain]?.includes(mod.domain)

const DAMAGE_TYPES = ['physical', 'fire', 'cold', 'lightning', 'chaos']
/** In itemTags: the item rolls no mod that RePoE gives this tag in `implicit_tags`. */
const barred = (tag) => `barred ${tag}`
/** The tags of the mods that an implicit rules out: "Cannot roll Caster Modifiers". */
function barredTags({ text } = {}) {
  const [, family] = /^Cannot roll (\w+) Modifiers$/im.exec(plain(text ?? '')) ?? []
  if (family) return [family.toLowerCase()]
  const [, type] = /^Cannot roll Modifiers of Non-(\w+) Damage Types$/im.exec(plain(text ?? '')) ?? []
  return type ? DAMAGE_TYPES.filter((tag) => tag !== type.toLowerCase()) : []
}
const isBarred = ({ domain, generation_type: type, implicit_tags: families = [] }, tags) =>
  domain === 'item' && AFFIX.test(type) && families.some((family) => tags.has(barred(family)))

/**
 * The first weight whose tag the item has decides. `tags` is from itemTags: a tag the item only may have can allow a mod
 * but not rule it out.
 *
 * An implicit that rules mods out stops only what the item rolls by itself. Listings of 2026-12-30 have such mods from
 * influence, unveiling, essences, the bench and corruption. None showed whether fossils and synthesis keep to it, so
 * those mods stay too.
 */
export function canSpawn(mod, tags) {
  const decides = ({ tag, weight }) => tags.has(tag) && (weight > 0 || tags.get(tag) === ALWAYS)
  const { tag, weight = 0 } = mod.spawn_weights?.find(decides) ?? {}
  return weight > 0 && !(tags.get(tag) === ALWAYS && isBarred(mod, tags))
}

/**
 * Whether its weights keep a mod that rolls off the item: 0 on a tag the item always has. "default" says nothing here,
 * and a mod that doesn't roll has 0 on the tags it is for.
 */
export function isDenied({ spawn_weights: weights = [] }, tags) {
  const rolls = weights.some(({ weight }) => weight > 0)
  return rolls && weights.find(({ tag }) => tag !== DEFAULT_TAG && tags.get(tag) === ALWAYS)?.weight === 0
}

const tagFacts = warmed(({ mods, augments }) => {
  const veiled = new Set()
  for (const { spawn_weights: weights = [] } of Object.values(mods)) {
    for (const { tag } of weights) if (VEILED_TAG.test(tag)) veiled.add(tag)
  }
  // Some PoE2 runes let an item roll another family of mods: "Can roll Marksman modifiers"
  const runeTags = []
  for (const { categories } of Object.values(augments)) {
    for (const [target, { stat_text: lines = [] }] of Object.entries(categories)) {
      for (const line of lines) {
        const family = /^Can roll (\w+) modifiers$/i.exec(plain(line))
        if (family) runeTags.push({ tag: family[1].toLowerCase(), name: family[1], classes: augmentClasses(target) })
      }
    }
  }
  // Most tags that affixes add, has_attack_mod for one, only rule others out. These are the affixes with one that lets
  // another roll.
  const affixes = Object.values(mods).filter(({ generation_type: type }) => AFFIX.test(type))
  const opening = new Set(affixes.flatMap(liveTags))
  const openers = affixes.flatMap((mod) => {
    const added = (mod.adds_tags ?? []).filter((tag) => opening.has(tag))
    return added.length ? [{ mod, added }] : []
  })
  return { veiled, runeTags, openers }
})

const TABLET_TYPE = /^tower_augment_(.+)$/
/** The tag of each type of tablet -> how a mod id writes it: "MapBoss" for tower_augment_map_boss. */
const tabletTypes = warmed(({ baseItems }) => {
  const types = Object.values(baseItems).flatMap(({ domain, tags }) =>
    domain === 'tablet' ? tags.filter((tag) => TABLET_TYPE.test(tag)) : [],
  )
  const inId = (tag) => TABLET_TYPE.exec(tag)[1].replace(/(?:^|_)(.)/g, (_, letter) => letter.toUpperCase())
  return new Map(types.map((tag) => [tag, inId(tag)]))
})

/**
 * Whether the type of a tablet allows a mod that no weight places: false when its weights or its id name other types
 * only. One that names no type can be on all of them. True for everything that isn't a tablet.
 */
export function fitsTabletType(modId, base, sources) {
  if (base.domain !== 'tablet') return true
  const weighted = new Set((sources.mods[modId].spawn_weights ?? []).map(({ tag }) => tag))
  const named = [...tabletTypes(sources)].flatMap(([tag, word]) =>
    weighted.has(tag) || modId.includes(word) ? [tag] : [],
  )
  return !named.length || named.some((tag) => base.tags.includes(tag))
}

/** The name of the family that a rune lets an item roll with this tag, "Marksman" for one. */
export const runeFamily = (tag, sources) => tagFacts(sources).runeTags.find((rune) => rune.tag === tag)?.name

/** Every tag a base can count as, with influence, unveiling and the like: a map of each to whether it always has it. */
export function itemTags(base, sources) {
  const tags = new Map(base.tags.map((tag) => [tag, ALWAYS]))
  const add = (tag) => tags.has(tag) || tags.set(tag, MAYBE)
  const { veiled, runeTags, openers } = tagFacts(sources)
  for (const id of base.implicits ?? []) {
    for (const tag of barredTags(sources.mods[id])) tags.set(barred(tag), ALWAYS)
  }
  if (base.domain === 'item') {
    const influenced = INFLUENCE_TAGS[base.item_class] ? [INFLUENCE_TAGS[base.item_class]] : base.tags
    for (const tag of influenced) for (const influence of INFLUENCES) add(`${tag}_${influence}`)
    for (const tag of veiled) if (tag !== CATARINA.tag) add(tag)
    for (const { tag, classes } of runeTags) if (classes.includes(base.item_class)) add(tag)
  }
  for (const { classes, tags: added } of ADDED_TAGS[sources.game]) {
    if (classes.includes(base.item_class)) for (const tag of added) add(tag)
  }
  if (sources.game === 'poe1' && CATARINA.on.some((tag) => tags.has(tag))) add(CATARINA.tag)
  for (const { tag } of clusterPassives(base, sources)) add(tag)
  // "Spell Damage while wielding a Staff" makes a jewel one for staves, and so lets "Attack Speed with Staves" roll. An
  // affix adds its tags only once it can roll without them, and they can let one roll that adds more.
  const mayOpen = openers.filter(({ mod }) => fitsDomain(sources.game, mod, base))
  let known
  do {
    known = tags.size
    for (const { mod, added } of mayOpen) if (canSpawn(mod, tags)) added.forEach(add)
  } while (tags.size > known)
  return tags
}

export function clusterPassives(base, { clusterJewels }) {
  return Object.values(clusterJewels).find(({ name }) => name === base.name)?.passive_skills ?? []
}

export function augmentClasses(target) {
  return AUGMENT_CLASSES[target] ?? [target]
}
