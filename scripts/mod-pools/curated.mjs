// Game facts the data does not carry, as of 2026-12-27. These lists are frozen, and nobody has to touch them: what came to
// the game later is not in the snapshot, and no list here hides it.
//
// To correct one, change its line, run `npm run build-mod-pools` and look at the stats of an item it is about. A line that
// takes a stat off an item has to be true for good, so check it in the game or with a search on the trade site.
//
// "RePoE" is the repoe-fork export, "PoB" is Path of Building.

/**
 * The generation types of RePoE's mods that the build tells apart: a name, or a pattern for several. Compare with these and
 * not with a word: source-check.mjs says so when no mod has one of them any more.
 */
export const TYPE = {
  prefix: 'prefix',
  suffix: 'suffix',
  corrupted: 'corrupted',
  // The mods of uniques, and all that the game adds in some way of its own
  unique: 'unique',
  labyrinth: 'enchantment',
  enchantment: /enchantment/,
  flaskEnchantment: /^flask_enchantment_/,
  eldritch: /_implicit$/,
  logbook: 'expedition_logbook',
  voyage: 'deepwater_voyage_planner',
  // Anointments of the Blight tower kind go on rings
  ringAnointment: 'blight_tower',
  crucible: 'crucible_tree',
  scourge: /^scourge_\w+$/,
}
export const AFFIX = new RegExp(`^(${TYPE.prefix}|${TYPE.suffix})$`)
/** Mods of the Crucible and Scourge leagues, which have sections of their own. */
export const OWN_SECTION = new RegExp(`^${TYPE.crucible}$|${TYPE.scourge.source}`)

/** The tag that every item has. */
export const DEFAULT_TAG = 'default'
export const VEILED_TAG = /_veiled_(prefix|suffix)$/
// str_armour, dex_int_armour and the like: what tells an armour base from an evasion one
export const DEFENCE_TAG = /^((str|dex|int)_)+armour$/

const ONE_HAND = [
  ...['Claw', 'Dagger', 'Rune Dagger', 'One Hand Axe', 'One Hand Sword', 'Thrusting One Hand Sword'],
  ...['One Hand Mace', 'Sceptre', 'Wand', 'Spear', 'Flail', 'TrapTool'],
]
const TWO_HAND = [
  ...['Bow', 'Crossbow', 'Staff', 'Warstaff', 'Talisman'],
  ...['Two Hand Axe', 'Two Hand Sword', 'Two Hand Mace', 'FishingRod'],
]
export const WEAPONS = [...ONE_HAND, ...TWO_HAND]
const CASTER = ['Wand', 'Staff', 'Sceptre']
const MARTIAL = WEAPONS.filter((name) => !CASTER.includes(name) && name !== 'FishingRod')
const SHIELDS = ['Shield', 'TowerShield', 'CrestShield', 'Targe', 'Buckler']
const WORN = ['Helmet', 'Body Armour', 'Gloves', 'Boots']
const ARMOUR = [...WORN, ...SHIELDS, 'Focus']
const ACCESSORIES = ['Amulet', 'Ring', 'Belt']
export const MAPS = ['Map', 'MapKey']
export const GEAR = [...WEAPONS, ...ARMOUR, 'Quiver', ...ACCESSORIES]

// Crucible trees and scourged mods can't be made on an item today.
export const RETIRED_SECTIONS = ['crucible', 'scourge']
// Labyrinth enchantments: not obtainable since 3.23, though RePoE still gives them a spawn weight.
export const RETIRED_MODS = {
  poe1: (mod) => mod.domain === 'item' && mod.generation_type === TYPE.labyrinth,
  poe2: () => false,
}

// Domains whose mods also go on bases of another domain. RePoE's spawn weights name the bases: JunMasterVeiledJewel*
// has weight on `jewel`, JunMasterVeiledLocalFlask* on `flask`, DelveJewel* on both jewel tags (cluster jewels carry
// `jewel` too), DelveMap* and PoE2's MapAbyss* on `map`.
// `ducat_crafted` is what the ducats add. `mercenary` has the Infamous mods, which one ducat puts on rare items.
// The synthesis_* domains are Memory Nexus map mods in both games. PoE1 synthesis implicits are in slots.json.
export const GUEST_DOMAINS = {
  poe1: {
    item: ['delve', 'unveiled', 'ducat_crafted', 'mercenary'],
    jewel: ['delve', 'unveiled'],
    abyss_jewel: ['delve', 'unveiled'],
    affliction_jewel: ['delve', 'unveiled'],
    flask: ['unveiled'],
    area: ['delve'],
  },
  poe2: { item: ['desecrated', 'conquerors'], misc: ['desecrated'], area: ['desecrated'] },
}
// poedb.tw also lists the corrupted implicits of jewels on cluster jewels, and none of their other mods
export const CLUSTER_CORRUPTED = (mod, base) =>
  base.domain === 'affliction_jewel' && mod.domain === 'jewel' && mod.generation_type === TYPE.corrupted

export const INFLUENCES = ['shaper', 'elder', 'crusader', 'eyrie', 'basilisk', 'adjudicator']
// An influence tag is `<tag>_<influence>`. For these classes the tag is the class's own, as RePoE's spawn weights show
// (`2h_axe_shaper` next to `axe_shaper`); every other class uses a tag of the base.
export const INFLUENCE_TAGS = {
  'Two Hand Axe': '2h_axe',
  'Two Hand Mace': '2h_mace',
  'Two Hand Sword': '2h_sword',
  'Rune Dagger': 'rune_dagger',
  Warstaff: 'warstaff',
}
// Each of her unveiled mods denies all but one of these tags and says nothing of boots, gloves, rings and the like,
// so she has no mod for those.
export const CATARINA = {
  tag: 'catarina_veiled_prefix',
  on: ['weapon', 'quiver', 'shield', 'helmet', 'body_armour', 'flask'],
}
// These mods are weighted on the logbook's faction, which no base has
export const LOGBOOKS = ['ExpeditionLogbook', 'Expedition2Logbooks']

/** Tags a base gets from something done to it. No base in RePoE has them. */
export const ADDED_TAGS = {
  poe1: [
    // Item text of Katakohi's ducat: "Etches over between 1 to 3 sockets on a pair of Gloves"
    { classes: ['Gloves'], tags: ['deepwater_str_tatt', 'deepwater_dex_tatt', 'deepwater_int_tatt'] },
    // Nothing says which swords
    { classes: ['One Hand Sword', 'Thrusting One Hand Sword', 'Two Hand Sword'], tags: ['deepwater_sword'] },
  ],
  poe2: [],
}

// PoE2 sections that also list ordinary prefixes and suffixes, by the domains they come from.
// About 200 desecrated stats have no other source: the Well of Souls offers ordinary mods too.
export const SHARED_SECTIONS = {
  item: ['desecrated'],
  misc: ['desecrated'],
  area: ['desecrated'],
}

