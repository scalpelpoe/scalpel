import type { TierDataset } from '@shared/data/tiers/types'
import { getPoeVersion } from '@main/game-state'
import { isLowPriority } from './classification'
import { ARMOUR_CLASSES, WEAPON_CLASSES } from './item-classes'

/** What a fractured mod does for the price:
 *  - `worth`: buyers pay for this exact mod being locked in, so search it as fractured.
 *  - `ordinary`: the mod may matter, the fracture doesn't. Judge it like any other roll.
 *  - `junk`: nobody buys the item for this mod. */
export type FractureWorth = 'worth' | 'ordinary' | 'junk'

const POE1_GEAR = new Set([...WEAPON_CLASSES, ...ARMOUR_CLASSES, 'Rings', 'Amulets', 'Belts', 'Quivers'])

/** Whether we pick which fractures to search on this item. Everywhere else they all are: magic items
 *  are crafting bases, and PoE1 jewels sell on too many different mods to judge. */
export function picksFractures(item: { rarity: string; itemClass: string }): boolean {
  return item.rarity === 'Rare' && (getPoeVersion() === 2 || POE1_GEAR.has(item.itemClass))
}

/** Below this tier the mod is replaceable by crafting, so locking it in adds nothing. */
export const LOWEST_TIER_WORTH = 2

const RARITY = /increased Rarity of Items found/i

/** A roll at the start of the line. Anchoring there leaves out mods that affect someone else,
 *  like "Allies in your Presence have 10% increased Attack Speed". */
export const roll = (rest: string): RegExp => new RegExp(`^[+]?[\\d.]+${rest}$`, 'i')

/** Chase affixes, by the wording the clipboard prints. Lines of a hybrid mod are judged one by one. */
const CHASE_MODS = [
  // Offence. The same lines cover weapons, gloves, quivers and jewellery.
  roll('% increased Physical Damage'),
  /^Adds .+ to .+ (?:Physical|Fire|Cold|Lightning|Chaos) Damage(?: to Attacks)?$/i,
  roll('% increased (?:Attack|Cast|Skill) Speed'),
  roll('% increased Critical Hit Chance(?: for (?:Attacks|Spells))?'),
  roll('% (?:to|increased) Critical (?:Spell )?Damage Bonus(?: for Attack Damage)?'),
  roll(' to Level of all .*Skills'),
  roll('% (?:increased|more) Spell Damage'),
  /^Gain [\d.]+% of Damage as Extra .+ Damage$/i,
  roll('% increased Elemental Damage with Attacks'),
  /additional (?:Arrows?|Projectiles?|bolts?)$/i,
  // Defence.
  roll(' to maximum Life'),
  roll(' to (?:Armour|Evasion Rating|maximum Energy Shield)'),
  roll('% increased maximum (?:Life|Mana|Energy Shield)'),
  roll('(?: to|% increased) Spirit'),
  roll(
    '% increased (?:Armour|Evasion Rating|Energy Shield|Armour and Evasion|Armour and Energy Shield|Evasion and Energy Shield|Armour, Evasion and Energy Shield)',
  ),
  roll('% to (?:all )?Maximum .*Resistances?'),
  // Utility.
  roll('% increased Movement Speed'),
  roll(' to all Attributes'),
]

/** Sought after on armour and jewellery, filler on a weapon. */
const CHASE_MODS_OFF_WEAPONS = [
  roll('% to (?:(?:Fire|Cold|Lightning|Chaos) Resistance|all Elemental Resistances)'),
  RARITY,
]

const JUNK_MODS = [
  /reduced (?:Ignite|Chill|Freeze|Shock|Poison) Duration on you$/i,
  /reduced Duration of Bleeding on You$/i,
  /per enemy killed$/i,
  /gained when you Block$/i,
  /to Stun Threshold$/i,
  /increased (?:Stun|Freeze) Threshold$/i,
]

const NUMBER = /\d+(?:\.\d+)?/g

/** Whether a line of an item could be a roll of this mod, by its wording and ranges. */
export function rollFits(modText: string, line: string): boolean {
  const values = (line.match(NUMBER) ?? []).map(Number)
  const shape = line.replace(NUMBER, '#').toLowerCase()
  return modText.split('\n').some((modLine) => {
    const ranges: Array<[number, number]> = []
    // "+(60-69) to maximum [Life|Life]" -> "+# to maximum life"
    const template = modLine
      .replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1')
      .replace(/\((\d[\d.]*)-(\d[\d.]*)\)|\d+(?:\.\d+)?/g, (whole, a?: string, b?: string) => {
        const [from, to] = [Number(a ?? whole), Number(b ?? whole)]
        ranges.push([Math.min(from, to), Math.max(from, to)])
        return '#'
      })
    return template.toLowerCase() === shape && ranges.every(([lo, hi], i) => values[i] >= lo && values[i] <= hi)
  })
}

/** The worst tier a roll could be on this base, for copies that don't say (chat links, or without
 *  advanced mod descriptions). Tiers overlap, and hybrids share lines with plain mods, so taking
 *  the worst keeps a poor roll from passing as a good one. Undefined when nothing fits. */
export function worstPossibleTier(text: string, baseType: string, data: TierDataset | null): number | undefined {
  const pool = data?.pools[data.bases[baseType]]
  if (!data || !pool) return undefined
  let worst: number | undefined
  for (const tiers of Object.values(pool)) {
    tiers.forEach((modIndex, i) => {
      if (rollFits(data.mods[modIndex].t, text)) worst = Math.max(worst ?? 0, tiers.length - i)
    })
  }
  return worst
}

export function judgeFracture(mod: { text: string; isWeapon: boolean; tier: number | undefined }): FractureWorth {
  const { text, isWeapon, tier } = mod
  if (JUNK_MODS.some((p) => p.test(text)) || (isLowPriority(text) && !RARITY.test(text))) return 'junk'
  if (tier == null || tier > LOWEST_TIER_WORTH) return 'ordinary'
  const chase = isWeapon ? CHASE_MODS : [...CHASE_MODS, ...CHASE_MODS_OFF_WEAPONS]
  return chase.some((p) => p.test(text)) ? 'worth' : 'ordinary'
}
