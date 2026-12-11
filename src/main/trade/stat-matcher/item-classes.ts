// ─── Item Class to Trade Category ─────────────────────────────────────────────

export const ITEM_CLASS_TO_CATEGORY: Record<string, string> = {
  // Shared between PoE1 and PoE2 (clipboard plural form -> trade `category` id).
  Rings: 'accessory.ring',
  Amulets: 'accessory.amulet',
  Belts: 'accessory.belt',
  Helmets: 'armour.helmet',
  'Body Armours': 'armour.chest',
  Gloves: 'armour.gloves',
  Boots: 'armour.boots',
  Shields: 'armour.shield',
  Quivers: 'armour.quiver',
  Bows: 'weapon.bow',
  Claws: 'weapon.claw',
  Daggers: 'weapon.dagger',
  'One Hand Axes': 'weapon.oneaxe',
  'One Hand Maces': 'weapon.onemace',
  'One Hand Swords': 'weapon.onesword',
  Sceptres: 'weapon.sceptre',
  Staves: 'weapon.staff',
  'Thrusting One Hand Swords': 'weapon.onesword',
  'Two Hand Axes': 'weapon.twoaxe',
  'Two Hand Maces': 'weapon.twomace',
  'Two Hand Swords': 'weapon.twosword',
  Wands: 'weapon.wand',
  Warstaves: 'weapon.warstaff',
  'Rune Daggers': 'weapon.runedagger',
  Jewels: 'jewel',
  // PoE1 abyss jewels (Murderous/Hypnotic/etc. Eye) — separate clipboard class
  // from regular Jewels. Without this entry they aren't treated as equipment, so
  // misc chips like Corrupted never appear on uncorrupted eyes.
  'Abyss Jewels': 'jewel.abyss',
  // No modern clipboard says bare "Flasks" -- BOTH games split the family on the
  // "Item Class:" line: PoE1 into Life/Mana/Hybrid/Utility, PoE2 into Life/Mana.
  // The bare key stays for older fixtures and synthetic callers. #575 mapped
  // Life/Mana believing the split was PoE2-only, which left PoE1 utility flasks
  // without the equipment misc chips (Corrupted defaulting to its own state).
  Flasks: 'flask',
  'Life Flasks': 'flask',
  'Mana Flasks': 'flask',
  'Hybrid Flasks': 'flask',
  'Utility Flasks': 'flask',
  // PoE2 files charms under the flask family; there is no azmeri.* category in
  // either game's published filter list, and an unpublished category is worse
  // than none -- trade.ts drops the query.type fallback as soon as it has one.
  Charms: 'flask.charm',
  // PoE1 craftables that share the Abyss-Jewel failure mode if omitted: no
  // Corrupted/Mirrored ternary chips and trade falls back to bare base-type.
  Tinctures: 'tincture',
  Trinkets: 'accessory.trinket',
  'Heist Brooches': 'heistequipment.heistreward',
  'Heist Cloaks': 'heistequipment.heistutility',
  'Heist Tools': 'heistequipment.heisttool',
  // Clipboard emits both "Contracts"/"Blueprints" and the Heist-prefixed forms.
  Contracts: 'heistmission.contract',
  Blueprints: 'heistmission.blueprint',
  'Heist Contracts': 'heistmission.contract',
  'Heist Blueprints': 'heistmission.blueprint',
  // PoE2-only classes that have live listings. Keeping them in the same map
  // is safe -- no key collides with PoE1, and stat-matcher / trade.ts both
  // look up by the exact class name the clipboard reports. Without these
  // entries the trade router falls back to `query.type = baseType`, which
  // constrains the search to one base type when the user wants the whole
  // class. Daggers and 1H/2H Swords (shared keys above) went live in PoE2 1.0.
  Bucklers: 'armour.buckler',
  // PoE2 1.0 split Shields into three item classes. Trade kept one category
  // for all of them, so each maps to armour.shield (bare "Shields" above still
  // covers pre-1.0 copies).
  'Tower Shields': 'armour.shield',
  'Crest Shields': 'armour.shield',
  Targes: 'armour.shield',
  // PoE2 1.0 Shadow weapon class (two-handed, thrown).
  Traps: 'weapon.trap',
  Crossbows: 'weapon.crossbow',
  Spears: 'weapon.spear',
  Foci: 'armour.focus',
  'Fishing Rods': 'weapon.rod',
  Talismans: 'weapon.talisman',
  // PoE2 clipboard reports "Quarterstaves" where PoE1 reports "Warstaves";
  // both map to the same trade category.
  Quarterstaves: 'weapon.warstaff',
  // PoE2 Trial-of-the-Sekhemas relics. Their affixes live under the trade API's
  // sanctum.* stat family (see the relic producer), not explicit.*.
  Relics: 'sanctum.relic',
  // PoE2 precursor tablets. Affixes are explicit map mods but the clipboard
  // phrases them differently than the trade stat text (see the tablet producer).
  Tablet: 'map.tablet',
  // PoE2 waystones (the maps of PoE2). Property block (tier/rarity/packsize/...)
  // searches via map_filters; monster affixes via the normal explicit matcher.
  Waystones: 'map.waystone',
  // PoE1 charts (Allflame league). Routing through the category leaves
  // query.type unset so the zone chip can pin it to the discriminator form;
  // without this entry the generic branch would hard-set query.type to the
  // base type and the zone could not override it cleanly.
  Chart: 'chart',
}

