/** Regex fragments for the fixed lines the PoE2 client prints on items, per client
 *  language. Mod text comes from the synced data instead. English follows poe2.re,
 *  which has these in English only. To add a language, add an entry here and its
 *  data to TAB_LANGUAGES in scripts/sync-poe-re-data.js. */

import type { RegexLanguage } from './regex-language'
import type { VendorSettings } from './vendor-toggles'
import {
  RARITY_TOKENS_TR,
  TABLET_TYPE_TOKENS_TR,
  TABLET_USES_SUFFIX_TR,
  VENDOR_TOKENS_TR,
  WAYSTONE_CORRUPTION_TOKENS_TR,
  WAYSTONE_QUALIFIER_TOKENS_TR,
  WAYSTONE_QUANTIFIER_TOKENS_TR,
  WAYSTONE_REVIVE_PREFIX_TR,
  WAYSTONE_TIER_PREFIX_TR,
} from './tr/poe2-tokens-tr'
import type { WaystoneRewardId } from './waystone-mods'

type VendorItemMods = VendorSettings['itemMods']
type Resistance = keyof VendorSettings['resistances']
type DamageElement = 'cold' | 'chaos' | 'fire' | 'lightning'
type Attribute = 'strength' | 'dexterity' | 'intelligence'
/** Vendor mods with one fixed fragment. Damage by element and attributes are combined. */
type VendorModToken = Exclude<
  keyof VendorItemMods,
  'elemental' | 'coldDamage' | 'chaosDamage' | 'fireDamage' | 'lightningDamage' | Attribute
>

export interface Poe2ClientTokens {
  rarity: { prefix: string; normal: string; magic: string; rare: string }
  waystone: {
    /** Text before the tier number on the name line. */
    tierPrefix: string
    revivePrefix: string
    corrupted: string
    delirious: string
    anyPack: string
    /** Property lines, in output order. The value comes after the fragment. */
    quantifiers: ReadonlyArray<readonly [WaystoneRewardId, string]>
    /** Fragment beside the crit chance roll, when the mod's own fragment is on its second line. */
    critChance?: string
  }
  tablet: {
    types: Record<
      'irradiated' | 'ritual' | 'delirium' | 'breach' | 'abyss' | 'temple' | 'overseer' | 'expedition',
      string
    >
    uses: (number: string) => string
  }
  vendor: {
    quality: string
    sockets: string
    itemLevelPrefix: string
    characterLevelPrefix: string
    itemClassPrefix: string
    itemClass: Record<keyof VendorSettings['itemClass'], string>
    resistances: (selected: Resistance[]) => string
    /** `speed` is a number pattern such as `30`, `([32]0|25)` or `\d+`. */
    movement: (speed: string) => string
    mods: Record<VendorModToken, string>
    elementalDamage: (elements: DamageElement[] | 'elemental') => string
    attributes: (selected: Attribute[]) => string
  }
}

const group = (parts: string[]): string => (parts.length > 1 ? `(${parts.join('|')})` : parts[0])

const ENGLISH_ELEMENTS: Record<DamageElement, string> = { cold: 'co', chaos: 'ch', fire: 'f', lightning: 'l' }
const englishElementalDamage: Poe2ClientTokens['vendor']['elementalDamage'] = (elements) =>
  `\\d ${elements === 'elemental' ? '[cfl]' : group(elements.map((e) => ENGLISH_ELEMENTS[e]))}.+da`

