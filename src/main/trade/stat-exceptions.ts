// Remap stat IDs that our case-insensitive matcher picks incorrectly.
// The trade API has near-duplicate stats with different IDs that only differ
// by capitalization or minor wording. This file corrects the ones we get wrong.
//
// Format: wrong stat ID -> correct stat ID
// Add entries here as they're discovered.

export const STAT_ID_REMAPS: Record<string, string> = {
  // "Socketed Gems are Supported by Level # Chance To Bleed" (capital T) is the wrong variant.
  // The correct one is "supported" (lowercase s) -> stat_2178803872
  'explicit.stat_4197676934': 'explicit.stat_2178803872',
}

/** PoE1 "+#% Chance to Block Attack Damage while wielding a Staff":
 *  jewels → untagged explicit.stat_1778298516
 *  staves → explicit.stat_1001829678 "(Staves)"
 *  A blanket remap from jewels→staves broke Cobalt/Abyss jewel searches. Prefer the
 *  trade-stat `(Staves)` qualifier via QUALIFIER_BY_ITEM_CLASS, and pin here when the
 *  matcher still lands on the wrong twin (API order / missing qualifier). */
export const STAFF_BLOCK_ATTACK_STAT = {
  jewels: 'explicit.stat_1778298516',
  staves: 'explicit.stat_1001829678',
} as const

const STAFF_BLOCK_ATTACK_IDS = new Set<string>([STAFF_BLOCK_ATTACK_STAT.jewels, STAFF_BLOCK_ATTACK_STAT.staves])

/** PoE1 3.30 Viscera share implicit text with other items on twin ids, and the
 *  matcher keeps the catalog-first twin, so a search on the wrong one came back
 *  empty (#699: "+# to maximum Fortification" picked stat_335507772, the eldritch
 *  helmet id; every Viscera listing is on stat_2094299742). Four more texts are
 *  split inside Viscera itself: the unique Coven Queen's Crown indexes on one twin
 *  and every regular part on the other. Probed live on Covens, 2026-12-08, by
 *  searching each twin with the viscera category and with type "Coven Queen's
 *  Crown". Both tables map either twin to the one that population carries. */
const COVEN_QUEENS_CROWN = "Coven Queen's Crown"

const VISCERA_IMPLICIT_TWINS: Record<string, string> = {
  // +# to maximum Fortification (Searing Exarch's Descry)
  'implicit.stat_335507772': 'implicit.stat_2094299742',
  // #% more Maximum Lightning Damage (Greater Totemic Visage)
  'implicit.stat_440826461': 'implicit.stat_261712318',
  // #% more Maximum Life (Greater Warden's Arm)
  'implicit.stat_137377270': 'implicit.stat_1214601201',
  // #% more Maximum Physical Attack Damage (Greater Crustacean's Claw)
  'implicit.stat_2994988431': 'implicit.stat_3376335115',
  // #% more Damage against Undead Monsters (Noble's Head)
  'implicit.stat_1450081919': 'implicit.stat_2844915624',
}

const COVEN_QUEENS_CROWN_TWINS: Record<string, string> = {
  'implicit.stat_261712318': 'implicit.stat_440826461',
  'implicit.stat_1214601201': 'implicit.stat_137377270',
  'implicit.stat_3376335115': 'implicit.stat_2994988431',
  'implicit.stat_2844915624': 'implicit.stat_1450081919',
}

export function resolveVisceraImplicitStatId(
  statId: string,
  itemClass: string | undefined,
  baseType: string | undefined,
): string {
  if (itemClass !== 'Viscera') return statId
  const table = baseType === COVEN_QUEENS_CROWN ? COVEN_QUEENS_CROWN_TWINS : VISCERA_IMPLICIT_TWINS
  return table[statId] ?? statId
}

/** PoE2 1.0 added mods whose trade text is byte-identical to another stat's, split by
 *  item class. The matcher keeps the catalog-first id, so every other class searched
 *  an id its items never carry and came back empty. Probed live on Conquerors of
 *  Wraeclast, 2026-12-12, by searching each id per category. */
