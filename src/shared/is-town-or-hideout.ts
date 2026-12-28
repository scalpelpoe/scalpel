/** Per-version town rules, checked against real Client.txt files. Act towns
 *  end in `_town`, so a rule covers acts we haven't seen; towns with other
 *  names are listed. An unlisted one safe-fails to "real zone" (toggle stays
 *  visible). Casing varies in the log (`G4_town`, `P1_Town`). */

// 1_1_town, 2_6_town, 2_11_endgame_town. `3_town` was never seen in a log.
const POE1_TOWN_PATTERN = /^\d+_(?:\w+_)?town$/i
const POE1_NAMED_TOWNS: ReadonlySet<string> = new Set([
  'EpilogueTown',
  'KalguuranSettlersLeague', // Kingsmarch
])

// G1_town (acts), P1_Town (interludes), G_Endgame_Town, C_G1_town (cruel).
const POE2_TOWN_PATTERN = /^(?:C_)?[GP]\d*_(?:\w+_)?town$/i

const HIDEOUT_PATTERN = /hideout/i

/** True for any area where items don't drop (towns or hideouts). Consumers
 *  use this to decide whether to suppress zone-level overrides or hide
 *  zone-related UI. */
export function isTownOrHideout(areaCode: string, version: 1 | 2): boolean {
  if (HIDEOUT_PATTERN.test(areaCode)) return true
  if (version === 2) return POE2_TOWN_PATTERN.test(areaCode)
  return POE1_TOWN_PATTERN.test(areaCode) || POE1_NAMED_TOWNS.has(areaCode)
}
