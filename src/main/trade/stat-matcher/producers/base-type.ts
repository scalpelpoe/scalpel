import { isClusterJewel, SKILL_GEM_CLASSES, splitRuneTier } from '@shared/poe-item'
import type { StatFilter } from '../../trade'
import { FLASK_CLASSES } from '../item-classes'

type BaseTypeItemInfo = {
  baseType: string
  rarity: string
  itemClass: string
  quality: number
}

/** The bare base name: no "Superior", map tier or Runeforged/Runemastered prefix. */
export function cleanBaseTypeName(baseType: string): string {
  const trimmed = baseType
    .replace(/^Superior\s+/i, '')
    .replace(/\s*\(Tier \d+\)/, '')
    .trim()
  return splitRuneTier(trimmed).bare
}

// baseType chip (misc.basetype). Returns empty array when no chip should emit.
export function buildBaseTypeFilter(itemInfo: BaseTypeItemInfo | undefined): StatFilter[] {
  if (!itemInfo) return []

  const isGemItem = SKILL_GEM_CLASSES.has(itemInfo.itemClass)
  // Waystones share one generic base ("Waystone"); only the tier differs, and that is
  // pinned by the map_tier filter. The chip would strip to "Waystone" and trade.ts would
  // send it as query.type -- not a valid trade2 waystone type -- breaking the map.waystone
  // category search. So no base-type chip for waystones (they search by category).
  if (!itemInfo.baseType || itemInfo.rarity === 'Unique' || isGemItem || itemInfo.itemClass === 'Waystones') return []

  // baseType is already cleaned by the clipboard parser (Superior stripped, magic affixes removed if base was recognized)
  // Special map types that have their own trade API type (not generic "Map")
  const specialMapTypes = new Set(['Nightmare Map', 'Valdo Map', 'Shaper Guardian Map', 'Vaal Temple Map'])
  const baseTypeCleaned = cleanBaseTypeName(itemInfo.baseType)
  const isSpecialMap = itemInfo.itemClass === 'Maps' && specialMapTypes.has(baseTypeCleaned)
  // Cluster jewels: Small/Medium/Large are price-disjoint, so an 8-passive
  // Large search shouldn't surface Mediums (or vice versa). Pin to the exact
  // base type via the misc.basetype chip the same way special maps do.
  const isCluster = isClusterJewel({ itemClass: itemInfo.itemClass, baseType: baseTypeCleaned })
  const isBaseItem = itemInfo.rarity === 'Normal' || itemInfo.rarity === 'Magic'
  const isOverqualitied = itemInfo.quality > 20
  // Non-unique precursor tablets price by their map mods, but the base type
  // (Breach / Delirium / Ritual / ... Tablet) is the primary market segment, so
  // default the chip on -- a mod search that isn't scoped to the tablet type
  // returns cross-type noise. Uniques already returned above (searched by name).
  const isTablet = itemInfo.itemClass === 'Tablet'
  // Charts price by zone, but the zone chip (misc.chart_zone) is a refinement of
  // the base -- with it switched off the user should land on "all Coral Forest
  // Charts", not "all charts". Same reasoning as tablets. When both chips are on
  // the zone wins: trade.ts overwrites query.type with the discriminator form.
  const isChart = itemInfo.itemClass === 'Chart'
  // Flasks price by base first: suffixes roll across the whole class, so a
  // category search without the base pin would comp a Granite against every
  // other flask with the same immunity suffix. Same reasoning as tablets.
  const isFlask = FLASK_CLASSES.has(itemInfo.itemClass)
  // The basetype chip always shows the BARE base ("Faithful Leggings"); the
  // separate misc.rune_base chip composes the "Runeforged"/"Runemastered" prefix
  // back on at query time. Rune bases default off like any other rare (category
  // search) -- the user pins the base + rune chips explicitly when narrowing.
  const baseTypeEnabled = isSpecialMap || isCluster || isTablet || isChart || isFlask || (isBaseItem && isOverqualitied)

  return [
    {
      id: 'misc.basetype',
      text: baseTypeCleaned,
      value: null,
      min: null,
      max: null,
      enabled: baseTypeEnabled,
      type: 'misc',
    },
  ]
}
