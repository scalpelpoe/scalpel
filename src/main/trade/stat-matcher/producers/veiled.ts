import type { StatFilter } from '../../trade'
import type { ItemInfo } from '../context'

// Unrevealed Betrayal veiled affixes (#693). A veiled Cinderswallow Urn or Paradoxica
// prices differently from a revealed one, so an item carrying a "Veiled Prefix" /
// "Veiled Suffix" line gets a Yes/No/Any chip, set to Yes, that the query sends as
// misc_filters.veiled.
export function buildVeiledFilters(itemInfo: ItemInfo | undefined): StatFilter[] {
  if (!itemInfo?.veiled) return []
  return [
    {
      id: 'misc.veiled',
      text: 'Veiled',
      value: null,
      min: null,
      max: null,
      enabled: false,
      chipState: 'yes',
      type: 'misc',
    },
  ]
}
