/** Faithful port of poe2.re's vendor regex builder (src/pages/vendor/VendorResult.ts).
 *  Mirrors its output bug-for-bug; see vendor-engine.test.ts for the parity check.
 *  Quirks preserved deliberately: all-3 rarities drop their term; movement-speed
 *  tiers group by zero/five ending; `[move0, move5].join('')` relies on Array.toString for the single-tier case. */

import type { VendorSettings } from '@shared/data/regex/vendor-toggles'
import type { RegexLanguage } from '@shared/data/regex/regex-language'
import { POE2_CLIENT_TOKENS, type Poe2ClientTokens } from '@shared/data/regex/poe2-client-tokens'
export type { VendorSettings } from '@shared/data/regex/vendor-toggles'

export function buildVendorRegex(s: VendorSettings, lang: RegexLanguage = 'en'): string {
  const { vendor: t, rarity } = POE2_CLIENT_TOKENS[lang]
  const terms = [
    ...itemProperty(s.itemProperty, t),
    itemType(s.itemType, rarity),
    createLevelRangeRegex(s.itemLevel.min, s.itemLevel.max, t.itemLevelPrefix),
    createLevelRangeRegex(s.characterLevel.min, s.characterLevel.max, t.characterLevelPrefix),
    resistances(s.resistances, t),
    movement(s.movementSpeed, t),
    ...itemMods(s.itemMods, t),
    itemClass(s.itemClass, t),
  ].filter((e) => e !== null && e !== '')
  return terms.length > 0 ? `"${terms.join('|')}"` : ''
}

/** poe2.re generateVendorGroupRegex: one quoted OR-term per non-empty group, AND'd
 *  with a single space. Empty groups contribute nothing; all-empty -> "". customText
 *  is intentionally omitted (Scalpel surfaces custom text only via the Custom tab). */
export function buildVendorGroupsRegex(groups: VendorSettings[], lang: RegexLanguage = 'en'): string {
  return groups
    .map((g) => buildVendorRegex(g, lang))
    .filter((e) => e !== '')
    .join(' ')
}

type VendorTokens = Poe2ClientTokens['vendor']

/** Keys of `T` that are switched on, in the order given. Order decides the output. */
function selected<K extends string>(s: Record<K, boolean>, order: readonly K[]): K[] {
  return order.filter((k) => s[k])
}

const ITEM_MODS_BEFORE_ELEMENTS = ['physical', 'spellDamage'] as const
const ITEM_MODS_AFTER_ELEMENTS = [
  'skillLevel',
  'skillLevelMinion',
  'skillLevelMelee',
  'skillLevelSpell',
  'skillLevelFire',
  'skillLevelCold',
  'skillLevelLightning',
  'skillLevelChaos',
  'skillLevelPhysical',
  'skillLevelProjectile',
  'spirit',
  'rarity',
  'attackSpeed',
  'castSpeed',
  'maxLife',
  'maxMana',
] as const

const ITEM_CLASSES = [
  'amulets',
  'rings',
  'belts',
  'daggers',
  'wands',
  'oneHandMaces',
  'sceptres',
  'bows',
  'staves',
  'twoHandMaces',
  'quarterstaves',
  'spears',
  'crossbows',
  'talisman',
  'gloves',
  'boots',
  'bodyArmours',
  'helmets',
  'quivers',
  'foci',
  'shields',
  'bucklers',
] as const

function itemProperty(s: VendorSettings['itemProperty'], t: VendorTokens): string[] {
  return selected(s, ['quality', 'sockets']).map((k) => t[k])
}

function itemType(s: VendorSettings['itemType'], t: Poe2ClientTokens['rarity']): string | null {
  const types = selected(s, ['rare', 'magic', 'normal']).map((k) => t[k])
  if (types.length === 0 || types.length === 3) return null
  return types.length > 1 ? `${t.prefix}(${types.join('|')})` : `${t.prefix}${types[0]}`
}

function resistances(s: VendorSettings['resistances'], t: VendorTokens): string | null {
  const res = selected(s, ['fire', 'cold', 'lightning', 'chaos'])
  return res.length > 0 ? t.resistances(res) : null
}