/** Domains of the relics that go in a sanctum. The site lists their mods in a section of its own. */
export const RELICS = { domains: ['templar_relic', 'sanctum_relic'], section: 'sanctum' }

/** Words in a mod id that say which weapons it is for. RePoE has no other class data for these mods. */
export const CLASS_HINTS = [
  [/TwoHand|2[Hh]/, TWO_HAND],
  [/OneHand|1[Hh]/, ONE_HAND],
]

// The implicits of vestigial items
export const VESTIGIAL = /^Divergent/

const AFFIXED = ['explicit', 'fractured']
// A search for the explicit stat finds the items that have it crafted, and a crafted mod can be fractured. In PoE2 these
// are essences, liquid emotions, alloys and Genesis Tree crafts.
export const CRAFTED = ['crafted', 'fractured', 'explicit']

/**
 * Mods with no usable spawn weight. `classes` are the item classes; `hints` narrows them by CLASS_HINTS.
 * `kind` says whether a unique can have it: see UNIQUE_KINDS in rule.mjs. `donor` limits a copied unique mod to the
 * item class of that unique, `tag` to some bases, `baseName` to one base, `named` to bases with a tag that the mod's
 * weights name, `domain` to mods of one domain.
 */
export const UNWEIGHTED_MODS = {
  poe1: [
    // Vestigial implicits. Each is a copy of a unique's mod and stays in that unique's item class.
    {
      mods: VESTIGIAL,
      sections: ['implicit'],
      kind: 'implicit',
      classes: [...WORN, 'Shield', 'Quiver'],
      donor: true,
    },
    // Item text: Tempering Orb "an enchantment on a weapon", Tailoring Orb "on a body armour"
    { mods: /^WeaponEnchantmentHeist/, sections: ['enchant'], kind: 'enchant', classes: WEAPONS },
    { mods: /^ArmourEnchantmentHeist/, sections: ['enchant'], kind: 'enchant', classes: ['Body Armour'] },
    // Runesmith enchantments from Kingsmarch: weapons only
    { mods: /^Village(?!Map)/, sections: ['enchant'], kind: 'enchant', classes: WEAPONS, hints: true },
    // Harvest bench: "Quality does not increase Physical Damage" on weapons, "... Defences" on body armours
    { mods: /^HarvestAlternateWeaponQuality/, sections: ['enchant'], kind: 'enchant', classes: WEAPONS },
    { mods: /^HarvestAlternateArmourQuality/, sections: ['enchant'], kind: 'enchant', classes: ['Body Armour'] },
    { mods: /^TalismanEnchant/, sections: ['enchant'], kind: 'enchant', classes: ['Amulet'], tag: 'talisman' },
    {
      mods: /^HarvestFlaskEnchantment/,
      sections: ['enchant'],
      kind: 'enchant',
      classes: ['LifeFlask', 'ManaFlask', 'HybridFlask', 'UtilityFlask'],
    },
    // Map enchantments, by their ids
    {
      mods: /^Map\w*Enchant|^MultipleEnchantmentsAllowedBlightMap|^Map(GainsRandomZanaMod|BossSurroundedByTormentedSpirits)$/,
      sections: ['enchant', 'implicit'],
      kind: 'enchant',
      classes: MAPS,
    },
    // Oils on blighted maps, scarabs, embers and the like: what they do is an enchantment of the map
    { mods: /./, domain: 'map_device', sections: ['enchant'], kind: 'enchant', classes: MAPS },
    { mods: /^HeistBlueprintReward/, sections: ['enchant'], kind: 'enchant', classes: ['HeistBlueprint'] },
    // "Rogue Perks are doubled" and three more, by their ids
    {
      mods: /^HeistContract(ChestRewardsDuplicated|AdditionalIntelligence|NPCPerksDoubled|BetterTargetValue)$/,
      sections: ['enchant'],
      kind: 'enchant',
      classes: ['HeistContract'],
    },
    // "Kirac's": a map he sold
    { mods: /^MapInvasionBossMasterVendorItem/, sections: AFFIXED, kind: 'affix', classes: MAPS },
    // "Chayula's", "of Xoph": the list "Grasping Mail Mods" on poedb.tw/us/Grasping_Mail (read 2026-12-27)
    { mods: /^BreachBody/, sections: AFFIXED, kind: 'affix', classes: ['Body Armour'], baseName: 'Grasping Mail' },
    // "Can catch Abyssal Fish"
    { mods: /^Fishing(DeadFish|AbyssalFish)$/, sections: ['explicit'], kind: 'affix', classes: ['FishingRod'] },
  ],
  poe2: [
    // The site has these among its crafted stats. Their weights are all 0, but name the ring, amulet or belt.
    { mods: /^GenesisTree.*Crafted/, sections: CRAFTED, kind: 'crafted', classes: ACCESSORIES, named: true },
    // Searches found these on helmets and on nothing else (2026-12-27)
    { mods: /^SpecialCorruption/, sections: ['enchant'], kind: 'enchant', classes: ['Helmet'] },
    // Liquid emotions on a waystone
    { mods: /^InstilledMapDelirium/, sections: ['enchant'], kind: 'enchant', classes: ['Map'] },
    // Essence of the Abyss: "Bears the Mark of the Abyssal Lord". Path of Building has the essence without its mods.
    // poe2db.tw lists it on every page of gear but claws and traps. Nothing says that those two can't have it.
    { mods: /^EssenceAbyss(Prefix|Suffix)$/, sections: CRAFTED, kind: 'crafted', classes: GEAR },
    // The two essences of the Sanguar, which Path of Building doesn't have. Item text in RePoE: Bloodbound Essence
    // "augments a Rare Martial Weapon", Essence of the Sanguar "a Rare Caster Weapon". One mod is about critical hits
    // "with this weapon", the other about spells, and poe2db.tw lists that one for staves and wands only.
    { mods: /^EssenceVampire\w+WithCriticalHits/, sections: CRAFTED, kind: 'crafted', classes: MARTIAL },
    { mods: /^EssenceVampire\w+WithEmpoweredSpells/, sections: CRAFTED, kind: 'crafted', classes: ['Staff', 'Wand'] },
  ],
}

// RePoE's essences know one class of dagger and one of staff. The game's other two came later, split off from them.
export const ESSENCE_CLASSES = { Dagger: ['Dagger', 'Rune Dagger'], Staff: ['Staff', 'Warstaff'] }

/** Implicits that let a base roll the prefixes and suffixes of another item class too. */
export const ALSO_ROLLS = { ItemCanAlsoRollRingMods: { item_class: 'Ring', tags: ['ring', DEFAULT_TAG] } }

/**
 * Coven Queen's Crown has four implicits of its own. The site has a second id for each, which only the crown uses. The
 * other parts have the first ones. Searched 2026-12-08, see stat-exceptions.ts.
 */
