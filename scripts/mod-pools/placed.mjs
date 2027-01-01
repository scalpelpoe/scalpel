// Every mod that some source or curated rule puts on a kind of base.

import {
  AFFIX,
  ALLOYS,
  AUGMENT_ALIASES,
  CATARINA,
  CHANGED_MODS,
  CLASS_HINTS,
  CLUSTER_CORRUPTED,
  COVEN_CROWN,
  CRAFTED,
  DEFAULT_TAG,
  DEFENCE_TAG,
  ESSENCE_CHOICES,
  ESSENCE_CLASSES,
  HAND_WRAPS,
  LOGBOOKS,
  MAPS,
  MIRRORED,
  NAMED_IMPLICITS,
  OWN_DOMAINS,
  RELICS,
  RETIRED_MODS,
  SHARED_SECTIONS,
  TYPE,
  UNWEIGHTED_MODS,
  VEILED_TAG,
  WEIGHTED_ENCHANTMENTS,
} from './curated.mjs'
import { gemNames, skillIds } from './skills.mjs'
import { slotFits, slotsOf } from './slots.mjs'
import { isNewMod, isNewStat } from './snapshot.mjs'
import {
  augmentClasses,
  canSpawn,
  fitsDomain,
  fitsTabletType,
  isDenied,
  itemTags,
  liveTags,
  plain,
  warmed,
} from './tags.mjs'

const AFFIX_SECTIONS = ['explicit', 'fractured']
/**
 * Leaves out the stats that a search found on no listing, for a mod that we only guess to be somewhere. A search from
 * before the mod or the stat was there says nothing.
 */
export function notDisproved(modId, ids, sources) {
  if (isNewMod(sources, modId)) return ids
  return ids.filter((id) => isNewStat(sources, id) || !sources.checked.none.includes(id))
}

/** The ids of a mod that we only guess to be somewhere, and those a search took away from it. */
const guess = (modId, ids, sources) => {
  const left = notDisproved(modId, ids, sources)
  return { ids: left, disproved: ids.filter((id) => !left.includes(id)) }
}

/** Whether any item can still get it by chance. */
export const rolls = (mod) => !!mod.spawn_weights?.some(({ weight }) => weight > 0)
/** The tags its spawn weights name. */
export const namedTags = (mod) => (mod.spawn_weights ?? []).map(({ tag }) => tag).filter((tag) => tag !== DEFAULT_TAG)

/** Which site sections list a mod of this type, and its kind. Null when it isn't an item's mod. */
export function modPlace(game, id, { domain, generation_type: type }) {
  const ofRelic = RELICS.domains.includes(domain) ? [RELICS.section] : []
  if (AFFIX.test(type)) {
    const shared = domain === 'desecrated' ? ['desecrated'] : (game === 'poe2' && SHARED_SECTIONS[domain]) || []
    return { kind: 'affix', sections: [...AFFIX_SECTIONS, ...shared, ...ofRelic] }
  }
  // The one corruption of these relics has its stat in their section and in no other
  if (type === TYPE.corrupted) {
    const kind = game === 'poe1' ? 'implicit' : 'enchant'
    return { kind, sections: [kind, ...ofRelic] }
  }
  if (TYPE.eldritch.test(type)) return { kind: 'eldritch', sections: ['implicit'] }
  // The site has the stat of every one of these as an enchantment too
  if (id.startsWith('JewelImplicit')) return { kind: 'implicit', sections: ['implicit', 'enchant'] }
  if (NAMED_IMPLICITS.test(id)) return { kind: 'implicit', sections: ['implicit'] }
  if (TYPE.enchantment.test(type) || WEIGHTED_ENCHANTMENTS.test(id)) return { kind: 'enchant', sections: ['enchant'] }
  // What the voyage planner adds to a chart. The site has these stats in all three.
  if (type === TYPE.voyage) return { kind: 'affix', sections: ['explicit', 'implicit', 'enchant'] }
  // Fossil outcomes such as "Item sells for much more to vendors"
  if (type === TYPE.unique && domain === 'delve') return { kind: 'affix', sections: ['explicit'] }
  return null
}