const POE2_CLASS_TWINS: Array<Record<string, string>> = [
  // #% more Spell Damage
  { Wands: 'explicit.stat_586295982', Foci: 'explicit.stat_3217704906', Staves: 'explicit.stat_2886964002' },
  // #% more Spell Fire Damage (Ashcaller / The Searing Touch)
  { Wands: 'explicit.stat_1727490735', Staves: 'explicit.stat_2819922232' },
]

/** Dusk Vigil is the one staff whose "more Spell Damage" sits on the wand id. */
const DUSK_VIGIL_SPELL_DAMAGE = { staves: 'explicit.stat_2886964002', own: 'explicit.stat_586295982' }

/** #% increased Critical Hit Chance: weapons only on one id, everything else on the other. */
const POE2_CRIT_CHANCE = { global: 'explicit.stat_587431675', weapon: 'explicit.stat_2375316951' }

/** Keystones trade2 lists twice under the same text. Flesh Crucible rolls its keystone as
 *  an option of one shared stat; every other item has the keystone's own stat. The catalog
 *  order of the two has changed before, so map both ways. Keystones missing here have one
 *  id. Probed 2027-01-02. */
const FLESH_CRUCIBLE = /^(?:Foulborn )?Flesh Crucible$/i
const KEYSTONE_TWINS = [
  { own: 'explicit.stat_2648570028', option: 'explicit.stat_3831171903|1' }, // Ancestral Bond
  { own: 'explicit.stat_1875158664', option: 'explicit.stat_3831171903|2' }, // Giant's Blood
  { own: 'explicit.stat_1683578560', option: 'explicit.stat_3831171903|3' }, // Unwavering Stance
  { own: 'explicit.stat_346029096', option: 'explicit.stat_3831171903|4' }, // Avatar of Fire
  { own: 'explicit.stat_2801937280', option: 'explicit.stat_3831171903|5' }, // Blood Magic
  { own: 'explicit.stat_98977150', option: 'explicit.stat_3831171903|7' }, // Pain Attunement
  { own: 'explicit.stat_2262736444', option: 'explicit.stat_3831171903|9' }, // Eldritch Battery
  { own: 'explicit.stat_3849554033', option: 'explicit.stat_3831171903|11' }, // Whispers of Doom
  { own: 'explicit.stat_2257118425', option: 'explicit.stat_3831171903|20' }, // Vaal Pact
  { own: 'explicit.stat_326965591', option: 'explicit.stat_3831171903|21' }, // Iron Reflexes
  { own: 'explicit.stat_4266776872', option: 'explicit.stat_3831171903|22' }, // Glancing Blows
  { own: 'explicit.stat_1315418254', option: 'explicit.stat_3831171903|33' }, // Zealot's Oath
]

/** PoE2 only: PoE1 reuses both crit ids for other stats. */
export function resolvePoe2ClassTwinStatId(
  statId: string,
  item: { itemClass?: string; name?: string } | undefined,
  isWeapon: boolean,
): string {
  if (statId === POE2_CRIT_CHANCE.global || statId === POE2_CRIT_CHANCE.weapon) {
    return isWeapon ? POE2_CRIT_CHANCE.weapon : POE2_CRIT_CHANCE.global
  }
  const keystone = KEYSTONE_TWINS.find((t) => t.own === statId || t.option === statId)
  if (keystone) return FLESH_CRUCIBLE.test(item?.name ?? '') ? keystone.option : keystone.own
  const twins = POE2_CLASS_TWINS.find((t) => Object.values(t).includes(statId))
  const resolved = twins?.[item?.itemClass ?? ''] ?? statId
  if (resolved === DUSK_VIGIL_SPELL_DAMAGE.staves && item?.name === 'Dusk Vigil') return DUSK_VIGIL_SPELL_DAMAGE.own
  return resolved
}

export function resolveStaffBlockAttackStatId(statId: string, itemClass: string | undefined): string {
  if (!STAFF_BLOCK_ATTACK_IDS.has(statId)) return statId
  const isJewel = itemClass === 'Jewels' || itemClass === 'Abyss Jewels'
  return isJewel ? STAFF_BLOCK_ATTACK_STAT.jewels : STAFF_BLOCK_ATTACK_STAT.staves
}