export const COVEN_CROWN = {
  art: 'CovenQueen',
  mods: /^VisceraMod(Dweller|Kuduku|Brutus|Rhys)Queen$/,
  ids: ['440826461', '137377270', '2994988431', '1450081919'].map((id) => `implicit.stat_${id}`),
}

/**
 * Inverted mods are on mirrored items. Searches for all of them together found rings and amulets, and nothing on weapons,
 * armour, quivers or belts (2026-12-27).
 */
export const MIRRORED = { mods: /^(?!\w*Unique)\w+Inverted_*$/, classes: ['Ring', 'Amulet'] }

/** Mods that are another version of a mod: the id, and the id of that mod. They can only be where that one can. */
export const CHANGED_MODS = {
  poe1: [
    // The mod turned against the wearer: "Adds # to # Cold Damage to Attacks against you". See MIRRORED.
    [
      /^JunMaster2LifeLeechFromAnyDamageAndVaalPactWhileFocusedInverted$/,
      'JunMaster2LifeLeechFromAnyDamageAndVaalPactWhileFocused1',
    ],
    [/Inverted$/, ''],
    // The mods of the Temple of Atzoatl have a second tier, for items of level 50. poedb.tw lists only that one.
    [/Enhanced(?=(TwoHand|Body)?Mod)/, 'EnhancedLevel50'],
    [/^IncreasedManaEnhancedLevel50ModCost$/, 'IncreasedManaEnhancedModCost'],
  ],
  // Another element in place of the mod's own
  poe2: [
    [/^Converted(LocalAdded|NearbyAlliesAdded)Chaos/, '$1Fire'],
    [/^Converted(SpellDamageGainedAs|EssenceDamageasExtra)Chaos/, '$1Fire'],
    [/^Converted(AlloyDamageAsExtra)(Cold|Lightning|Chaos)/, '$1Fire'],
    [/^ConvertedAbyssModQuarterstaffChaosAndAilment1$/, 'AbyssModQuarterstaffAmanamuPrefixFireDamageIgniteMagnitude'],
    [/^ConvertedAbyssChaosPenetration$/, 'AbyssModGenWeaponAmanamuPrefixFirePenetration'],
    [
      /^(ConvertedSoulHybridResistance1|SoulInfluenceConvertedChaosAndChaosResistance)$/,
      'SoulInfluenceFireAndChaosResistance',
    ],
  ],
}
// The PoE2 base Fists of Stone turns each mod into its own version of it: HandWrapsLife1 is Life1 there
export const HAND_WRAPS = { mods: /^HandWraps(?!Implicit)/, implicit: /^HandWrapsImplicit/ }

/**
 * PoE2 essences that show one text for a choice of mods. `weighted`: the item gets the one it could roll, so its own
 * defences. The attribute is any of the three.
 */
export const ESSENCE_CHOICES = [
  {
    essence: /^EssenceDisplayDefences/,
    mods: /^LocalIncreased((PhysicalDamageReductionRating|EvasionRating|EnergyShield)Percent|ArmourAnd|EvasionAnd)/,
    weighted: true,
  },
  { essence: /^EssenceDisplayAttributes5$/, mods: /^EssencePercent(Strength|Dexterity|Intelligence)1$/ },
  { essence: /^EssenceDisplayAttributes/, mods: /^(Strength|Dexterity|Intelligence)1$/ },
]

const ALLOY_MARTIAL = MARTIAL.filter((name) => name !== 'Claw')
const POE2_SHIELDS = SHIELDS.filter((name) => name !== 'Shield')
/** PoE2 alloy mod -> item classes. Source: the alloy pages on poe2db.tw, read 2026-12-27. RePoE has no slots for these. */
export const ALLOYS = [
  // Runic
  ['AlloyMaximumRunicWard1', ['Ring']],
  ['AlloyMaximumRunicWardPercent1', ['Amulet']],
  ['AlloyRunicWardRechargeRate1', ['Belt']],
  // Adaptive
  ['AlloyDamageAsExtraFireTwoHandWhileMissingRunicWard1', ['Staff']],
  ['AlloyDamageAsExtraFireWhileMissingRunicWard1', ['Wand']],
  ['AlloyPuppetMasterChance1', ['Sceptre']],
  ['AlloyAttackSpeedIfMissingWardRecently1', ['Gloves']],
  // Protective
  ['AlloyRecoverRunicWardOnCharmUse1', ['Belt']],
  ['AlloyMaximumRunicWardWeapon1', [...ALLOY_MARTIAL, ...CASTER]],
  ['AlloyRunicWardOnBlock1', POE2_SHIELDS],
  // Expansive
  ['AlloyRemnantPickupRange1', ['Gloves']],
  ['AlloyPresenceAreaOfEffect1', ['Body Armour']],
  ['AlloyManaCostEfficiency1', ['Helmet']],
  ['AlloyTemporaryMinionSkillLimit1', ['Boots']],
  // Swift
  ['AlloyCastSpeedGloves1', ['Gloves']],
  ['AlloyAttackSpeedRing1', ['Ring']],
  ['AlloyTotemPlacementSpeed1', [...POE2_SHIELDS, 'Focus']],
  // Cyclonic
  ['AlloyReducedSlowPotency1', ['Body Armour']],
  ['AlloySkillEffectDuration1', ['Boots']],
  ['AlloyDamagingAilmentDuration1', ['Gloves']],
  ['AlloyArchonDuration1', ['Helmet']],
  // Prismatic
  ['AlloyElementalPenetration1', ['Gloves']],
  ['AlloyAilmentMagnitude1', ALLOY_MARTIAL],
  ['AlloyExposureEffect1', ['Staff', 'Wand', 'Focus']],
  ['AlloyMinionDamagingAilmentMagnitude1', ['Sceptre']],
  // Mystic
  ['AlloySpellAreaOfEffect1', ['Helmet']],
  ['AlloyAttackAreaOfEffect1', ['Gloves']],
  ['AlloySpiritOnBoots1', ['Boots']],
  ['AlloyChanceToChain1', ['Quiver']],
  ['AlloyMaximumElementalInfusions1', CASTER],
  // Sovereign
  ['AlloyEffectOfSocketedAugments1', [...ALLOY_MARTIAL, ...CASTER]],
  ['AlloyLocalWardIncreasePercent1', [...WORN, ...POE2_SHIELDS, 'Focus']],
  ['AlloyEffectOfResistanceMods1', ACCESSORIES],
  // Celestial
  ['AlloySpellLevelManaHybrid1', ['Staff', 'Wand']],
  ['AlloyAccuracyCritChanceHybrid1', ALLOY_MARTIAL],
  // Transcendent
  ['AlloyCastSpeedDamageAsExtraColdHybrid1', ['Staff']],
  ['AlloyCastSpeedDamageAsExtraColdHybridOneHand1', ['Focus', 'Wand']],
  ['AlloyAttributeIncreasedLocalPhysicalDamageHybrid1', ALLOY_MARTIAL],
  // The Runebinder's
  ['AlloyNaturesArchon1', ['Staff']],
  ['AlloyElementalSkillLimit1', ['Wand']],
  ['AlloyPuppeteerStacks1', ['Sceptre']],
  ['AlloyBallistaLimit1', ['Crossbow']],
  ['AlloyMarkEffect', ['Bow']],
  // The Runefather's
  ['AlloyRetainGlory1', ['One Hand Mace', 'Two Hand Mace']],
  ['AlloyBellLimit1', ['Warstaff']],
  ['AlloyMeleeStrikeRange1', ['Spear']],
  ['AlloyLightningDamageIgnites1', ['Talisman']],
]
// PoE2 enchantment upgrades and PoE1 sockets etched over that do have weights but the generation type "unique"
export const WEIGHTED_ENCHANTMENTS = /^(CorruptionUpgrade|DeepwaterTattooEnchant)/
// PoE1 implicits of jewels and of synthesised items, generation type "unique"
export const NAMED_IMPLICITS = /^(JewelImplicit|SynthesisImplicit)/
// PoE2 augment target -> item classes. RePoE names the targets as the item text does.
export const AUGMENT_CLASSES = {
  All: GEAR.filter((name) => !ACCESSORIES.includes(name) && name !== 'Quiver'),
  Armour: ARMOUR,
  Shield: SHIELDS,
  'Non-parrying Shields': SHIELDS.filter((name) => name !== 'Buckler'),
  'Buckler or Targe': ['Buckler', 'Targe'],
  'Martial Weapon': MARTIAL,
  'Martial Weapon Wand or Staff': [...MARTIAL, 'Wand', 'Staff'],
  'Martial Or Caster Weapon': [...MARTIAL, ...CASTER],
  'Caster Weapon': CASTER,
  'Wand or Staff': ['Wand', 'Staff'],
  Quarterstaff: ['Warstaff'],
  'One Hand Mace or Quarterstaff': ['One Hand Mace', 'Warstaff'],
  'Crossbow Bow or Spear': ['Crossbow', 'Bow', 'Spear'],
  'Maces or Talisman': ['One Hand Mace', 'Two Hand Mace', 'Talisman'],
  'Quarterstaff or Spear': ['Warstaff', 'Spear'],
  Sword: ['One Hand Sword', 'Two Hand Sword'],
  Trap: ['TrapTool'],
}