/** The site ids of a mod in these sections. */
export function siteIds(modId, sections, { mods }, index) {
  const ids = [...index.forMod(modId)].flatMap((tail) => sections.flatMap((section) => index.inSection(section, tail)))
  // A mod that names one option of a stat has only that option
  if (!ids.some((id) => id.includes('|')) || !mods[modId]?.text) return ids
  const named = index.forLines(mods[modId].text.split('\n'))
  const exact = ids.filter((id) => !id.includes('|') || named.has(id.slice(id.indexOf('.') + 1)))
  return exact.length ? exact : ids
}

const classHint = (modId) => CLASS_HINTS.find(([pattern]) => pattern.test(modId.replace(/\d*_*$/, '')))?.[1]
const inClasses = (classes) => (base) => classes.includes(base.item_class)

/** Unique mod id -> the item classes of the uniques that have it. */
function donorClasses({ uniques, baseItems }) {
  const classOf = new Map(Object.values(baseItems).map((base) => [base.name, base.item_class]))
  const donors = new Map()
  for (const { bases, lines } of uniques) {
    for (const line of lines) donors.set(line, [...(donors.get(line) ?? []), ...bases.map((name) => classOf.get(name))])
  }
  return donors
}

/** Finds the ids of the other tiers and versions of a mod: the item mods of its group that still roll. */
export const createKin = warmed(({ mods }) => {
  const byGroup = new Map()
  for (const [id, mod] of Object.entries(mods)) {
    if (mod.domain !== 'item' || !rolls(mod)) continue
    for (const group of mod.groups ?? []) byGroup.set(group, [...(byGroup.get(group) ?? []), id])
  }
  return (mod) => (mod.groups ?? []).flatMap((group) => byGroup.get(group) ?? [])
})

/**
 * An elevated influence mod or a high eldritch tier has weight 0 because only an upgrade makes it. It keeps the tag of
 * its item, so it goes where that tag gives a lower tier a weight.
 */
function upgradeFits(id, mod, kin) {
  const upgrade = (/\bElevated\b/.test(mod.name) && !/Inverted/.test(id)) || TYPE.eldritch.test(mod.generation_type)
  if (!upgrade || rolls(mod)) return null
  const lower = kin(mod).filter((other) => other.generation_type === mod.generation_type)
  const hasLower = (tag, tags) =>
    lower.some((other) => other.spawn_weights.some((w) => w.tag === tag && w.weight > 0) && canSpawn(other, tags))
  const named = namedTags(mod)
  return (base, tags) => base.domain === mod.domain && named.some((tag) => tags.has(tag) && hasLower(tag, tags))
}

/**
 * Finds the item classes on which the bench can craft all of these stats that it knows, or null when it knows none.
 * Unveiling a mod teaches the bench a weaker one for the same items.
 */
function createCraftClasses({ bench }, index) {
  const byStat = new Map()
  for (const { actions, item_classes: classes } of Object.values(bench)) {
    for (const stat of index.forMod(actions.add_explicit_mod)) {
      byStat.set(stat, [...(byStat.get(stat) ?? []), ...classes])
    }
  }
  return (stats) => {
    const known = [...stats].flatMap((stat) => (byStat.has(stat) ? [byStat.get(stat)] : []))
    return known.length ? known.reduce((all, classes) => all.filter((name) => classes.includes(name))) : null
  }
}

