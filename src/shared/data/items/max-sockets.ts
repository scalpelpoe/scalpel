/** Max-socket caps by PoE 1 item class. PoE caps are class-based, not inventory-cell
 *  based -- a 1H sword is 2x3=6 cells but caps at 3 sockets, a Thrusting 1H is
 *  1x4=4 cells and also caps at 3. RePoE doesn't expose this; values are the
 *  in-game caps. PoE1-only: PoE2 rune sockets have their own table below. */
export const MAX_SOCKETS_BY_CLASS_POE1: Record<string, number> = {
  // 1H weapons
  'One Hand Axes': 3,
  'One Hand Maces': 3,
  'One Hand Swords': 3,
  'Thrusting One Hand Swords': 3,
  'Rune Daggers': 3,
  Daggers: 3,
  Claws: 3,
  Wands: 3,
  Sceptres: 3,
  // 2H weapons
  'Two Hand Axes': 6,
  'Two Hand Maces': 6,
  'Two Hand Swords': 6,
  Bows: 6,
  Staves: 6,
  Warstaves: 6,
  'Fishing Rods': 4,
  // Armour
  'Body Armours': 6,
  Helmets: 4,
  Gloves: 4,
  Boots: 4,
  Shields: 3,
  // No sockets at all
  Quivers: 0,
  Belts: 0,
  Rings: 0,
  Amulets: 0,
  Flasks: 0,
  Jewels: 0,
  'Abyss Jewels': 0,
}

/** Rune sockets anyone can add to a PoE2 item of this class with Artificer's Orbs.
 *  Going past it takes luck (an "Exceptional" drop, a corruption). Classes missing here
 *  normally have no sockets. Both tables mirror EE2's getMaxSockets. */
const REGULAR_RUNE_SOCKETS_BY_CLASS_POE2: Record<string, number> = {
  // Two-handed weapons and body armour
  'Body Armours': 2,
  'Two Hand Axes': 2,
  'Two Hand Maces': 2,
  'Two Hand Swords': 2,
  Bows: 2,
  Crossbows: 2,
  Quarterstaves: 2,
  Staves: 2,
  Talismans: 2,
  Traps: 2,
  // One-handed weapons
  'One Hand Axes': 1,
  'One Hand Maces': 1,
  'One Hand Swords': 1,
  Claws: 1,
  Daggers: 1,
  Flails: 1,
  Sceptres: 1,
  Spears: 1,
  Wands: 1,
  // Offhands
  Bucklers: 1,
  'Crest Shields': 1,
  Foci: 1,
  Shields: 1,
  Targes: 1,
  'Tower Shields': 1,
  // Other armour
  Boots: 1,
  Gloves: 1,
  Helmets: 1,
}

/** Uniques and bases that always come with their own socket count. */
const REGULAR_RUNE_SOCKETS_BY_NAME_POE2: Record<string, number> = {
  // Uniques
  "Atziri's Splendour": 6,
  "Runeseeker's Call": 5,
  Greymake: 4,
  'Morior Invictus': 4,
  'The Bringer of Rain': 4,
  "Serle's Grit": 3,
  'Darkness Enthroned': 2,
  "Mahuxotl's Machination": 2,
  // Bases
  'Corona Amulet': 1,
  'Grasping Ring': 1,
  'Stalking Belt': 1,
}

/** The most rune sockets a PoE2 item has without anything special having happened to it. */
export function regularRuneSockets(item: { itemClass: string; name?: string; baseType?: string }): number {
  return (
    REGULAR_RUNE_SOCKETS_BY_NAME_POE2[item.name ?? ''] ??
    REGULAR_RUNE_SOCKETS_BY_NAME_POE2[item.baseType ?? ''] ??
    REGULAR_RUNE_SOCKETS_BY_CLASS_POE2[item.itemClass] ??
    0
  )
}