const ENGLISH: Poe2ClientTokens = {
  rarity: { prefix: 'y: ', normal: 'n', magic: 'm', rare: 'r' },
  waystone: {
    tierPrefix: 'er ',
    revivePrefix: 'le: ',
    corrupted: 'corr',
    delirious: 'delir',
    anyPack: 'al pac',
    // "ack siz" -> P[ack Siz]e, "ffectiv" -> E[ffectiv]eness, "er rar" -> Monst[er Rar]ity,
    // "m rar" -> Ite[m Rar]ity, "p c" -> Dro[p C]hance.
    quantifiers: [
      ['packSize', 'ack siz.*'],
      ['monsterEffectiveness', 'ffectiv.*'],
      ['monsterRarity', 'er rar.*'],
      ['itemRarity', 'm rar.*'],
      ['dropChance', 'p c.*'],
    ],
    critChance: 'it ch',
  },
  tablet: {
    types: {
      irradiated: 'rra',
      ritual: 'tual',
      delirium: 'liri',
      breach: 'eac',
      abyss: 'byss',
      temple: 'empl',
      overseer: 'eer',
      expedition: 'xped',
    },
    uses: (number) => `${number} us`,
  },
  vendor: {
    quality: 'y: \\+',
    sockets: 'ts: S',
    itemLevelPrefix: 'm level: ',
    characterLevelPrefix: 's: level ',
    itemClassPrefix: 's: ',
    itemClass: {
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
    },
    resistances: (selected) =>
      `${group(selected.map((r) => ({ fire: 're', cold: 'ld', lightning: 'ng', chaos: 'os' })[r]))} res`,
    movement: (speed) => `${speed}% i.+mov`,
    mods: {
      // Ends the line or goes on with " to Attacks", so a weapon's "Physical Damage: 8-13"
      // property line doesn't match (veiset/poe.re#598).
      physical: 'ysical damage($| to)',
      spellDamage: 'ell.*ge$',
      skillLevel: '^\\+.*ills$',
      skillLevelMinion: '^\\+.*ion skills$',
      skillLevelMelee: '^\\+.*ee skills$',
      skillLevelSpell: '^\\+.*all sp.*ls$',
      skillLevelFire: '^\\+.*re sp.*ls$',
      skillLevelCold: '^\\+.*ld sp.*ls$',
      skillLevelLightning: '^\\+.*ng sp.*ls$',
      skillLevelChaos: '^\\+.*os sp.*ls$',
      skillLevelPhysical: '^\\+.*al sp.*ls$',
      skillLevelProjectile: '^\\+.*ile skills$',
      spirit: 'o sp',
      rarity: 'd rari',
      attackSpeed: 'ck spe',
      castSpeed: 'st spe',
      maxLife: '\\d.+m life',
      maxMana: '\\d.+mana',
    },
    elementalDamage: englishElementalDamage,
    attributes: (selected) =>
      `o (all a|${selected.map((a) => ({ strength: 'str', dexterity: 'd', intelligence: 'int' })[a]).join('|')})`,
  },
}

const TR = VENDOR_TOKENS_TR
const TURKISH: Poe2ClientTokens = {
  rarity: RARITY_TOKENS_TR,
  waystone: {
    tierPrefix: WAYSTONE_TIER_PREFIX_TR,
    revivePrefix: WAYSTONE_REVIVE_PREFIX_TR,
    corrupted: WAYSTONE_CORRUPTION_TOKENS_TR.corrupted,
    ...WAYSTONE_QUALIFIER_TOKENS_TR,
    quantifiers: WAYSTONE_QUANTIFIER_TOKENS_TR,
    critChance: 'ş ş',
  },
  tablet: { types: TABLET_TYPE_TOKENS_TR, uses: (number) => `${number}${TABLET_USES_SUFFIX_TR}` },
  vendor: {
    ...TR.itemProperty,
    itemLevelPrefix: TR.itemLevelPrefix,
    characterLevelPrefix: TR.characterLevelPrefix,
    itemClassPrefix: TR.itemClassPrefix,
    itemClass: TR.itemClass,
    resistances: (selected) =>
      selected.length === 1
        ? TR.resistances[selected[0]]
        : `${group(selected.map((r) => TR.resistances[r].replace(/ d$/, '')))} d`,
    movement: (speed) => `%${speed} hareket h`,
    mods: TR.itemMods,
    elementalDamage: englishElementalDamage,
    attributes: (selected) => `(${[TR.itemMods.allAttributes, ...selected.map((a) => TR.itemMods[a])].join('|')})`,
  },
}

/** Checked against item text copied from the Russian client. Fragments avoid "ё",
 *  which players and data sources also write as "е". */
