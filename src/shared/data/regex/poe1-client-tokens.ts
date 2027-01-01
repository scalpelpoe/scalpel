/** Regex fragments for the fixed lines the PoE1 client prints on items, per client
 *  language. Mod text comes from the synced data instead. English follows poe.re, and
 *  the Russian map lines follow its MapStaticStatRegex. */

import type { RegexLanguage } from './regex-language'
import type { VendorPoe1Settings } from './vendor-poe1-toggles'

export type MapQualifierId =
  | 'quantity'
  | 'packsize'
  | 'morecurrency'
  | 'morescarabs'
  | 'moredivcards'
  | 'moremaps'
  | 'rarity'
  | 'quality'
  | 'quality_packsize'
  | 'quality_rarity'
  | 'quality_currency'
  | 'quality_divination'
  | 'quality_scarab'

export interface Poe1ClientTokens {
  map: {
    rarityPrefix: string
    normal: string
    magic: string
    rare: string
    corrupted: string
    unidentified: string
    /** Property lines. The value comes after the fragment. */
    qualifiers: Record<MapQualifierId, string>
  }
  vendor: {
    anyLink: string
    movement: Record<keyof VendorPoe1Settings['movement'], string>
    plusGems: Record<keyof VendorPoe1Settings['plusGems'], string>
    damage: Record<keyof VendorPoe1Settings['damage'], string>
    itemClassPrefix: string
    itemClass: Record<keyof VendorPoe1Settings['weapon'], string>
  }
  /** Name line of a magic flask with no prefix, or no suffix. */
  flask: { openPrefix: string; openSuffix: string }
  /** Magic prefixes as they appear in an item name, when that differs from the data. */
  magicPrefix?: (name: string) => string
}

const ENGLISH: Poe1ClientTokens = {
  map: {
    rarityPrefix: 'y: ',
    normal: 'n',
    magic: 'm',
    rare: 'r',
    corrupted: 'pte',
    unidentified: 'tified',
    qualifiers: {
      quantity: 'as d', // poe.re: "as d.*"
      packsize: 'r pa', // "iz" also hit Quality (Pack Size)
      morecurrency: 'ore cu',
      morescarabs: 'e thr',
      moredivcards: 'e div', // poe.re: "e div.*"
      moremaps: 're maps',
      rarity: 'm rar',
      quality: 'ty \\(Quantity\\):', // poe.re: "ty (Quantity):.*"
      quality_packsize: 'ze\\)', // poe.re: "ze).*"
      quality_rarity: '\\(rar', // poe.re: "\(rar.*"
      quality_currency: '\\(curr', // poe.re: "\(Curr.*"
      quality_divination: '\\(div', // poe.re: "\(div.*"
      quality_scarab: '\\(th', // poe.re: "\(th.*"
    },
  },
  vendor: {
    anyLink: 'ts:.*\\w-',
    movement: { ten: 'Runn', fifteen: 'rint' },
    plusGems: { any: 'll g', fire: 'me Sh', cold: 'singe', lightning: 'derha', chaos: 'Lord', phys: 'Litho' },
    damage: { phys: 'd.+cal d', firemult: 'fi.+d.+er$', coldmult: 'co.+d.+er$', chaosmult: 'ch.+d.+er$' },
    itemClassPrefix: 's:.+',
    itemClass: {
      sceptre: 'sc',
      mace: 'mac',
      axe: 'ax',
      sword: 'sw',
      bow: 'bow',
      claw: 'cl',
      dagger: 'da',
      staff: 'stave',
      wand: 'wa',
      shield: 'sh',
    },
  },
  flask: { openPrefix: '^[a-z]+ F', openSuffix: 'ask$' },
}

/** Vendor mods match the mod text. English matches affix names instead, which change with
 *  the item's gender in Russian and are missing from rares. */
const RUSSIAN: Poe1ClientTokens = {
  map: {
    rarityPrefix: 'ь: ',
    normal: 'о',
    magic: 'в',
    rare: 'р',
    corrupted: 'рнено',
    unidentified: 'неоп',
    qualifiers: {
      quantity: 'ды в', // "Награды в Атласе: +49%"
      packsize: 'пп м', // "Размер групп монстров: +19%"
      morecurrency: 'юты:',
      morescarabs: 'е нит',
      moredivcards: 'гадальных',
      moremaps: 'ьше карт',
      rarity: 'дкость п', // poe.re: "сть п.*", which is also "Скорость передвижения"
      quality: 'во\\):',
      quality_packsize: 'ппы\\)',
      quality_rarity: 'сть\\)',
      quality_currency: 'люта\\)',
      quality_divination: 'карты\\)',
      quality_scarab: 'нити\\)',
    },
  },
  vendor: {
    anyLink: 'зда:.*\\w-',
    // "повышение" or "увеличение", never "снижение".
    movement: { ten: '10% [пу].+ти перед', fifteen: '15% [пу].+ти перед' },
    plusGems: {
      any: 'вню всех',
      fire: 'умений чар ог',
      cold: 'умений чар хол',
      lightning: 'умений чар мол',
      chaos: 'умений чар хао',
      phys: 'умений физ',
    },
    damage: {
      phys: '(ие|\\d) физического ур',
      firemult: 'лю пост.+огн',
      coldmult: 'лю пост.+хол',
      chaosmult: 'лю пост.+хао',
    },
    itemClassPrefix: 'сс предмета:.+',
    itemClass: {
      sceptre: 'скип',
      mace: 'була',
      axe: 'топо',
      sword: 'меч|шпаг',
      bow: 'лук',
      claw: 'ког',
      dagger: 'кинж',
      staff: 'посо',
      wand: 'жез',
      shield: 'щит',
    },
  },
  flask: { openPrefix: '^\\S+ фл', openSuffix: 'кон( жизни| маны| равн\\S+)?$' },
  // The data has the masculine form: "Здоровый", but "Здоровые Поножи".
  magicPrefix: (name) => name.trim().replace(/(ый|ий|ой|ийся)(?= |$)/, '\\S+'),
}

/** PoE1 has no Turkish client. */
export function poe1ClientTokens(lang: RegexLanguage): Poe1ClientTokens {
  return lang === 'ru' ? RUSSIAN : ENGLISH
}
