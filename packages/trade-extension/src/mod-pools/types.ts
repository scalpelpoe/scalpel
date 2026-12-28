/** Shape of data/mod-pools-poe1.json and mod-pools-poe2.json. scripts/mod-pools/pack.mjs writes them. */

export const MOD_POOLS_SCHEMA = 1

export interface ModPools {
  schemaVersion: number
  /** Every site stat id the build knows, sorted. Sets below hold indices into this. */
  ids: string[]
  /** Stats the build could not place: always visible. */
  unexplained: number[]
  /** Interned sets: ascending, each number the distance from the one before. */
  sets: number[][]
  /**
   * Base name -> [leaf category, rollable set, set of its uniques]. One without a category never filters on its own,
   * only for a unique that also comes on a base with one.
   */
  bases: Record<string, [string | null, number, number]>
  /** Unique name -> base name -> set. */
  uniques: Record<string, Record<string, number>>
  /** Site category id -> its label and leaf categories ("weapon" has many, "jewel.base" has itself). */
  categories: Record<string, { label: string; leaves: string[] }>
  /** How many of `unexplained` are new since the snapshot, without the pseudo stats. */
  unmatched: number
}
