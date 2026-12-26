/**
 * Keywords that indicate a negative mod value is beneficial (more negative = better).
 * Mods matching these go in `max` in the trade query.
 * Everything else negative defaults to `min` (less negative = better).
 */
const BENEFICIAL_NEGATIVE_KEYWORDS = [
  /\bon you\b/i,
  /\bto you\b/i,
  /\byou take\b/i,
  /\bmana cost\b/i,
  /\battribute requirements\b/i,
  /\breflected\b/i,
  /\bcharges? per use\b/i,
  /\bcharges? used\b/i,
  /\benemy\b/i,
  /\benemies\b/i,
  // Precursor-tablet Ritual mods: paying less Tribute to reroll/defer Favours is good,
  // so a "reduced Tribute" cost roll is a beneficial negative (more reduction = better).
  // Scoped to "costs ... Tribute" so "grant reduced Tribute" (detrimental) is excluded.
  /\bcosts\b[^\n]*\btribute\b/i,
  // Precursor tablets: fog and Breaches that last longer. Trade words both as "faster".
  /^delirium fog\b[^\n]*\bdissipates\b[^\n]*\bslower\b/i,
  /^breaches\b[^\n]*\bopen and close\b[^\n]*\bslower\b/i,
  // Keeper of the Arc: "Take 40% less Damage from Hits". Multi-line, so any line may start it.
  /^take \d+(?:\.\d+)?% less\b/im,
]

/** "Lose N ..." is always a downside, even when it names an enemy: Cursecarver's
 *  "Lose 10 Life per enemy killed" would otherwise hit the enemy keyword above. */
const LOSE_MOD = /^lose \d/i

/** True when a negative roll of this mod is good for the player. */
export function isBeneficialNegativeMod(modText: string): boolean {
  return !LOSE_MOD.test(modText) && BENEFICIAL_NEGATIVE_KEYWORDS.some((p) => p.test(modText))
}
