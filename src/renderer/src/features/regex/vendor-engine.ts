/** Faithful port of poe2.re's vendor regex builder (src/pages/vendor/VendorResult.ts).
 *  Mirrors its output bug-for-bug; see vendor-engine.test.ts for the parity check.
 *  Quirks preserved deliberately: all-3 rarities drop their term; movement-speed
 *  tiers group by zero/five ending; `[move0, move5].join('')` relies on Array.toString for the single-tier case. */

import type { VendorSettings } from '@shared/data/regex/vendor-toggles'
import type { RegexLanguage } from '@shared/data/regex/regex-language'
import { VENDOR_TOKENS_TR } from '@shared/data/regex/tr/poe2-tokens-tr'
export type { VendorSettings } from '@shared/data/regex/vendor-toggles'

export function buildVendorRegex(s: VendorSettings, lang: RegexLanguage = 'en'): string {
  const terms = [
    ...itemProperty(s.itemProperty, lang),
    itemType(s.itemType, lang),
    itemLevel(s.itemLevel, lang),
    characterLevel(s.characterLevel, lang),
    resistances(s.resistances, lang),
    movement(s.movementSpeed, lang),
    ...itemMods(s.itemMods, lang),
    itemClass(s.itemClass, lang),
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

function itemProperty(s: VendorSettings['itemProperty'], lang: RegexLanguage): (string | null)[] {
  const t = lang === 'tr' ? VENDOR_TOKENS_TR.itemProperty : { quality: 'y: \\+', sockets: 'ts: S' }
  return [s.quality ? t.quality : null, s.sockets ? t.sockets : null].filter((e) => e !== null)
}

function itemType(s: VendorSettings['itemType'], lang: RegexLanguage): string | null {
  const t = lang === 'tr' ? VENDOR_TOKENS_TR.rarity : { prefix: 'y: ', rare: 'r', magic: 'm', normal: 'n' }
  const types = [s.rare ? t.rare : null, s.magic ? t.magic : null, s.normal ? t.normal : null].filter((e) => e !== null)
  if (types.length === 0 || types.length === 3) return null
  if (types.length > 1) return `${t.prefix}(${types.join('|')})`
  return `${t.prefix}${types.join('|')}`
}

function resistances(s: VendorSettings['resistances'], lang: RegexLanguage): string | null {
  if (lang === 'tr') {
    const t = VENDOR_TOKENS_TR.resistances
    const res = [
      s.fire ? t.fire : null,
      s.cold ? t.cold : null,
      s.lightning ? t.lightning : null,
      s.chaos ? t.chaos : null,
    ].filter((e) => e !== null)
    if (res.length === 0) return null
    if (res.length === 1) return res[0]
    const heads = res.map((r) => r.replace(/ d$/, ''))
    return `${t.combinedPrefix}${heads.join('|')}${t.combinedSuffix}`
  }
  const res = [s.fire ? 're' : null, s.cold ? 'ld' : null, s.lightning ? 'ng' : null, s.chaos ? 'os' : null].filter(
    (e) => e !== null,
  )
  if (res.length === 0) return null
  return res.length > 1 ? `(${res.join('|')}) res` : `${res[0]} res`
}

function movement(s: VendorSettings['movementSpeed'], lang: RegexLanguage): string | null {
  const move0 = [s.move30 ? '30' : null, s.move20 ? '20' : null, s.move10 ? '10' : null].filter((e) => e !== null)
  const move5 = [s.move25 ? '25' : null, s.move15 ? '15' : null].filter((e) => e !== null)
  const numOfSelected = move0.length + move5.length
  if (numOfSelected === 0) return null
  if (lang === 'tr') {
    if (numOfSelected === 1) {
      return `${VENDOR_TOKENS_TR.movementSpeedPrefix}${[move0, move5].join('')}${VENDOR_TOKENS_TR.movementSpeedSuffix}`
    }
    if (numOfSelected === 5) return VENDOR_TOKENS_TR.movementSpeedAll
    const zeros = move0.length > 1 ? `[${move0.map((e) => e[0]).join('')}]0` : move0.join('|')
    const fives = move5.length > 1 ? `[${move5.map((e) => e[0]).join('')}]5` : move5.join('|')
    return `${VENDOR_TOKENS_TR.movementSpeedPrefix}(${[zeros, fives].filter((e) => e !== null && e !== '').join('|')})${VENDOR_TOKENS_TR.movementSpeedSuffix}`
  }
  if (numOfSelected === 1) return `${[move0, move5].join('')}% i.+mov`
  if (numOfSelected === 5) return '\\d+% i.+mov'
  const zeros = move0.length > 1 ? `[${move0.map((e) => e[0]).join('')}]0` : move0.join('|')
  const fives = move5.length > 1 ? `[${move5.map((e) => e[0]).join('')}]5` : move5.join('|')
  return `(${[zeros, fives].filter((e) => e !== null && e !== '').join('|')})% i.+mov`
}

function itemMods(s: VendorSettings['itemMods'], lang: RegexLanguage): (string | null)[] {
  const eleDamage = s.elemental
    ? '[cfl]'
    : [
        s.coldDamage ? 'co' : null,
        s.chaosDamage ? 'ch' : null,
        s.fireDamage ? 'f' : null,
        s.lightningDamage ? 'l' : null,
      ]
        .filter((e) => e !== null)
        .join('|')
  const eleString = eleDamage.includes('|') ? `(${eleDamage})` : `${eleDamage}`

  if (lang === 'tr') {
    const t = VENDOR_TOKENS_TR.itemMods
    const attributes = [
      s.strength ? t.strength : null,
      s.dexterity ? t.dexterity : null,
      s.intelligence ? t.intelligence : null,
    ]
      .filter((e) => e !== null)
      .join('|')
    return [
      s.physical ? t.physical : null,
      s.spellDamage ? t.spellDamage : null,
      eleDamage ? `\\d ${eleString}.+da` : null,
      s.skillLevel ? t.skillLevel : null,
      s.skillLevelMinion ? t.skillLevelMinion : null,
      s.skillLevelMelee ? t.skillLevelMelee : null,
      s.skillLevelSpell ? t.skillLevelSpell : null,
      s.skillLevelFire ? t.skillLevelFire : null,
      s.skillLevelCold ? t.skillLevelCold : null,
      s.skillLevelLightning ? t.skillLevelLightning : null,
      s.skillLevelChaos ? t.skillLevelChaos : null,
      s.skillLevelPhysical ? t.skillLevelPhysical : null,
      s.skillLevelProjectile ? t.skillLevelProjectile : null,
      s.spirit ? t.spirit : null,
      s.rarity ? t.rarity : null,
      s.attackSpeed ? t.attackSpeed : null,
      s.castSpeed ? t.castSpeed : null,
      s.maxLife ? t.maxLife : null,
      s.maxMana ? t.maxMana : null,
      attributes ? `(${t.allAttributes}|${attributes})` : null,
    ].filter((e) => e !== null)
  }

  const attributes = [s.strength ? 'str' : null, s.dexterity ? 'd' : null, s.intelligence ? 'int' : null]
    .filter((e) => e !== null)
    .join('|')

  return [
    // Ends the line or goes on with " to Attacks", so a weapon's "Physical Damage: 8-13"
    // property line doesn't match (veiset/poe.re#598).
    s.physical ? 'ysical damage($| to)' : null,
    s.spellDamage ? 'ell.*ge$' : null,
    eleDamage ? `\\d ${eleString}.+da` : null,
    s.skillLevel ? '^\\+.*ills$' : null,
    s.skillLevelMinion ? '^\\+.*ion skills$' : null,
    s.skillLevelMelee ? '^\\+.*ee skills$' : null,
    s.skillLevelSpell ? '^\\+.*all sp.*ls$' : null,
    s.skillLevelFire ? '^\\+.*re sp.*ls$' : null,
    s.skillLevelCold ? '^\\+.*ld sp.*ls$' : null,
    s.skillLevelLightning ? '^\\+.*ng sp.*ls$' : null,
    s.skillLevelChaos ? '^\\+.*os sp.*ls$' : null,
    s.skillLevelPhysical ? '^\\+.*al sp.*ls$' : null,
    s.skillLevelProjectile ? '^\\+.*ile skills$' : null,
    s.spirit ? 'o sp' : null,
    s.rarity ? 'd rari' : null,
    s.attackSpeed ? 'ck spe' : null,
    s.castSpeed ? 'st spe' : null,
    s.maxLife ? '\\d.+m life' : null,
    s.maxMana ? '\\d.+mana' : null,
    attributes ? `o (all a|${attributes})` : null,
  ].filter((e) => e !== null)
}

function itemClass(s: VendorSettings['itemClass'], lang: RegexLanguage): string | null {
  const c =
    lang === 'tr'
      ? VENDOR_TOKENS_TR.itemClass
      : {
          amulets: 'am',
          rings: 'ri',
          belts: 'be',
          daggers: 'da',
          wands: 'wa',
          oneHandMaces: 'on',
          sceptres: 'sc',
          bows: 'bow',
          staves: 'st',
          twoHandMaces: 'tw',
          quarterstaves: 'qua',
          spears: 'spe',
          crossbows: 'cr',
          talisman: 'tali',
          gloves: 'gl',
          boots: 'boo',
          bodyArmours: 'bod',
          helmets: 'he',
          quivers: 'qui',
          foci: 'fo',
          shields: 'sh',
          bucklers: 'bu',
        }
  const itemClasses = [
    s.amulets ? c.amulets : null,
    s.rings ? c.rings : null,
    s.belts ? c.belts : null,
    s.daggers ? c.daggers : null,
    s.wands ? c.wands : null,
    s.oneHandMaces ? c.oneHandMaces : null,
    s.sceptres ? c.sceptres : null,
    s.bows ? c.bows : null,
    s.staves ? c.staves : null,
    s.twoHandMaces ? c.twoHandMaces : null,
    s.quarterstaves ? c.quarterstaves : null,
    s.spears ? c.spears : null,
    s.crossbows ? c.crossbows : null,
    s.talisman ? c.talisman : null,
    s.gloves ? c.gloves : null,
    s.boots ? c.boots : null,
    s.bodyArmours ? c.bodyArmours : null,
    s.helmets ? c.helmets : null,
    s.quivers ? c.quivers : null,
    s.foci ? c.foci : null,
    s.shields ? c.shields : null,
    s.bucklers ? c.bucklers : null,
  ].filter((e) => e !== null)
  if (itemClasses.length === 0) return null
  const prefix = lang === 'tr' ? VENDOR_TOKENS_TR.itemClassPrefix : 's: '
  if (itemClasses.length === 1) return `${prefix}${itemClasses.join('')}`
  return `${prefix}(${itemClasses.join('|')})`
}

function itemLevel(s: VendorSettings['itemLevel'], lang: RegexLanguage): string | null {
  return createLevelRangeRegex(s.min, s.max, lang === 'tr' ? VENDOR_TOKENS_TR.itemLevelPrefix : 'm level: ')
}

function characterLevel(s: VendorSettings['characterLevel'], lang: RegexLanguage): string | null {
  return createLevelRangeRegex(s.min, s.max, lang === 'tr' ? VENDOR_TOKENS_TR.characterLevelPrefix : 's: level ')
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
