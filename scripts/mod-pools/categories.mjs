// Which trade site category a base belongs to. Category ids are the ones in Sidekick's trade-filters.json.

import { SHARED_NAMES } from './curated.mjs'
import { warmed } from './tags.mjs'

const hasTag = (base, pattern) => base.tags.some((tag) => pattern.test(tag))

const GEAR = {
  Bow: 'weapon.bow',
  Claw: 'weapon.claw',
  'One Hand Axe': 'weapon.oneaxe',
  Sceptre: 'weapon.sceptre',
  'Two Hand Axe': 'weapon.twoaxe',
  'Two Hand Sword': 'weapon.twosword',
  'Two Hand Mace': 'weapon.twomace',
  Wand: 'weapon.wand',
  Warstaff: 'weapon.warstaff',
  FishingRod: 'weapon.rod',
  'Body Armour': 'armour.chest',
  Boots: 'armour.boots',
  Gloves: 'armour.gloves',
  Helmet: 'armour.helmet',
  Quiver: 'armour.quiver',
  Amulet: 'accessory.amulet',
  Belt: 'accessory.belt',
  Ring: 'accessory.ring',
  Breachstone: 'map.breachstone',
  DivinationCard: 'card',
  'Active Skill Gem': 'gem.activegem',
}

// item_class -> category id, or a function when the class holds more than one category
const CLASS_CATEGORIES = {
  poe1: {
    ...GEAR,
    Dagger: 'weapon.basedagger',
    'Rune Dagger': 'weapon.runedagger',
    'One Hand Sword': 'weapon.basesword',
    'Thrusting One Hand Sword': 'weapon.rapier',
    'One Hand Mace': 'weapon.basemace',
    Staff: 'weapon.basestaff',
    Shield: 'armour.shield',
    Trinket: 'accessory.trinket',
    'Support Skill Gem': (base) => (base.name.startsWith('Awakened ') ? 'gem.supportgemplus' : 'gem.supportgem'),
    Jewel: (base) => (hasTag(base, /^expansion_jewel_/) ? 'jewel.cluster' : 'jewel.base'),
    AbyssJewel: 'jewel.abyss',
    LifeFlask: 'flask',
    ManaFlask: 'flask',
    HybridFlask: 'flask',
    UtilityFlask: 'flask',
    Map: 'map',
    MapKey: 'map',
    MapFragment: (base) => (hasTag(base, /^scarab$/) ? 'map.scarab' : 'map.fragment'),
    MiscMapItem: (base) => (hasTag(base, /^(maven_map|primordial_map)$/) ? 'map.invitation' : null),
    Leaguestone: 'leaguestone',
    MemoryLine: 'memoryline',
    HeistEquipmentWeapon: 'heistequipment.heistweapon',
    HeistEquipmentTool: 'heistequipment.heisttool',
    HeistEquipmentUtility: 'heistequipment.heistutility',
    HeistEquipmentReward: 'heistequipment.heistreward',
    HeistContract: 'heistmission.contract',
    HeistBlueprint: 'heistmission.blueprint',
    HeistObjective: 'currency.heistobjective',
    ExpeditionLogbook: 'logbook',
    ItemisedSanctum: 'sanctum.research',
    Relic: 'sanctum.relic',
    SanctumSpecialRelic: 'sanctum.relic',
    Tincture: 'tincture',
    ItemisedCorpse: 'corpse',
    AtlasRelic: 'idol',
    RemovedItem: (base) => (hasTag(base, /graft/) || base.domain === 'brequel_graft' ? 'graft' : null),
    BrequelFruit: 'wombgift',
    CocoonedItem: 'enshrouded',
    DeepwaterChart: 'chart',
    Viscera: (base) => {
      const slot = base.tags.find((tag) => /^viscera_(head|arm|body|leg)$/.test(tag))
      return slot ? slot.replace('_', '.') : null
    },
    UniqueFragment: 'currency.piece',
    DelveSocketableCurrency: 'currency.resonator',
    DelveStackableSocketableCurrency: 'currency.resonator',
    Incubator: 'currency.incubator',
    IncubatorStackable: 'currency.incubator',
    StackableCurrency: (base) => {
      if (/ Fossil$/.test(base.name)) return 'currency.fossil'
      if (/^Omen of /.test(base.name)) return 'currency.omen'
      return /\bTattoo\b/.test(base.name) ? 'currency.tattoo' : null
    },
  },
  poe2: {
    ...GEAR,
    Dagger: 'weapon.dagger',
    'One Hand Sword': 'weapon.onesword',
    'One Hand Mace': 'weapon.onemace',
    Spear: 'weapon.spear',
    Flail: 'weapon.flail',
    Talisman: 'weapon.talisman',
    Crossbow: 'weapon.crossbow',
    Staff: 'weapon.staff',
    TrapTool: 'weapon.trap',
    TowerShield: 'armour.towershield',
    CrestShield: 'armour.crestshield',
    Targe: 'armour.targe',
    Buckler: 'armour.buckler',
    Focus: 'armour.focus',
    'Support Skill Gem': 'gem.supportgem',
    'Meta Skill Gem': 'gem.metagem',
    Jewel: 'jewel',
    LifeFlask: 'flask.life',
    ManaFlask: 'flask.mana',
    UtilityFlask: 'flask.charm',
    Map: 'map.waystone',
    MapFragment: 'map.fragment',
    ExpeditionLogbook: 'map.logbook',
    Expedition2Logbooks: 'map.logbook',
    ItemisedSanctum: 'map.barya',
    PinnacleKeyStackable: 'map.bosskey',
    UltimatumKey: 'map.ultimatum',
    TowerAugmentation: 'map.tablet',
    Relic: 'sanctum.relic',
    SanctumSpecialRelic: 'sanctum.relic',
    Omen: 'currency.omen',
    SoulCore: (base) => {
      if (hasTag(base, /^rune$/)) return 'currency.rune'
      return hasTag(base, /^idol$/) ? 'currency.idol' : 'currency.soulcore'
    },
  },
}

