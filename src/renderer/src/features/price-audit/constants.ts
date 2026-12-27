import { iconMap, divCardArtMap } from '../../shared/constants'
// Mirror icon is a module-load-time constant so we pull it straight from the
// PoE1 sheet rather than through iconMap (which isn't populated until
// initIconMap fires at runtime). PoE2 has a Mirror of Kalandra too and
// reuses art close enough that the PoE1 asset is fine for both games.
import itemIcons from '@scalpel/item-data/poe1.json'
import { formatDust, formatPrice } from '../../shared/utils'
import dustValues from '@shared/data/economy/dust-values.json'
import baseToUniques from '@shared/data/items/unique-info.json'

export { iconMap, divCardArtMap }
export { formatDust, formatPrice }

// Build dust-by-base map: max dust value per base type
const _dustMap = dustValues as Record<string, number>
const _baseToUniques = baseToUniques as Record<string, string[]>
const _uniqueToBase: Record<string, string> = {}
for (const [base, uniques] of Object.entries(_baseToUniques)) {
  for (const name of uniques) _uniqueToBase[name] = base
}
export const dustBaseMap: Record<string, number> = {}
for (const [name, val] of Object.entries(_dustMap)) {
  const base = _uniqueToBase[name]
  if (!base) continue
  if (!dustBaseMap[base] || val > dustBaseMap[base]) dustBaseMap[base] = val
}

export const mirrorIcon = (itemIcons as Record<string, string>)['Mirror of Kalandra']

export interface AuditItem {
  name: string
  chaosValue: number | null
  divineValue?: number
  dustValue: number | null
  iconUrl: string | null
}

export function calcMaxDust(baseType: string): number | null {
  const baseDust = dustBaseMap[baseType]
  if (!baseDust) return null
  // ilvl 84, 0 quality, 0 influence for max base dust
  return Math.floor(baseDust * 125 * 20 + 1e-6)
}

/** Turn a raw tier slug into readable text.
 *
 *  FilterBlade's PoE1 filters number their tiers (`t1`, `t2top`), but PoE2 filters
 *  name them (`ring_light`, `exoticheistbases`). Without humanising the fallback
 *  those slugs leak into user-facing copy verbatim -- e.g. "moving it to tier:
 *  ring_light". */
export function formatTierLabel(tier: string): string {
  if (tier === 'exhide') return 'Hidden'
  if (tier === 'restex') return 'Rest'
  const m = tier.match(/^t(\d+)(.*)/)
  if (m) return `T${m[1]}${m[2] ? ` ${humanizeTier(m[2])}` : ''}`
  return humanizeTier(tier)
}

/** Split a slug on separators and title-case it. Run-on slugs with no separator
 *  (`exoticheistbases`) cannot be split, but title-casing still stops them
 *  reading as raw identifiers. */
function humanizeTier(slug: string): string {
  return slug
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

/** A split value in the currency the number reads best in: mirror, divine, or the
 *  game's baseline (chaos in PoE1, exalted in PoE2). */
export function formatThreshold(
  value: number,
  divineRate: number,
  mirrorRate: number,
  baseline: string,
): { text: string; currency: string } {
  const read = (n: number): string => String(Number(n.toFixed(n >= 10 ? 0 : n >= 1 ? 1 : 2)))
  if (mirrorRate > 0 && value >= mirrorRate) return { text: read(value / mirrorRate), currency: 'mirror' }
  if (divineRate > 0 && value >= divineRate) return { text: read(value / divineRate), currency: 'divine' }
  return { text: read(value), currency: baseline }
}