const RUSSIAN: Poe2ClientTokens = {
  rarity: { prefix: 'ь: ', normal: 'о', magic: 'в', rare: 'р' },
  waystone: {
    tierPrefix: 'нь \\(ур\\. ', // "Путевой камень (Ур. 15)"
    revivePrefix: 'ждений: ', // "Доступно возрождений: 0"
    corrupted: 'рнено',
    delirious: '% безум', // "Игроки в области на 30% безумны"
    anyPack: 'ых групп', // "дополнительных групп нежити: 8"
    quantifiers: [
      ['packSize', 'ер групп.*'],
      ['monsterEffectiveness', 'вность м.*'],
      ['monsterRarity', 'дкость м.*'],
      ['itemRarity', 'дкость п.*'],
      ['dropChance', 'анс вып.*'],
    ],
  },
  tablet: {
    // The base name is "Плитка Разлома" and so on, except "Заражённая плитка".
    types: {
      irradiated: 'раж.*нная п',
      ritual: 'ка рит',
      delirium: 'ка дел',
      breach: 'ка раз',
      abyss: 'ка без',
      temple: 'ка хра',
      overseer: 'ка смо',
      expedition: 'ка экс',
    },
    uses: (number) => `зарядов - ${number}`, // "Осталось зарядов - 10"
  },
  vendor: {
    quality: 'ачество.*: \\+', // "Качество: +20%", "Качество (свойства атак): +20%"
    sockets: 'зда: S',
    itemLevelPrefix: 'нь предмета: ',
    characterLevelPrefix: 'ется: уровень ',
    itemClassPrefix: 'сс предмета: ',
    itemClass: {
      amulets: 'ам',
      rings: 'кольц',
      belts: 'поя',
      daggers: 'кин',
      wands: 'жез',
      oneHandMaces: 'одн.+бул',
      sceptres: 'ски',
      bows: 'лук',
      staves: 'посо',
      twoHandMaces: 'дву.+бул',
      quarterstaves: 'бое',
      spears: 'коп',
      crossbows: 'самос',
      talisman: 'тали',
      gloves: 'пер',
      boots: 'сап',
      bodyArmours: 'нат',
      helmets: 'шле',
      quivers: 'колч',
      foci: 'фок',
      shields: '(рос|гер|тар)', // Ростовые щиты, Гербовые щиты, Тарджеты
      bucklers: 'бак',
    },
    resistances: (selected) =>
      `опротивлени.*${group(selected.map((r) => ({ fire: 'огн', cold: 'хол', lightning: 'мол', chaos: 'хао' })[r]))}`,
    // "повышение" or "увеличение", never "снижение". "ти пер" alone is also cooldown recovery.
    movement: (speed) => `${speed}% [пу].+ти перед`,
    mods: {
      // "увеличение физического урона" or "Добавляет от 2 до 5 физического урона".
      physical: '(ие|[\\d)]) физического урона($| к а)',
      spellDamage: 'урона от чар$',
      skillLevel: '^\\+.*вню всех',
      skillLevelMinion: '^\\+.*умений присп',
      skillLevelMelee: '^\\+.*умений бли',
      skillLevelSpell: '^\\+.*умений чар$',
      skillLevelFire: '^\\+.*умений чар о',
      skillLevelCold: '^\\+.*умений чар хол',
      skillLevelLightning: '^\\+.*умений чар м',
      skillLevelChaos: '^\\+.*умений чар хао',
      skillLevelPhysical: '^\\+.*умений физ',
      skillLevelProjectile: '^\\+.*умений сна',
      spirit: 'к духу',
      rarity: 'дкости на',
      attackSpeed: 'сти атаки',
      castSpeed: 'сти сотв',
      maxLife: '\\d.+му здо',
      maxMana: '\\d.+му маны',
    },
    elementalDamage: (elements) =>
      elements === 'elemental'
        ? '\\d урона от'
        : `\\d урона ${group(elements.map((e) => ({ cold: 'от х', chaos: 'хао', fire: 'от о', lightning: 'от м' })[e]))}`,
    attributes: (selected) =>
      `(${['ко всем х', ...selected.map((a) => ({ strength: 'к силе', dexterity: 'к лов', intelligence: 'к инт' })[a])].join('|')})`,
  },
}

export const POE2_CLIENT_TOKENS: Record<RegexLanguage, Poe2ClientTokens> = { en: ENGLISH, tr: TURKISH, ru: RUSSIAN }
