import type { ModSource } from '@shared/data/tiers/mod-sources'
import type { TierDataset } from '@shared/data/tiers/types'
import { type FractureWorth, LOWEST_TIER_WORTH, roll, rollFits } from './fracture-worth'

const JEWELLERY = ['Rings', 'Amulets', 'Belts']
const ARMOUR = ['Body Armours', 'Helmets', 'Gloves', 'Boots', 'Shields']

/** Chase affixes by the classes where buyers want them, by the wording the clipboard prints. */
const CHASE_MODS: Array<[classes: string[], mods: RegExp[]]> = [
  [
    [...ARMOUR, ...JEWELLERY],
    [
      roll(' to maximum (?:Life|Energy Shield)'),
      roll('% to (?:Chaos Resistance|all Elemental Resistances)'),
      roll('% increased Rarity of Items found'),
      roll('% to Item Rarity'),
      roll('% increased (?:Armour|Evasion Rating)'),
    ],
  ],
  [
    ARMOUR,
    [
      roll('% increased Energy Shield'),
      roll('% increased (?:Armour and Evasion|Armour and Energy Shield|Evasion and Energy Shield)'),
      roll('% chance to Suppress Spell Damage'),
    ],
  ],
  [['Helmets'], [roll(' to Level of all Minion Skill Gems')]],
  [['Gloves'], [roll('% increased Attack Speed')]],
  [['Boots'], [roll('% increased Movement Speed')]],
  [
    ['Shields'],
    [
      roll('% to (?:all )?maximum .*Resistances?'),
      roll('% Chance to Block Spell Damage'),
      roll('% increased Spell (?:Damage|Critical Strike Chance)'),
      roll(' to Level of all .*Spell Skill Gems'),
    ],
  ],
  [JEWELLERY, [roll(' to maximum Mana'), roll('% increased Elemental Damage with Attack(?: Skill)?s')]],
  [
    ['Amulets'],
    [
      roll(' to Level of all .*Skill Gems'),
      roll('% increased Global Critical Strike Chance'),
      roll('% to Global Critical Strike Multiplier'),
      roll('% to Damage over Time Multiplier'),
      roll('% increased maximum Energy Shield'),
      roll(' to all Attributes'),
    ],
  ],
  [['Belts'], [/^Flasks applied to you have [\d.]+% increased Effect$/i, roll('% increased Flask Charges gained')]],
  [
    ['Quivers'],
    [
      /^Bow Attacks fire (?:an|\d+) additional Arrows?$/i,
      roll('% increased Attack Speed'),
      roll('% to Critical Strike Multiplier with Bows'),
      roll('% to Damage over Time Multiplier(?: with Attack Skills)?'),
    ],
  ],
]

const CHASE_WEAPON_MODS = [
  roll('% increased Physical Damage'),
  /^Adds .+ to .+ (?:Physical|Fire|Cold|Lightning|Chaos) Damage(?: to Spells)?$/i,
  roll('% increased (?:Attack|Cast) Speed'),
  roll('% increased (?:Spell )?Critical Strike Chance'),
  roll('% to Global Critical Strike Multiplier'),
  roll('% increased Spell Damage'),
  roll('% to (?:(?:Physical|Fire|Cold|Chaos) )?Damage over Time Multiplier'),
  roll(' to Level of all .*Spell Skill Gems'),
  roll(' to Level of Socketed .*Gems'),
  /^Bow Attacks fire (?:an|\d+) additional Arrows?$/i,
]

/** The only hybrids bought for a line of theirs. Any other hybrid rolls its lines too low to matter,
 *  though it prints the same words and tier as the full mod. */
const CHASE_HYBRID_LINES = [roll('% increased (?:Physical|Spell) Damage')]

const LIGHT_RADIUS = /increased Light Radius$/i

const JUNK_MODS = [
  LIGHT_RADIUS,
  /reduced Attribute Requirements$/i,
  /increased Stun and Block Recovery$/i,
  /^Reflects .+ Physical Damage to Melee Attackers$/i,
  /per Enemy Killed$/i,
  /Life per Enemy Hit(?: with Attacks)?$/i,
  /increased Stun Duration on Enemies$/i,
  /reduced Enemy Stun Threshold$/i,
  /^Regenerate [\d.]+ Life per second$/i,
  /increased Mana Regeneration Rate$/i,
  /increased Flask (?:Life|Mana) Recovery rate$/i,
]

/** Nothing else puts these on an item, so a good one can't be crafted back. Essences have no source badge. */
const SPECIAL_SOURCES = new Set<ModSource>(['temple', 'delve'])
const ESSENCE_AFFIXES = new Set(['Essences', 'of the Essence'])

export function judgePoe1Fracture(mod: {
  text: string
  itemClass: string
  isWeapon: boolean
  tier: number | undefined
  /** Every line of the mod, when the copy groups them. */
  lines?: string[]
  affix?: string
  source?: ModSource
}): FractureWorth {
  const { text, itemClass, isWeapon, tier, lines = [text], affix, source } = mod
  if ((source && SPECIAL_SOURCES.has(source)) || (affix && ESSENCE_AFFIXES.has(affix))) return 'worth'
  if (JUNK_MODS.some((p) => p.test(text)) || lines.some((l) => LIGHT_RADIUS.test(l))) return 'junk'
  if (tier == null || tier > LOWEST_TIER_WORTH) return 'ordinary'
  if (lines.length > 1 && !CHASE_HYBRID_LINES.some((p) => p.test(text))) return 'ordinary'
  const chase = isWeapon ? CHASE_WEAPON_MODS : CHASE_MODS.flatMap(([on, mods]) => (on.includes(itemClass) ? mods : []))
  return chase.some((p) => p.test(text)) ? 'worth' : 'ordinary'
}

/** The tier of a mod among those this base can roll, from its affix name or else its roll. Rolls of
 *  different mods overlap, so without a name the worst fit counts. The pools also hold corruptions
 *  and event mods, which have no name or no weight and are not part of the ladder. */
export function baseTier(text: string, baseType: string, data: TierDataset | null, affix?: string): number | undefined {
  const index = data?.bases[baseType]
  if (!data || index === undefined) return undefined
  const weights = data.weights?.[index]
  let worst: number | undefined
  for (const [group, tiers] of Object.entries(data.pools[index] ?? {})) {
    const ladder = tiers.filter((mod, i) => data.mods[mod].n && weights?.[group]?.[i] !== 0)
    ladder.forEach((modIndex, i) => {
      const mod = data.mods[modIndex]
      if ((affix === undefined || mod.n === affix) && rollFits(mod.t, text)) {
        worst = Math.max(worst ?? 0, ladder.length - i)
      }
    })
  }
  return worst
}
