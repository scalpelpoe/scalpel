import { regularRuneSockets } from '@shared/data/items/max-sockets'
import type { Enhancer } from '../content/enhancers'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import { addChips, createBadge, removeChips } from './row-ui'
import { addSkillSockets, removeSkillSockets } from './skill-sockets'

const ATTR = 'data-st-max-sockets'

/**
 * Better Trading's thresholds, verbatim: an item whose level is at most `ilvl` can have at most
 * `maxSockets`; above the last entry the cap is 6. Verified against poedb's item-socket table
 * (3 sockets from level 2, 4 from 25, 5 from 35, 6 from 50), which is the same rule.
 */
const THRESHOLDS = [
  { maxSockets: 2, ilvl: 1 },
  { maxSockets: 3, ilvl: 24 },
  { maxSockets: 4, ilvl: 34 },
  { maxSockets: 5, ilvl: 49 },
]

/** The most sockets a base class can ever have, by art folder (`Listing.item.category`). */
const CLASS_CAPS: Array<[prefix: string, cap: number]> = [
  ['Armours/BodyArmours', 6],
  ['Armours/Helmets', 4],
  ['Armours/Gloves', 4],
  ['Armours/Boots', 4],
  ['Armours/Shields', 3],
  ['Weapons/OneHandWeapons', 3],
  ['Weapons/TwoHandWeapons/FishingRods', 0],
  ['Weapons/TwoHandWeapons', 6],
]

/** Max sockets for a base class at an item level, or null when the class is not covered (or cannot be socketed). */
export function maxSocketsFor(category: string, ilvl: number): number | null {
  const cap = CLASS_CAPS.find(([p]) => category === p || category.startsWith(`${p}/`))?.[1]
  if (!cap) return null
  const byLevel = THRESHOLDS.find((x) => ilvl <= x.ilvl)?.maxSockets ?? 6
  return Math.min(cap, byLevel)
}

/**
 * PoE2 art folder -> one item class with that folder's rune socket cap (every base in a folder shares
 * one). Checked against RePoE's PoE2 base_items; FishingRods and Quivers have no sockets.
 */
const POE2_FOLDER_CLASS: Array<[prefix: string, itemClass: string]> = [
  ['Armours/BodyArmours', 'Body Armours'],
  ['Armours/Helmets', 'Helmets'],
  ['Armours/Gloves', 'Gloves'],
  ['Armours/Boots', 'Boots'],
  ['Armours/Shields', 'Shields'],
  ['Offhand/Shields', 'Shields'],
  ['Offhand/Foci', 'Foci'],
  ['Offhand/Talismans', 'Talismans'],
  ['Weapons/OneHandWeapons', 'One Hand Maces'],
  ['Weapons/TwoHandWeapons/FishingRods', ''],
  ['Weapons/TwoHandWeapons', 'Two Hand Maces'],
]

/** Regular rune socket max of a PoE2 item, by Scalpel's price-check table; 0 when it cannot be socketed. */
export function maxRuneSocketsFor(item: Pick<Listing['item'], 'name' | 'baseType' | 'category'>): number {
  const category = item.category ?? ''
  const itemClass = POE2_FOLDER_CLASS.find(([p]) => category === p || category.startsWith(`${p}/`))?.[1] ?? ''
  return regularRuneSockets({ itemClass, name: item.name, baseType: item.baseType })
}

export const maxSockets: Enhancer = {
  name: 'maxSockets',
  apply(row, listing, ctx) {
    removeChips(row, ATTR)
    addSkillSockets(row, listing, ctx)
    const { category, ilvl, socketCount: have, corrupted } = listing.item
    let max: number | null
    let title: string
    let full = false
    if (ctx.location.game === 'poe2') {
      // Always shown: most listed gear is already full, and the site gives no count of its own.
      max = maxRuneSocketsFor(listing.item)
      if (max === 0) return
      // A corrupted item cannot get the missing socket any more.
      const stuck = corrupted === true && have < max
      full = stuck || have >= max
      title = t(stuck ? 'max_sockets_title_corrupted' : 'max_sockets_title_poe2', { have, max })
    } else {
      if (!category || ilvl === null || have < 1) return
      // PoE1 uniques have fixed sockets.
      if (row.querySelector(ctx.selectors.uniqueItem)) return
      max = maxSocketsFor(category, ilvl)
      if (max === null || have >= max) return
      title = t('max_sockets_title', { ilvl, have, max })
    }
    const badge = createBadge(row.ownerDocument, t('max_sockets_badge', { have, max }), title)
    badge.toggleAttribute('data-room', !full)
    addChips(row, ctx, ATTR, [badge])
  },
  cleanup(row) {
    removeChips(row, ATTR)
    removeSkillSockets(row)
  },
}
