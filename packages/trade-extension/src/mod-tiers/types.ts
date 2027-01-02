/** Shape of mod-tiers-poe1.json and mod-tiers-poe2.json. scripts/mod-pools/tiers.mjs makes them. */

export const MOD_TIERS_SCHEMA = 1

/** [tier number, affix name, item level, min, max, text for the list], best first. */
export type PackedTier = [number, string, number, number, number, string]

export interface PackedLadder {
  affix: 'p' | 's'
  /** The other stats of a hybrid, as the site words them. */
  with?: string
  /** "Shaper", "Delve" and the like. */
  source?: string
  tiers: PackedTier[]
}

export interface ModTiers {
  schemaVersion: number
  /** Site ids without their section. */
  stats: string[]
  ladders: PackedLadder[]
  /** Interned: index in `stats` -> indices in `ladders`, in the order to show. */
  sets: Array<Record<string, number[]>>
  /** Base name -> [leaf category, index in `sets`]. */
  bases: Record<string, [string | null, number]>
  /** As in ModPools. */
  categories: Record<string, { label: string; leaves: string[] }>
  /** Missing in files from before 2027. */
  affixes?: PackedAffixes
}

/** Also has the stats without tiers. */
export interface PackedAffixes {
  /** Site ids without their section. */
  stats: string[]
  /** Leaf category -> the stats that its prefixes and its suffixes give, as indices in `stats`. */
  byLeaf: Record<string, { p: number[]; s: number[] }>
}
