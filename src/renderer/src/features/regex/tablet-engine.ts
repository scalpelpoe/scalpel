import type { TabletMod } from '@shared/data/regex/tablet-mods'
import type { RegexLanguage } from '@shared/data/regex/regex-language'
import { TABLET_TYPE_TOKENS_TR, TABLET_USES_SUFFIX_TR } from '@shared/data/regex/tr/poe2-tokens-tr'
import { generateBoundedValueRegex } from './waystone-number-regex'
import { selectedOptionRegex } from './selected-option-regex'
import { generateRarityRegex } from './rarity-regex'

export interface TabletRarity {
  normal: boolean
  magic: boolean
  rare: boolean
}
export interface TabletType {
  irradiated: boolean
  ritual: boolean
  delirium: boolean
  breach: boolean
  abyss: boolean
  temple: boolean
  overseer: boolean
  expedition: boolean
}
export interface TabletUses {
  enabled: boolean
  value: number
}
export interface TabletSelections {
  want: Set<number>
  wantMode: 'any' | 'all'
  wantValues: Record<number, number>
}
export interface TabletBuildArgs {
  mods: TabletMod[]
  rarity: TabletRarity
  type: TabletType
  uses: TabletUses
  selections: TabletSelections
  round10: boolean
  customText?: string
  lang?: RegexLanguage
}

/** Faithful port of poe2.re's generateTabletRegex (src/pages/tablet/TabletResult.ts).
 *  Mirrors output bug-for-bug; see tablet-engine.test.ts for the parity check. */
export function buildTabletRegex(args: TabletBuildArgs): string {
  const lang = args.lang ?? 'en'
  const result = [
    generateRarityRegex(args.rarity, lang),
    typeRegex(args.type, lang),
    args.uses.enabled ? usesRemainingRegex(args.uses.value, lang) : null,
    ...modifierRegex(args.mods, args.selections, args.round10),
    args.customText || null,
  ].filter((e): e is string => e !== null && e !== '')
  if (result.length === 0) return ''
  return result.join(' ').trim()
}

/** A chosen minimum becomes a bounded [value..modMax] term next to the mod's fragment. */
function affixToken(mod: TabletMod, value: number | undefined, round10: boolean): string {
  return selectedOptionRegex(mod, value, (min, max) => generateBoundedValueRegex(min, max, round10, false))
}

function modifierRegex(mods: TabletMod[], selections: TabletSelections, round10: boolean): string[] {
  const affixes = mods
    .filter((m) => selections.want.has(m.id))
    .map((m) => affixToken(m, selections.wantValues[m.id], round10))
  if (affixes.length === 0) return []
  if (selections.wantMode === 'all') return affixes.map((e) => `"${e}"`)
  return [`"${affixes.join('|')}"`]
}

function typeRegex(type: TabletType, lang: RegexLanguage): string | null {
  const all =
    type.irradiated &&
    type.ritual &&
    type.delirium &&
    type.breach &&
    type.abyss &&
    type.temple &&
    type.overseer &&
    type.expedition
  const none =
    !type.irradiated &&
    !type.ritual &&
    !type.delirium &&
    !type.breach &&
    !type.abyss &&
    !type.temple &&
    !type.overseer &&
    !type.expedition
  if (all || none) return null
  const t =
    lang === 'tr'
      ? TABLET_TYPE_TOKENS_TR
      : {
          irradiated: 'rra',
          ritual: 'tual',
          delirium: 'liri',
          breach: 'eac',
          abyss: 'byss',
          temple: 'empl',
          overseer: 'eer',
          expedition: 'xped',
        }
  const result = [
    type.irradiated ? t.irradiated : '',
    type.ritual ? t.ritual : '',
    type.delirium ? t.delirium : '',
    type.breach ? t.breach : '',
    type.abyss ? t.abyss : '',
    type.temple ? t.temple : '',
    type.overseer ? t.overseer : '',
    type.expedition ? t.expedition : '',
  ]
    .filter((e) => e.length > 0)
    .join('|')
  if (result.length === 0) return null
  if (result.length === 1) return `"${result}"`
  return `"(${result})"`
}

function usesRemainingRegex(n: number, lang: RegexLanguage): string | null {
  if (n < 1 || n > 18) return null
  const numberRegex = n < 10 ? `(${n === 9 ? '9' : `[${n}-9]`}|1[0-8])` : `(1[${n % 10}-8])`
  const suffix = lang === 'tr' ? TABLET_USES_SUFFIX_TR : ' us'
  return `"${numberRegex}${suffix}"`
}