/** Mods a source places by weight, and those UNWEIGHTED_MODS places by their id. */
function placeRolls(sources, index, addMod) {
  const { game, mods } = sources
  const donors = donorClasses(sources)
  const kinIds = createKin(sources)
  const kin = (mod) => kinIds(mod).map((id) => mods[id])
  const craftClasses = createCraftClasses(sources, index)

  for (const [id, mod] of Object.entries(mods)) {
    if (RETIRED_MODS[game](mod)) continue
    if (mod.generation_type === TYPE.ringAnointment) {
      addMod('enchant', id, ['enchant'], inClasses(['Ring']))
      continue
    }
    const unweighted =
      !rolls(mod) &&
      UNWEIGHTED_MODS[game].find((rule) => rule.mods.test(id) && (!rule.domain || rule.domain === mod.domain))
    if (unweighted) {
      const { kind, sections, classes, hints, donor, tag, baseName, named } = unweighted
      const narrow = (hints && classHint(id)) || (donor && donors.get(id.replace(unweighted.mods, '')))
      addMod(kind, id, sections, (base) => {
        if (tag && !base.tags.includes(tag)) return false
        if (baseName && base.name !== baseName) return false
        if (named && !namedTags(mod).some((name) => base.tags.includes(name))) return false
        return classes.includes(base.item_class) && (!narrow || narrow.includes(base.item_class))
      })
    }
    const place = modPlace(game, id, mod)
    const upgraded = place && upgradeFits(id, mod, kin)
    if (upgraded) addMod(place.kind, id, place.sections, upgraded)
    if (mod.generation_type === TYPE.logbook && (rolls(mod) || !namedTags(mod).length)) {
      addMod('implicit', id, ['implicit'], inClasses(LOGBOOKS))
    }
    if (!place) continue
    const slots = slotsOf(id, sources.slots)
    if (slots) {
      addMod(place.kind, id, place.sections, (base, tags) => slotFits(slots, mod, base) && !isDenied(mod, tags))
      // A weight on "default" alone would put it on all gear
      if ((mod.spawn_weights ?? []).every(({ tag }) => tag === DEFAULT_TAG)) continue
    }
    if (!rolls(mod)) continue
    // The mod of a syndicate member is weighted on the member, which says nothing of the item. Only Catarina's name it.
    const members = liveTags(mod).every((tag) => VEILED_TAG.test(tag) && tag !== CATARINA.tag)
    const classes = members && craftClasses(index.forMod(id))
    const flask = TYPE.flaskEnchantment.test(mod.generation_type)
    addMod(place.kind, id, place.sections, (base, tags) => {
      const domainFits = fitsDomain(game, mod, base) || CLUSTER_CORRUPTED(mod, base)
      if (!(domainFits || (flask && base.domain === 'flask')) || !canSpawn(mod, tags)) return false
      return !classes || classes.includes(base.item_class)
    })
  }
}

/**
 * Puts the mods that nothing else places on every item of their domain, when only one kind of item has that. A stat that
 * one of those items has already stays there: `left` has those of a mod. A tablet has only those that its type allows.
 */
function placeOwnDomains(sources, index, placed, add) {
  const { game, mods, baseItems } = sources
  const done = new Set(placed.map(({ mod }) => mod))
  const unplaced = Object.entries(mods).flatMap(([id, mod]) => {
    if (done.has(id) || !OWN_DOMAINS[game].includes(mod.domain) || rolls(mod) || RETIRED_MODS[game](mod)) return []
    const place = modPlace(game, id, mod)
    const ids = place ? siteIds(id, place.sections, sources, index) : []
    return ids.length ? [{ id, mod, place, ids }] : []
  })
  const wanted = new Set(unplaced.flatMap(({ ids }) => ids))
  const sharing = placed.filter(({ ids }) => ids.some((id) => wanted.has(id)))
  const onKind = new Map(OWN_DOMAINS[game].map((domain) => [domain, new Set()]))
  for (const base of Object.values(baseItems)) {
    const known = onKind.get(base.domain)
    if (!known) continue
    const tags = itemTags(base, sources)
    for (const { ids, fits } of sharing)
      if (!ids.every((id) => known.has(id)) && fits(base, tags)) ids.forEach((id) => known.add(id))
  }
  for (const { id, mod, place, ids } of unplaced) {
    const { domain } = mod
    const free = ids.filter((siteId) => !onKind.get(domain).has(siteId))
    const onlyMaps = domain === 'area' && namedTags(mod).length > 0
    add({
      kind: place.kind,
      mod: id,
      sections: place.sections,
      ...guess(id, free, sources),
      left: ids.filter((siteId) => !free.includes(siteId)),
      isGuess: true,
      fits: (base) =>
        base.domain === domain && (!onlyMaps || MAPS.includes(base.item_class)) && fitsTabletType(id, base, sources),
    })
  }
}

/** PoE1 essences and the crafting bench. */
function placeEssencesAndBench({ mods, essences, bench }, addMod) {
  for (const { mods: byClass } of Object.values(essences)) {
    for (const [itemClass, id] of Object.entries(byClass)) {
      addMod('affix', id, AFFIX_SECTIONS, inClasses(ESSENCE_CLASSES[itemClass] ?? [itemClass]))
    }
  }
  for (const { actions, item_classes: classes } of Object.values(bench)) {
    const id = actions.add_explicit_mod
    if (!id) continue
    // The bench lists classes. Which defences the item must have is only in the tags of the mod.
    const defences = namedTags(mods[id] ?? {}).filter((tag) => DEFENCE_TAG.test(tag))
    addMod('crafted', id, CRAFTED, (base, tags) => {
      return classes.includes(base.item_class) && (!defences.length || defences.some((tag) => tags.has(tag)))
    })
  }
}