/** Every "Item Class:" spelling the flask family shows up under (bare "Flasks"
 *  included for legacy callers). Flask bases are price-defining -- a Granite and
 *  a Quicksilver with the same suffix are different markets -- so the basetype
 *  chip defaults on for these classes (see buildBaseTypeFilter), keeping the
 *  category search base-pinned. */
export const FLASK_CLASSES = new Set(['Flasks', 'Life Flasks', 'Mana Flasks', 'Hybrid Flasks', 'Utility Flasks'])

// ─── Item Class to Trade-Stat Qualifier ───────────────────────────────────────

// Item class -> the trailing trade-stat qualifier its mods should prefer. The trade
// API tags otherwise-identical display text (e.g. "#% increased Duration") with
// "(Charm)"/"(Flask)"/"(Jewel)" to disambiguate; the clipboard carries only the bare
// text, so we tell the matcher which qualified variant to pick (issue #397).
export const QUALIFIER_BY_ITEM_CLASS: Record<string, string> = {
  Charms: 'Charm',
  // Both games split the flask family on the "Item Class:" line (PoE1 into
  // Life/Mana/Hybrid/Utility, PoE2 into Life/Mana; bare "Flasks" never appears
  // in a modern copy), so every spelling must point at the "(Flask)" qualifier
  // (issue #466).
  Flasks: 'Flask',
  'Life Flasks': 'Flask',
  'Mana Flasks': 'Flask',
  'Hybrid Flasks': 'Flask',
  'Utility Flasks': 'Flask',
  Jewels: 'Jewel',
  'Abyss Jewels': 'Jewel',
  // PoE1 staff-block twin is tagged "(Staves)" on the trade API; prefer it for
  // staves so unique staff searches don't land on the untagged jewel id.
  Staves: 'Staves',
  Warstaves: 'Staves',
  // A corrupted shield's "+#% Chance to Block" implicit is published only as
  // "+#% Chance to Block (Shields)" -- unlike the staff block implicit there is
  // no unqualified twin for the explicit-stat fallback to land on, so without
  // this the row is dropped entirely.
  Shields: 'Shields',
}

const ARMOUR_CLASSES = new Set([
  'Helmets',
  'Body Armours',
  'Gloves',
  'Boots',
  'Shields',
  // PoE2 offhand/armour classes that roll local block / energy-shield mods
  'Bucklers',
  'Foci',
  // PoE2 1.0 shield split
  'Tower Shields',
  'Crest Shields',
  'Targes',
])
// Item classes that have local weapon mods
const WEAPON_CLASSES = new Set([
  'Bows',
  'Claws',
  'Crossbows',
  'Daggers',
  'Fishing Rods',
  'One Hand Axes',
  'One Hand Maces',
  'One Hand Swords',
  'Quarterstaves',
  'Rune Daggers',
  'Sceptres',
  'Spears',
  'Staves',
  'Talismans',
  'Thrusting One Hand Swords',
  'Traps',
  'Two Hand Axes',
  'Two Hand Maces',
  'Two Hand Swords',
  'Wands',
  'Warstaves',
])

export { ARMOUR_CLASSES, WEAPON_CLASSES }
