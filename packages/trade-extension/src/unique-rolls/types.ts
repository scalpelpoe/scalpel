/** Shape of unique-rolls-poe1.json and unique-rolls-poe2.json. scripts/mod-pools/unique-rolls.mjs makes them. */

export const UNIQUE_ROLLS_SCHEMA = 1

/** [min, max, decimals], as the site's boxes take them. Without the last one for whole numbers. */
export type PackedRoll = [number, number] | [number, number, number]

export interface UniqueRolls {
  schemaVersion: number
  /** Site stat ids. */
  stats: string[]
  /** Unique name -> index in `stats` -> how far it rolls. Only stats that roll. */
  uniques: Record<string, Record<string, PackedRoll>>
}