/** What PoE2 essences, liquid emotions and alloys add. The site calls it all crafted. */
function placeCrafts({ mods, essences, emotions }, index, addMod, add) {
  const crafted = new Set() // the crafted ids these explain
  const place = (id, fits) => {
    addMod('crafted', id, CRAFTED, fits)
    for (const tail of index.forMod(id)) for (const siteId of index.inSection('crafted', tail)) crafted.add(siteId)
  }
  const rollsOnBase = (id) => ESSENCE_CHOICES.some(({ mods: choice, weighted }) => weighted && choice.test(id))
  const added = (id) => {
    const choice = ESSENCE_CHOICES.find(({ essence }) => essence.test(id))
    return choice ? Object.keys(mods).filter((other) => choice.mods.test(other)) : [id]
  }
  for (const { mods: byClass } of Object.values(essences)) {
    for (const [itemClass, ids] of Object.entries(byClass)) {
      for (const id of ids.flatMap(added)) {
        const weighted = rollsOnBase(id)
        place(id, (base, tags) => base.item_class === itemClass && (!weighted || canSpawn(mods[id], tags)))
      }
    }
  }
  for (const { radiusJewel, mods: byJewel } of emotions) {
    for (const [jewel, ids] of Object.entries(byJewel)) {
      const name = radiusJewel ? `Time-Lost ${jewel}` : jewel
      // Path of Building lists nothing for a Diamond that gets the mod of any of the three colours. The Diamonds and
      // Time-Lost Diamonds listed on 2026-12-27 had 32 such stats.
      const isAnyColour = jewel === 'Diamond' && !ids.length
      for (const id of isAnyColour ? Object.values(byJewel).flat() : ids) place(id, (base) => base.name === name)
    }
  }
  for (const [id, classes] of ALLOYS) place(id, inClasses(classes))

  // Crafted stats left over from older versions of these: they stay where the ordinary mod can be
  for (const [id, mod] of Object.entries(mods)) {
    if (!['item', 'misc'].includes(mod.domain) || !AFFIX.test(mod.generation_type)) continue
    const ids = siteIds(id, ['crafted'], { mods }, index).filter((siteId) => !crafted.has(siteId))
    add({ kind: 'crafted', ids, fits: (base, tags) => mod.domain === base.domain && canSpawn(mod, tags) })
  }
}

// RePoE ends some ids with underscores that mean nothing
const bareId = (id) => id.replace(/_+$/, '')
/** The bare id of the mod that this one is a changed version of. */
function originalOf(game, id) {
  const bare = bareId(id)
  const changed = CHANGED_MODS[game].find(([pattern]) => pattern.test(bare))
  return changed && bareId(bare.replace(...changed))
}

/** Mods made from another mod: a changed version of it, and in PoE2 its version on hand wraps. */
function placeCopies(sources, index, placed, addMod, add) {
  const { game, mods } = sources
  const byMod = new Map()
  for (const entry of placed) {
    if (entry.mod) byMod.set(bareId(entry.mod), [...(byMod.get(bareId(entry.mod)) ?? []), entry])
  }
  for (const id of Object.keys(mods)) {
    const mirrored = game === 'poe1' && MIRRORED.mods.test(id)
    for (const { kind, sections, fits } of byMod.get(originalOf(game, id)) ?? []) {
      add({
        kind,
        mod: id,
        sections,
        ...guess(id, siteIds(id, sections, sources, index), sources),
        fits: (base, tags) => (!mirrored || MIRRORED.classes.includes(base.item_class)) && fits(base, tags),
      })
    }
    if (game !== 'poe2' || !HAND_WRAPS.mods.test(id)) continue
    const sections = (byMod.get(bareId(id.replace(HAND_WRAPS.mods, ''))) ?? []).flatMap((entry) => entry.sections)
    // The version of a unique's mod. "Unique" in an id can also mean the monsters, so the type must say it too.
    const ofUnique = /Unique/.test(id) && mods[id].generation_type === TYPE.unique
    addMod(ofUnique ? 'unique' : 'affix', id, [...new Set([...AFFIX_SECTIONS, ...sections])], ({ implicits = [] }) =>
      implicits.some((implicit) => HAND_WRAPS.implicit.test(implicit)),
    )
  }
}