function movement(s: VendorSettings['movementSpeed'], t: VendorTokens): string | null {
  const move0 = [s.move30 ? '30' : null, s.move20 ? '20' : null, s.move10 ? '10' : null].filter((e) => e !== null)
  const move5 = [s.move25 ? '25' : null, s.move15 ? '15' : null].filter((e) => e !== null)
  const numOfSelected = move0.length + move5.length
  if (numOfSelected === 0) return null
  if (numOfSelected === 1) return t.movement([move0, move5].join(''))
  if (numOfSelected === 5) return t.movement('\\d+')
  const zeros = move0.length > 1 ? `[${move0.map((e) => e[0]).join('')}]0` : move0.join('|')
  const fives = move5.length > 1 ? `[${move5.map((e) => e[0]).join('')}]5` : move5.join('|')
  return t.movement(`(${[zeros, fives].filter((e) => e !== '').join('|')})`)
}

function itemMods(s: VendorSettings['itemMods'], t: VendorTokens): (string | null)[] {
  const elements = selected(
    { cold: s.coldDamage, chaos: s.chaosDamage, fire: s.fireDamage, lightning: s.lightningDamage },
    ['cold', 'chaos', 'fire', 'lightning'],
  )
  const attributes = selected(s, ['strength', 'dexterity', 'intelligence'])
  return [
    ...selected(s, ITEM_MODS_BEFORE_ELEMENTS).map((k) => t.mods[k]),
    s.elemental ? t.elementalDamage('elemental') : elements.length > 0 ? t.elementalDamage(elements) : null,
    ...selected(s, ITEM_MODS_AFTER_ELEMENTS).map((k) => t.mods[k]),
    attributes.length > 0 ? t.attributes(attributes) : null,
  ]
}

function itemClass(s: VendorSettings['itemClass'], t: VendorTokens): string | null {
  const classes = selected(s, ITEM_CLASSES).map((k) => t.itemClass[k])
  if (classes.length === 0) return null
  return classes.length === 1 ? `${t.itemClassPrefix}${classes[0]}` : `${t.itemClassPrefix}(${classes.join('|')})`
}

function createLevelRangeRegex(min: number, max: number, prefix: string): string | null {
  if (min === 0 && max === 0) return null
  if (max > 0 && min > max) return null
  const effectiveMax = max === 0 ? 99 : max
  if (min === 0 && effectiveMax === 99) return `${prefix}(\\d{1,2})\\b`
  if (min > 0 && min === effectiveMax) return `${prefix}(${min})\\b`
  const singleDigits = min <= 9 ? rangePattern(min, Math.min(9, effectiveMax)) : ''
  const tens = Math.floor(Math.min(Math.max(min, 10), effectiveMax) / 10)
  const maxTens = Math.floor(effectiveMax / 10)
  const patterns: string[] = []
  if (singleDigits) patterns.push(singleDigits)
  if (tens <= maxTens) {
    if (tens === maxTens) {
      const minOnes = min > 9 ? min % 10 : 0
      const maxOnes = effectiveMax % 10
      patterns.push(`${tens}[${minOnes}-${maxOnes}]`)
    } else {
      if (min <= tens * 10 + 9 && min > tens * 10) {
        patterns.push(`${tens}[${min % 10}-9]`)
      } else if (min <= tens * 10) {
        patterns.push(`${tens}\\d`)
      }
      if (maxTens > tens + 1) {
        patterns.push(`[${tens + 1}-${maxTens - 1}]\\d`)
      }
      if (effectiveMax % 10 > 0) {
        patterns.push(`${maxTens}[0-${effectiveMax % 10}]`)
      } else {
        patterns.push(`${maxTens}0`)
      }
    }
  }
  return `${prefix}(${patterns.join('|')})\\b`
}

function rangePattern(start: number, end: number): string {
  if (start > end) return ''
  if (start === end) return start.toString()
  if (start === 0 && end === 9) return '\\d'
  return `[${start}-${end}]`
}