const DAGGERS = ['weapon.basedagger', 'weapon.runedagger']
const SWORDS = ['weapon.basesword', 'weapon.rapier']
const MACES = ['weapon.basemace', 'weapon.sceptre']
const STAVES = ['weapon.basestaff', 'weapon.warstaff']
const ONE_MELEE = ['weapon.claw', ...DAGGERS, 'weapon.oneaxe', ...SWORDS, ...MACES]
const TWO_MELEE = [...STAVES, 'weapon.twoaxe', 'weapon.twomace', 'weapon.twosword']
const BEASTS = ['monster.yellowbeast', 'monster.redbeast']
const MARTIAL_ONE = ['claw', 'dagger', 'onesword', 'oneaxe', 'onemace', 'spear', 'flail'].map((id) => `weapon.${id}`)
const MARTIAL_TWO = ['twosword', 'twoaxe', 'twomace', 'warstaff', 'talisman'].map((id) => `weapon.${id}`)
const RANGED = ['weapon.bow', 'weapon.crossbow']
const CASTER = ['weapon.wand', 'weapon.sceptre', 'weapon.staff']

// The site's list is flat, so ids that hold other ids need their children written down.
// 'map' and PoE1 'flask' are leaves: their own option covers the bases in them.
const PARENTS = {
  poe1: {
    weapon: [...ONE_MELEE, ...TWO_MELEE, 'weapon.bow', 'weapon.wand', 'weapon.rod'],
    'weapon.one': [...ONE_MELEE, 'weapon.wand'],
    'weapon.onemelee': ONE_MELEE,
    'weapon.twomelee': TWO_MELEE,
    'weapon.dagger': DAGGERS,
    'weapon.onesword': SWORDS,
    'weapon.onemace': MACES,
    'weapon.staff': STAVES,
    'monster.beast': BEASTS,
  },
  poe2: {
    weapon: [...MARTIAL_ONE, ...MARTIAL_TWO, ...RANGED, ...CASTER, 'weapon.rod', 'weapon.trap'],
    'weapon.onemelee': MARTIAL_ONE,
    'weapon.twomelee': MARTIAL_TWO,
    'weapon.ranged': RANGED,
    'weapon.caster': CASTER,
    'armour.shield': ['armour.towershield', 'armour.crestshield', 'armour.targe', 'armour.buckler'],
    'currency.socketable': ['currency.rune', 'currency.soulcore', 'currency.idol'],
  },
}
// Every leaf below these is a child, so the id prefix is enough
const PREFIX_PARENTS = {
  poe1: ['armour', 'accessory', 'gem', 'jewel', 'heistequipment', 'heistmission', 'viscera', 'currency'],
  poe2: ['armour', 'accessory', 'gem', 'flask', 'map', 'currency'],
}
// Leaves no base item can stand for
const LEAVES_WITHOUT_BASES = { poe1: BEASTS, poe2: ['weapon.unarmed'] }

const FUNCTION_LEAVES = {
  poe1: [
    ...['gem.supportgem', 'gem.supportgemplus', 'jewel.base', 'jewel.cluster', 'map.fragment', 'map.scarab'],
    ...['map.invitation', 'graft', 'viscera.head', 'viscera.arm', 'viscera.body', 'viscera.leg'],
    ...['currency.fossil', 'currency.omen', 'currency.tattoo'],
  ],
  poe2: ['currency.rune', 'currency.soulcore', 'currency.idol'],
}

const allLeaves = (game) => [
  ...new Set([
    ...Object.values(CLASS_CATEGORIES[game]).filter((category) => typeof category === 'string'),
    ...FUNCTION_LEAVES[game],
    ...LEAVES_WITHOUT_BASES[game],
  ]),
]

/** The site category of a base, or null when the site has none for it. */
export function leafCategory(game, base) {
  const category = CLASS_CATEGORIES[game][base.item_class]
  return (typeof category === 'function' ? category(base) : category) ?? null
}

/** Tells which base items the data file has: those that are released, and older ones that some unique is on. */
export function createIsListed({ uniques }) {
  const used = new Set(uniques.flatMap(({ bases }) => bases))
  return ({ name, release_state: state }) =>
    !!name && (state === 'released' || (['unique_only', 'legacy'].includes(state) && used.has(name)))
}

/**
 * The names that get no category, as they are bases in two: `{all, unknown}`. `all` is a set. `unknown` has those that
 * SHARED_NAMES doesn't list, as [name, its categories].
 */
export const sharedNames = warmed((sources) => {
  const { game, baseItems } = sources
  const known = SHARED_NAMES[game]
  const categories = new Map()
  for (const base of Object.values(baseItems).filter(createIsListed(sources))) {
    const category = leafCategory(game, base)
    if (category) categories.set(base.name, (categories.get(base.name) ?? new Set()).add(category))
  }
  const unknown = [...categories].filter(([name, all]) => all.size > 1 && !known.includes(name))
  return {
    all: new Set([...known, ...unknown.map(([name]) => name)]),
    unknown: unknown.map(([name, all]) => [name, [...all]]),
  }
})

/** The leaves a category id covers. A leaf covers itself; an unknown id covers nothing. */
export function categoryLeaves(game, categoryId) {
  const children = PARENTS[game][categoryId]
  if (children) return children
  const leaves = allLeaves(game)
  if (PREFIX_PARENTS[game].includes(categoryId)) return leaves.filter((leaf) => leaf.startsWith(`${categoryId}.`))
  return leaves.filter((leaf) => leaf === categoryId)
}