// Some ids end in underscores or a space that mean nothing
const artOf = (base) => base.visual_identity?.id.replace(/^Viscera|[_ ]+$/g, '') ?? ''
/** Every viscera has its own implicits, named after its art. VisceraModBoneQueenLow is BoneQueen's, not Bone's. */
function placeViscera(sources, index, add) {
  const { mods, baseItems } = sources
  const arts = Object.values(baseItems).flatMap((base) => (base.item_class === 'Viscera' ? [artOf(base)] : []))
  const longestFirst = [...new Set(arts)].sort((a, b) => b.length - a.length)
  for (const id of Object.keys(mods)) {
    const ofCrown = COVEN_CROWN.mods.test(id)
    const art = ofCrown ? COVEN_CROWN.art : longestFirst.find((name) => name && id.startsWith(`VisceraMod${name}`))
    if (!art) continue
    const ids = siteIds(id, ['implicit'], sources, index).filter(
      (siteId) => COVEN_CROWN.ids.includes(siteId) === ofCrown,
    )
    const fits = (base) => base.item_class === 'Viscera' && artOf(base) === art
    add({ kind: 'implicit', mod: id, sections: ['implicit'], ids, fits })
  }
}

const asOnSite = (line) => {
  const text = plain(line)
  const alias = AUGMENT_ALIASES.find(([pattern]) => pattern.test(text))
  return alias ? text.replace(...alias) : text
}
/** PoE2 runes, soul cores and the like. */
function placeAugments({ augments }, index, add) {
  for (const { categories } of Object.values(augments)) {
    for (const [target, augment] of Object.entries(categories)) {
      const { stat_text: lines = [], stats = [], bonded_stat_text: bonded = [] } = augment
      const runes = (tails) => [...tails].flatMap((tail) => index.inSection('rune', tail))
      const own = runes(index.forLines(lines.map(asOnSite)))
      const byStat = own.length ? own : runes(index.forStats(stats.map(({ id }) => id)))
      const ids = [...byStat, ...runes(index.forLines(bonded.map((line) => `Bonded: ${asOnSite(line)}`)))]
      add({ kind: 'rune', ids, fits: inClasses(augmentClasses(target)) })
    }
  }
}

/** The entries of placedMods, and those without a stat on the site. */
const allPlaced = warmed((sources, index) => {
  const placed = []
  // Also those without a stat on the site: a changed version of the mod can have one
  const add = (entry) => placed.push(entry)
  const addMod = (kind, mod, sections, fits) =>
    add({
      kind,
      mod,
      sections,
      ids: [
        ...siteIds(mod, sections, sources, index),
        ...skillIds(gemNames(sources.mods[mod]?.grants_skill_gems, sources), index),
      ],
      fits,
    })

  placeRolls(sources, index, addMod)
  if (sources.game === 'poe1') placeEssencesAndBench(sources, addMod)
  else {
    placeCrafts(sources, index, addMod, add)
    placeAugments(sources, index, add)
  }
  placeCopies(sources, index, placed, addMod, add)
  placeViscera(sources, index, add)
  placeOwnDomains(sources, index, placed, add)
  return placed
})

/** Every mod that can be on a base: `{kind, ids, fits(base, tags)}`, with its id as `mod` and its `sections`. */
export const placedMods = warmed((sources, index) => allPlaced(sources, index).filter(({ ids }) => ids.length))

/** The site ids that a mod would have on some base, had no search disproved it. */
export const disprovedIds = warmed(
  (sources, index) => new Set(allPlaced(sources, index).flatMap(({ disproved = [] }) => disproved)),
)

/** The site ids that only placeOwnDomains puts on some base. */
export const guessedIds = warmed((sources, index) => {
  const placed = placedMods(sources, index)
  const known = new Set(placed.flatMap(({ ids, isGuess }) => (isGuess ? [] : ids)))
  return new Set(placed.flatMap(({ ids, isGuess }) => (isGuess ? ids.filter((id) => !known.has(id)) : [])))
})