// PoE2 augment lines that the site words in another way
export const AUGMENT_ALIASES = [
  [/^Charms gain ([\d.]+) charges per Second$/, 'Charms gain $1 charge per Second'],
  [/^\d+% of damage Blocked is Recouped as Mana$/, 'Damage Blocked is Recouped as Mana'],
  [/^(\d+% increased Spirit Reservation Efficiency) of Skills$/, '$1'],
]

// Option stats the tables can't narrow. `classes`, `bases` and `category` say which bases they fit.
export const TEXT_RULES = {
  poe1: [
    { sections: ['enchant'], text: /^Allocates /, classes: ['Amulet'] },
    // What an anointed Putrid Seed grows. Also listed on its base without the name (2026-12-27). All 472 are notables of
    // the passive tree, the same that amulets can have. Cluster jewels have other notables, as explicits.
    { sections: ['enchant'], text: /^1 added passive skill is /, bases: ['Mycelium Core'] },
    {
      sections: ['enchant'],
      text: /^Adds # Passive Skills$|^# Added Passive Skills are Jewel Sockets$/,
      category: 'jewel.cluster',
    },
    // Delirium orbs. The site has the rewards as explicits too.
    {
      sections: ['enchant', 'explicit'],
      text: /^Delirium Reward Type: |^Players in Area are #% Delirious$/,
      category: 'map',
    },
    // Influenced, guardian, conqueror, originator and blighted maps, and those of a memory altar. The mark is on the
    // item, not on its base.
    {
      sections: ['implicit'],
      text: /^Area is influenced by |^Map is occupied by |^Map contains .* Citadel$|^Area is infested with Fungal |^Natural inhabitants of this area |^Map Crafting options for this Map have no cost$/i,
      category: 'map',
    },
    { sections: ['implicit'], text: /^Uses level # /i, category: 'graft' },
    // Stats that no mod in the data has. Each says what it is for, and its siblings are on the same items.
    {
      sections: AFFIXED,
      text: /^Area has # (waves of monsters|seconds between monster waves)$|^Monsters reflect #% of (Physical|Elemental) Damage$|^Area contains (The Hidden|an additional Regal Harbinger)$|^Rare and Unique monsters spawn a Tormented Spirit /,
      category: 'map',
    },
    {
      sections: ['explicit'],
      text: /^#% chance to receive additional .* when opening a Reward Chest in a Heist$/,
      category: 'accessory.trinket',
    },
    {
      sections: AFFIXED,
      text: /^Heist Chests have a #% chance to Duplicate contained (Map Fragments|Sextants)$/,
      category: 'heistequipment.heistreward',
    },
    // Threshold jewels. Only uniques have these, though the two about Spectral Shield Throw are on no unique in the data.
    { sections: ['explicit'], text: /^With \d+ total .* in Radius, /, category: 'jewel.base', kind: 'unique' },
  ],
  poe2: [
    { sections: ['enchant'], text: /^Allocates /, classes: ['Amulet'] },
    // Essence of Delirium: "Allocates a random Notable Passive Skill". RePoE has the mod without its stat.
    { sections: CRAFTED, text: /^Allocates /, classes: ['Body Armour'] },
    // RePoE has it on four belts, all belts listed on 2026-12-28 had it
    { sections: ['implicit'], text: /^Has # Charm Slots?$/, classes: ['Belt'] },
    // Forgemarks name their items. Nothing says what a quiver counts as, so it has them all.
    { sections: AFFIXED, text: /^(?!.*\().*mark(ed by .*)?$/, stat: 'forgemarked', classes: [...GEAR, 'Jewel'] },
    { sections: AFFIXED, text: /\(Weapons\)$/, stat: 'forgemarked', classes: [...WEAPONS, 'Quiver'] },
    { sections: AFFIXED, text: /\(Armour\)$/, stat: 'forgemarked', classes: [...ARMOUR, 'Quiver'] },
    { sections: AFFIXED, text: /\(Jewellery\)$/, stat: 'forgemarked', classes: [...ACCESSORIES, 'Quiver'] },
    { sections: AFFIXED, text: /\(Jewel\)$/, stat: 'forgemarked', classes: ['Jewel'] },
    // Stats that no mod in the data has. Each says what it is for, and its siblings are on the same items.
    ...['map.waystone', 'map.tablet'].map((category) => ({
      sections: ['explicit'],
      text: /^Area has #% chance to contain a|Gold found in this Area \(Gold Piles\)$/,
      category,
    })),
    // The same for stats that are for one type of tablet
    ...[
      { text: /^Breaches (expand|remain) /, tablet: 'Breach Tablet' },
      { text: /^Deliri(um Encounters|ous Monsters Killed) in Area /, tablet: 'Delirium Tablet' },
      { text: /^Map Boss has \+#% chance to drop a Waystone /, tablet: 'Overseer Tablet' },
    ].map(({ text, tablet }) => ({ sections: ['explicit'], text, category: 'map.waystone', bases: [tablet] })),
    { sections: ['explicit'], text: /^Sacrifice up to /, stat: 'stat_3076483222', category: 'map.ultimatum' },
    { sections: ['explicit'], text: /^#% increased effect of Small Passive Skills$/, classes: ['Jewel'] },
    // The site has these three in all the sections of a waystone's affixes. MapMonsterElementAilmentChance now says
    // "Elemental Ailment Application".
    {
      sections: ['explicit', 'fractured', 'desecrated'],
      text: /^Monsters (have #% increased (Shock Chance|Freeze Buildup)|inflict #% increased Flammability Magnitude)$/,
      category: 'map.waystone',
    },
  ],
}
// Matched to the passives of the cluster jewel's own size
export const CLUSTER_ENCHANT = /^Added Small Passive Skills grant: /gm

// Site sections that belong to one kind of item, none of it in the mod data
export const SECTION_RULES = {
  poe1: [
    { section: 'delve', categories: ['currency.resonator'] },
    { section: 'imbued', categories: ['gem.activegem'] },
    { section: 'sanctum', categories: ['sanctum.research'] },
    { section: 'ultimatum', bases: ['Inscribed Ultimatum'] },
    { section: 'mercenary', bases: ['Mercenary Warrant'] },
    // The domains that GUEST_DOMAINS gives unveiled mods
    { section: 'veiled', domains: ['item', 'jewel', 'abyss_jewel', 'affliction_jewel', 'flask'] },
  ],
  poe2: [{ section: 'sanctum', categories: ['map.barya'] }],
}

// Block and parry skills come with the item class and are not in RePoE's skills_granted.
// PoB lists both on every unique targe, and Parry on two unique swords.
export const CLASS_SKILLS = {
  Buckler: ['Parry'],
  Targe: ['Parry', 'Raise Shield'],
  TowerShield: ['Raise Shield'],
  CrestShield: ['Raise Shield'],
  'One Hand Sword': ['Parry'],
}

// Skill gems by their names in RePoE, and the site's name of the skill that an item grants. Their ids are alike.
export const SKILL_NAMES = {
  'Skeletal Warrior': 'Skeletal Warrior Minion',
  'Graven Stakes': 'Load Graven Stakes',
  Requiem: 'Compose Requiem',
  'Spirit of Ngamahu': 'Spirits of Ngamahu',
  'Engulf in Darkness': 'Grasp of Darkness',
  'Toxic Pustules': 'Poison Pustule',
  Moonbeams: 'Moonbeam',
}

// Names of two bases in two categories: a skill and a support, or the weapons the skill Energy Blade makes.
// They get no category, so their lists are never filtered.
export const SHARED_NAMES = {
  poe1: ['Energy Blade'],
  poe2: [
    'Coming Soon',
    'Energy Blade',
    'Unleash',
    'Elemental Discharge',
    'Bone Shrapnel',
    'Crater',
    'Accelerated Growth',
  ],
}

// Path of Building writes these uniques in code (Generated.lua), so the unique files don't have them. `lines` are the
// mods it always has. UNIQUE_TEXTS and UNIQUE_POOLS have the ones it picks from.
export const GENERATED_UNIQUES = {
  poe1: [
    {
      name: 'Megalomaniac',
      bases: ['Medium Cluster Jewel'],
      // "Adds # Passive Skills" and "Added Small Passive Skills grant Nothing"
      lines: ['JewelExpansionPassiveNodesUnique__1', 'LocalAfflictionJewelDisplaySmallNodesGrantNothingUnique_1'],
    },
    { name: "Angler's Plait", bases: ['Unset Ring'] },
    { name: 'Forbidden Shako', bases: ['Great Crown'] },
    { name: 'Replica Forbidden Shako', bases: ['Great Crown'] },
    { name: 'Forbidden Flame', bases: ['Crimson Jewel'] },
    { name: 'Forbidden Flesh', bases: ['Cobalt Jewel'] },
    { name: 'Impossible Escape', bases: ['Viridian Jewel'] },
    {
      name: "Precursor's Emblem",
      bases: ['Topaz Ring', 'Sapphire Ring', 'Ruby Ring', 'Two-Stone Ring', 'Prismatic Ring'],
      lines: [
        ...['Strength', 'Dexterity', 'Intelligence', 'all Attributes'].map((name) => `+20 to ${name}`),
        ...['Strength and Dexterity', 'Strength and Intelligence', 'Dexterity and Intelligence'].map(
          (names) => `+20 to ${names}`,
        ),
        '5% increased maximum Energy Shield',
        '5% increased maximum Life',
      ],
    },
    { name: 'The Balance of Terror', bases: ['Cobalt Jewel'], lines: ['+(10-15)% to all Elemental Resistances'] },
    { name: 'Bound By Destiny', bases: ['Prismatic Jewel'] },
    {
      name: "Vorana's March",
      bases: ['Runic Sabatons'],
      lines: ['Has no Sockets', 'Triggers Level 20 Summon Arbalists when Equipped', '25% increased Movement Speed'],
    },
    {
      name: 'Skin of the Lords',
      bases: ['Simple Robe'],
      lines: [
        'Sockets cannot be modified',
        '+2 to Level of Socketed Gems',
        '100% increased Global Defences',
        'You can only Socket Corrupted Gems in this item',
      ],
    },
    {
      name: "Replica Dragonfang's Flight",
      bases: ['Onyx Amulet'],
      lines: [
        '+(5-10)% to all Elemental Resistances',
        '(5-10)% increased Reservation Efficiency of Skills',
        'Items and Gems have (5-10)% reduced Attribute Requirements',
      ],
    },
    {
      name: 'Pearl of Tsoatha',
      bases: ['Prismatic Ring'],
      lines: ['AllResistancesUniqueRing98', 'ElementalDamageUnique__5'],
    },
  ],
  poe2: [
    { name: 'Megalomaniac', bases: ['Diamond'] },
    { name: 'Heart of the Well', bases: ['Diamond'] },
    { name: 'From Nothing', bases: ['Diamond'] },
    { name: 'Prism of Belief', bases: ['Diamond'] },
    { name: 'Flesh Crucible', bases: ['Diamond'] },
    { name: 'Against the Darkness', bases: ['Time-Lost Diamond'] },
    { name: 'Grip of Kulemak', bases: ['Abyssal Signet'] },
    { name: 'Loreweave', bases: ['Ornate Ringmail'] },
  ],
}

const SHAKO = /^Socketed Gems are Supported by Level # |^\+# to all Attributes$/
const LEECH_STAYS = /^Life Leech effects are not removed when Unreserved Life is Filled/
const CRIT_BY_RESISTANCE = /^Critical Strike Chance is increased by Lightning Resistance$/
const PURE_TALENT = /^While your Passive Skill Tree connects to /
// Uniques with a long list of possible mods: the site texts say which
export const UNIQUE_TEXTS = {
  poe1: {
    Megalomaniac: /^1 Added Passive Skill is /,
    'Forbidden Shako': SHAKO,
    'Replica Forbidden Shako': SHAKO,
    'Forbidden Flame': /if you have the matching modifier on Forbidden Flesh$/,
    'Forbidden Flesh': /if you have the matching modifier on Forbidden Flame$/,
    'Impossible Escape': /^Passive Skills in Radius of .* can be Allocated/,
    'Replica Pure Talent': PURE_TALENT,
    'The Balance of Terror': /if you've cast .* in the past 10 seconds$/,
    "Replica Dragonfang's Flight": /^\+# to Level of all (?!.*(Skill|Support) Gems).* Gems$/,
    // Older wordings of a mod that no other unique has
    Impresence:
      /^(Vulnerability|Flammability|Frostbite|Conductivity|Despair) has #% reduced Reservation if Cast as an Aura$/,
    'Solstice Vigil': /^Temporal Chains has #% reduced Reservation if Cast as an Aura$/,
    "Death's Hand": /^Gain Unholy Might for 2 seconds on Critical Strike$/,
    "Ralakesh's Impatience": /^Minimum Endurance Charges equal to Maximum while stationary/,
    'Offering to the Serpent': LEECH_STAYS,
    'The Covetous Dark': LEECH_STAYS,
    'The Dark Seer': /^Enemies Blinded by you while you are Blinded have Malediction$/,
    'Ravenous Passion': /^Rage grants Cast Speed instead of Attack Speed$/,
    'Hand of the Fervent': /^Hits Overwhelm #% of Physical Damage Reduction while you have Sacrificial Zeal$/,
    'Voice of the Storm': CRIT_BY_RESISTANCE,
    'Choir of the Storm': CRIT_BY_RESISTANCE,
    "Meginord's Vise":
      /^Melee Strike Skills deal Splash Damage to surrounding targets, with #% reduced Area of Effect$/,
    'The Dancing Dervish': /^Manifest Dancing Dervish also manifests a copy of Dancing Dervish$/,
    Dawnstrider: /^(Buffs from Active Ancestor Totems Linger|Maximum 1 Buff from an Active Ancestor Totem) /,
    'Crown of Eyes': /^Attacks have 100% Arcane Might$/,
    'Pearl of Tsoatha': /^Skills (Socketed in your \w+|granted by your Passive Tree) are Supported by /,
    // Its other mods come from the unique's own lines. PoB has this one too (MalevolenceColdDamageOverTimeMultiplier), but
    // the game now words it "Damage over Time Multiplier".
    "Watcher's Eye": /^\+#% to Cold Damage over Time Multiplier while affected by Malevolence$/,
    // PoB lists these Foulborn mods for the Nightmares only. 14 listings of The Green Dream had its one, and 21 of 50 of
    // The Red Dream (2026-12-27). The Blue Dream's follows from those two.
    'The Red Dream': /^Fire Damage with Hits is Lucky if you've /,
    'The Green Dream': /^Cold Damage with Hits is Lucky if you've /,
    'The Blue Dream': /^Lightning Damage with Hits is Lucky if you've /,
  },
  poe2: {
    Megalomaniac: /^Allocates /,
    'From Nothing': /^Passives in Radius of .* can be Allocated/,
    // Its mod for the skill has neither a text nor the skill
    "The Master's Reach": /^Grants Skill: Level # Living Bomb$/,
    'Pillar of the Caged God': /^#% increased Attack Speed per 25 Dexterity$/,
    'Hand of Wisdom and Action': /^#% increased Attack Speed per 25 Dexterity$/,
  },
}

// Mod ids of uniques whose random mods the unique files leave out
export const UNIQUE_POOLS = {
  poe1: {
    // One spirit for each tribe. PoB has the ring with Akoya's
    'Honoured Alliance': { mods: /EmbraceOnKillUnique/, sections: ['explicit'] },
    // The support gems the ring has eaten
    ...Object.fromEntries(
      ['Guilt', 'Fear', 'Anguish', 'Regret', 'Nostalgia'].map((name) => [
        `Circle of ${name}`,
        { mods: /^HeraldBonusExtraMod/, sections: ['explicit'] },
      ]),
    ),
    'The Hungry Loop': { mods: /^HungryLoop/, sections: ['explicit'] },
    "Precursor's Emblem": { mods: /^ChargeBonus/, sections: ['explicit'] },
    'Bound By Destiny': {
      mods: /[246](Shaper|Elder|Crusader|Redeemer|Hunter|Warlord)ItemsUnique/,
      sections: ['explicit'],
    },
    "Vorana's March": { mods: /^SummonArbalist/, sections: ['explicit'] },
    'Skin of the Lords': { mods: /^Key[Ss]tone/, sections: ['explicit'] },
  },
  poe2: {
    // The ids below are the ones PoB builds these uniques from in Generated.lua
    'Heart of the Well': { mods: /^UniqueHeart(Prefix|Suffix)/, sections: ['desecrated', 'explicit'] },
    'Against the Darkness': { mods: /^UniqueJewelRadius(?!GrantStats|AllocatedNon)/, sections: ['explicit'] },
    'Prism of Belief': { mods: /^UniqueJewelSpecificSkillLevelBonus/, sections: ['explicit'] },
    // A price and a keystone
    'Flesh Crucible': { mods: /^UniqueVivisectionPrice|^UniqueRandomKeystoneFromTable/, sections: ['explicit'] },
    // PoB leaves the named mod out. It leaves out KurgalAbyssalWastingVolatility too, but that can be on no other unique.
    'Grip of Kulemak': {
      mods: /^PassageUnique(?!AmanamuReducedMovementPenalty)|^TokenOfPassageReduced/,
      sections: ['explicit'],
    },
    // Random mods of other uniques, and seven of its own
    Loreweave: {
      mods: /^UniqueLoreweave|^Unique(AddedPhysicalDamage1|IncreasedAccuracy1|IncreasedMana2|ItemFoundRarityIncrease6|AdditionalGemQuality1|IncreasedCastSpeed2|MaximumResistancesOverride1)BigRange$/,
      sections: ['explicit'],
    },
    Headhunter: { mods: /^HeadhunterCorruption/, sections: ['enchant'] },
    // "Desecration makes this item unstable": its desecrated mods change the conquered passives
    'Undying Hate': { mods: /^HistoricAbyssJewel/, sections: ['desecrated', 'explicit'] },
  },
}

// Uniques with random mods we have no list for: veiled mods of their own, or mods taken from other items.
// They get no data, so their list isn't filtered.
export const OPEN_UNIQUES = {
  // PoB doesn't have Angler's Plait
  poe1: ["Angler's Plait", 'Cane of Kulemak', 'Paradoxica', 'Replica Paradoxica', 'That Which Was Taken'],
  poe2: [],
}
// Has no mod the site can search, but can still be corrupted or enchanted
export const PLAIN_UNIQUES = ['Tabula Rasa']

/**
 * Mods of uniques that no unique in the data has: the unique maps and idols aren't in it. Their domain says what kind of
 * item it is, so every base of that kind gets them. The domain "item" is any gear, which says less.
 */
export const LOOSE_UNIQUES = {
  poe1: [
    ...['item', 'area', 'jewel', 'abyss_jewel', 'affliction_jewel', 'flask', 'map_relic', 'heist_npc', 'heist_trinket'],
    ...['templar_relic', 'sanctum_relic', 'tincture', 'brequel_graft'],
  ],
  poe2: ['item', 'area', 'misc', 'tablet', 'flask', 'sanctum_relic'],
}
/** Mods of the domain "item" whose ids name another kind of item. */
export const LOOSE_KINDS = {
  poe1: [{ mods: /^Map[A-Z]/, domain: 'area' }],
  poe2: [{ mods: /^Unique(Biome)?Tablet/, domain: 'tablet' }],
}
/**
 * Loose mods that go on one base and on no other. What other mods share with them stays where those put it.
 * On 2026-12-28 a search for any of 40 of the MapSupporter stats found over 10,000 Valdo Maps and no Map (Tier 16).
 */
export const LOOSE_BASES = { poe1: [{ mods: /^MapSupporter/, base: 'Valdo Map' }], poe2: [] }
/** The kinds of items that change an area: maps, tablets and idols. A loose mod can go on every base of its kind. */
export const MAP_DOMAINS = ['area', 'tablet', 'map_relic']
/** Game stats that only an area can have, also where the game keeps the mod among those of gear. */
export const MAP_STATS = /^(map_|display_cowards_trial_)/
/** Words in the id of a loose mod that name its item. "SwordBonus" doesn't: that is what the bonus is for. */
export const SLOT_WORDS = [
  [/UniqueRing/, ['Ring']],
  [/UniqueAmulet/, ['Amulet']],
  [/UniqueShield|DescentShield/, SHIELDS],
  // "Attacks with this Weapon deal Double Damage"
  [/WithWeaponUnique/, WEAPONS],
  [/^Jewel|Jewel$/, ['Jewel']],
  [/^Flask/, ['LifeFlask', 'ManaFlask', 'HybridFlask', 'UtilityFlask']],
]
// Invitations and logbooks share the domain of maps and have no uniques
export const LOOSE_AREA_CLASSES = MAPS

/** Site ids with the text of another one, or its plural, which is the one the game data leads to. Whatever has that has both. */
export const SECOND_IDS = {
  // "Grants Level # Lightning Warp Skill"
  'explicit.stat_243713911': 'explicit.effect_4211392390',
  // "Grants level # Affliction"
  'explicit.stat_3486646279': 'explicit.effect_459241192',
  // "Gain # Fragile Regrowth each second"
  'explicit.stat_3841984913': 'explicit.stat_1086623733',
  // PoE2: "Glancing Blows"
  'explicit.stat_3831171903|22': 'explicit.stat_4266776872',
  // PoE2 tablets: "Map contains an additional Strongbox". The site files TowerAdditionalStrongbox1 under the second.
  'explicit.stat_3040603554': 'explicit.stat_3240183538',
}

// Unique lines in Path of Building's older wording, and the site's wording
export const TEXT_ALIASES = [
  [/^This item can be anointed by Cassia$/, 'Can be Anointed'],
  [/Mine Laying Speed$/, 'Mine Throwing Speed'],
  [/^.*reduced Reflected Damage taken during Effect$/, 'Prevent +#% of Reflected Damage during Effect'],
  [/^(Trigger Socketed Spells when you Focus)(, with .*)?$/, '#% chance to $1, with a 0.25 second Cooldown'],
  [/Avoid Elemental Damage from Hits/, 'Avoid Damage of each Element from Hits'],
  [/increased Critical Strike Chance for Spells$/, 'increased Spell Critical Strike Chance'],
  [/(Ethereal Knives fires) \d+ additional Projectiles$/, '$1 an additional Projectile'],
  [/^Shock nearby Enemies for/, 'Shock Enemies within 3 metres for'],
  [/(non-Damaging Ailments) on Enemies$/, '$1'],
  [/^(Socketed Gems have .*) Mana (Reservation Efficiency)$/, '$1 $2'],
  [/(Life over 1 second) for each Spell you Cast$/, '$1 when you Cast a Spell'],
  [/for you and nearby Allies$/, 'for you and Allies within 5 metres'],
  [/^(Skills Fire \d+ additional) Projectiles (for 4 seconds after)$/, '$1 Projectile $2'],
  [/count as having double Power$/, 'have double Power'],
  [/^Grants Skill: (?!Level )/, 'Grants Skill: Level # '],
]
// A unique with this line can have every anointed notable
export const ANOINTABLE = /can be anointed/i
// PoE2 uniques whose sockets work as those of another item class, by a word in the mod id
export const SOCKETS_AS = /^LocalItemBenefitSocketableAsIf(Helmet|BodyArmour|Gloves|Boots|Shield)/
export const SOCKETS_AS_CLASS = {
  BodyArmour: 'Body Armour',
  Shield: 'TowerShield',
}

/**
 * Domains that belong to one kind of item. A mod there that nothing places goes on every item of that kind: it can't be
 * on another, and nothing says that it is gone. Its stats that one of these items has already stay there. Of `area`, the
 * kind is maps when its weights name some item. PoE1 jewels and flasks are not in here: see UNPLACED_GONE.
 */
export const OWN_DOMAINS = {
  poe1: [
    ...['affliction_jewel', 'tincture', 'brequel_graft'],
    ...['area', 'deepwater_chart', 'leaguestone', 'map_relic', 'templar_relic', 'sanctum_relic'],
    ...['heist_npc', 'heist_area', 'heist_trinket', 'memory_lines'],
  ],
  poe2: ['area', 'tablet', 'misc', 'flask', 'sanctum_relic'],
}

/**
 * The kinds of item on which searches found no stat of the mods that nothing places. The attack speed, cast speed and
 * mana cost of flasks were not searched, so those mods stay open.
 */
const UNPLACED_GONE = ['jewel', 'abyss_jewel', 'flask'].map((domain) => ({
  why: `Nothing places it, and no ${domain.replace('_', ' ')} in Covens has a stat of such a mod (searched 2026-12-27)`,
  check: 'unplaced',
  domain,
  mods: /^(?!FlaskBuff(AttackSpeed|CastSpeed|ReducedManaCost)WhileHealing\d)/,
}))

/** Weights of 0 that say what a mod is not for: every mod of the syndicate and of fossils that is for gear has them. */
export const NOT_JEWELS = { domains: ['unveiled', 'delve'], tags: /^(abyss_)?jewel$/ }
const SAME_THERE = {
  why: 'All its weights are 0, and every item they name has its stats from another mod',
  check: 'sameThere',
}
const ENERGY_BLADE = {
  why: 'Mods of the weapon the skill Energy Blade makes. Its bases are tagged not_for_sale',
  mods: /^StormBlade/,
}
/**
 * Mods that exist in the data but that no current item can get. A family needs a reason that can be checked. A weight of 0
 * is not one, and neither is a mod that poedb.tw doesn't list: searches on the trade site found thousands of items with
 * such mods. `mods` matches ids, and `check` names a function in skipped.mjs that looks at the data.
 * skipped.mjs lists what is neither placed nor named here.
 */
export const RETIRED_FAMILIES = {
  poe1: [
    SAME_THERE,
    ...UNPLACED_GONE,
    {
      why: 'Inverted mods are on rings and amulets only (searched 2026-12-27), and nothing puts this one there',
      mods: MIRRORED.mods,
    },
    {
      why: 'Ward on a shield, helmet, gloves or boots, or the defences of all three attributes on gloves or boots: no base has the tags for it',
      mods: /^(LocalIncreasedWard(Percent)?|JunMasterVeiledLocalIncreasedDefencesAndLife(Med)?)\d*_*$/,
      check: 'noSuchBase',
    },
    { why: 'Crucible trees and Scourge mods, as RETIRED_SECTIONS says', type: OWN_SECTION },
    {
      why: 'Mods of the Vaal side areas themselves. Their tag, secret_area, is on no item',
      mods: /^(Map)?CorruptedSideArea/,
    },
    ENERGY_BLADE,
    { why: 'Bench mods that are not among the bench options, which list all it can craft', domain: 'crafted' },
    { why: 'Essence mods that no essence has', check: 'essenceOnly' },
    {
      why: 'Sold by the Forsaken Masters, whose names they carry (Tora, Vagan, Vorici). They left the game in 3.5',
      mods: /MasterVendor/,
    },
    { why: 'Its two stats are hidden ones (map_hidden_*)', mods: /^ImplicitSupporterHidden$/ },
    {
      why: "Implicits of old bases. base_items lists every base's implicits and has none of these",
      mods: /Implicit(JetRing|WandAtlas|MarakethClaw|[ER])\d*_*$/,
    },
  ],
  poe2: [
    SAME_THERE,
    ENERGY_BLADE,
    { why: 'PoE1 bench mods. PoE2 has no crafting bench', domain: 'crafted' },
    {
      why: "PoE1 essence mods. Path of Building's list of the PoE2 essences has none of these",
      mods: /Essence\d*_*$/,
      domain: 'item',
      type: AFFIX,
    },
    { why: 'Mods of the PoE1 masters and its Warbands league', mods: /MasterVendor|Warbands$/ },
    {
      why: "Implicits of old bases. base_items lists every base's implicits and has none of these",
      mods: /^(BodyArmour|Bow|Mace|Quiver|Ring|Sword)Implicit|Implicit(Quiver|MarakethRapier)/,
    },
  ],
}
// Domains whose mods are never on an item with a trade category: monsters, areas and the like. They say nothing of a stat,
// because the site only has a stat when some item had it. A domain that is new to the data is not in here, so its mods are
// listed as skipped.
export const NOT_ITEMS = {
  poe1: [
    ...['monster', 'necropolis_monster', 'chest', 'delve_area', 'primordial_altar', 'deepwater_border'],
    ...['expedition_relic', 'synthesis_a', 'synthesis_bonus', 'synthesis_globals'],
  ],
  poe2: [
    ...['monster', 'chest', 'strongbox', 'heist_area', 'delve_area', 'atlas', 'map_device', 'expedition_relic'],
    // Prospero's Coins and PoE1's heist gear
    ...['assassin_coin', 'heist_npc'],
  ],
}
/** Domains of things that left the game, or that a search showed to be on no item. */
export const GONE_DOMAINS = {
  poe1: {
    watchstone: 'Watchstones left the game in 3.17',
    sentinel: 'Sentinels left the game in 3.19',
    affliction_charm: 'The charms of the Affliction league left the game in 3.24',
    crucible_remnant: 'The remnants of the Crucible league left the game in 3.22',
    atlas: 'Atlas passives and sextants. No item in Covens has one of their enchantments (searched 2026-12-27)',
  },
  poe2: {},
}

/**
 * Sections with one known source. `takes` tells whether a mod can come from it, so a stat of other mods alone is not on
 * a current item there.
 */
export const CLOSED_SECTIONS = {
  poe1: {
    fractured: {
      why: 'Only a prefix or suffix can be fractured, and none that rolls has it',
      takes: ({ generation_type: type }) => AFFIX.test(type),
    },
    crafted: {
      why: 'The crafting bench does not offer it',
      takes: ({ domain }) => domain === 'crafted',
    },
  },
  poe2: {
    // All 319 augments of the game have their lines in the data, and poe2db.tw has no other (compared 2026-12-27)
    rune: { why: 'No rune, soul core, idol or eye has it', takes: () => false },
    fractured: {
      why: 'Only a prefix or suffix can be fractured, and none that rolls has it',
      takes: ({ generation_type: type }) => AFFIX.test(type),
    },
  },
}

/**
 * What a stat belongs to when it isn't an item with a trade category. `mods` matches mod ids. `text` matches the site's
 * text of a stat that no mod in the data has, in these `sections` or in all of them.
 */
export const OTHER_THINGS = {
  poe1: [
    { why: 'Mods of watchstones, which left the game in 3.17', mods: /^UniqueWatchstone/ },
    {
      why: 'Sextant mods. Sextants left the game in 3.24, and the site lists none of the items that carried their mods',
      sections: ['enchant'],
      text: /Sextant Uses$|Metamorphs|^Players .* for each Poison on them$|additional packs of Poisonous Monsters$|^Plants Harvested in Area /,
    },
  ],
  poe2: [],
}

/** Stats that no mod in the data has, or only Crucible and Scourge mods, by their text, which nothing current makes. */
export const RETIRED_TEXTS = {
  poe1: [
    {
      why: 'Since 3.16 the game says "Reservation Efficiency". Only Crucible mods still have less, more or reduced Reservation',
      text: /has #?\d*% (reduced|more|less) (Mana )?Reservation$|^#% increased (Mana )?Reservation of |have #% reduced Mana Reservation$/,
    },
    {
      why: 'Labyrinth enchantments for one skill, in older words or for skills that changed. See RETIRED_MODS',
      sections: ['enchant'],
      text: /Abyssal Cry|Immortal Call|Charged Slam|(Freeze|Fire Nova) Mine|(Enduring|Rallying) Cry|Fire Nova Cast|Ice Shot|(Flamethrower|Lightning Spire) Trap|Blast Rain|Spirit Offering|Burning Arrow|Holy Sweep|^Desecrate|Molten Shell/,
    },
  ],
  poe2: [],
}
