/** Faithful port of poe.re's Item page output builder (shared/core/item/ItemOutput.ts)
 *  plus the small GroupUtils helpers the UI needs.
 *  See items-engine.test.ts for the parity checks against the verbatim fixture.
 *  Quirks preserved deliberately:
 *  - only stats listed in `on` get substituted INTO the regex fragment, and only
 *    on[0]; `regex.replace('\\d+', ...)` rewrites the first occurrence only
 *  - a value term is bounded to the roll's "(min-max)" display, so a substituted
 *    fragment also has to skip the rest of it ("[^ ]+")
 *  - mods displayed with decimals allow a decimal part in every number match
 *  - before/after values join with '.*' and concatenate around the fragment
 *  - prefixSuffix mode silently falls back to per-mod AND terms when either
 *    side is empty
 *  - class filtering is `key.startsWith(baseType)` (no exact segment match);
 *    no current class name is a prefix of another, so this is safe today
 *  - magic prefix descs anchor '^', suffix descs anchor '$'; the four flag
 *    combinations produce four distinct formula shapes, including the
 *    open-affix two-term output with its exact '\\s'/'\\s?' usage
 *  - upstream's unreachable "Error reading configuration" tail is dropped
 *  Scalpel-only divergences (documented, not parity-relevant):
 *  - upstream's "match similar bases" magic option is not ported
 *  - selections whose key no longer resolves in the dataset are skipped
 *    (upstream would crash on stale persisted state)
 *  - Magic mode with an empty item name returns '' (our class-first selector
 *    allows a class-only pick; upstream always has an item) */

import type { CategoryRegex, ItemAffixRegex, ItemRegex } from '@shared/data/regex/vendor/item/GeneratedItemMods'
import type { ItemsState } from '@shared/data/regex/items-state'
import { generateBoundedValueRegex } from './number-regex-current'

export type ItemsAffixMap = Record<string, ItemAffixRegex>

/** Flatten the dataset into upstream Item.tsx's affixMap: keyed
 *  `${basetype}-${category}-${desc}`, later duplicates overwrite earlier ones. The
 *  desc is always the English one, so a selection works in every language. */
export function buildItemsAffixMap(itemRegex: Record<string, ItemRegex>): ItemsAffixMap {
  const acc: ItemsAffixMap = {}
  for (const [basetype, item] of Object.entries(itemRegex)) {
    for (const cat of item.categoryRegex) {
      for (const mod of cat.modifiers) {
        acc[`${basetype}-${cat.category}-${mod.key ?? mod.desc}`] = mod
      }
    }
  }
  return acc
}

/** Magic output is built from names: the base and each affix as they read in the item's
 *  name. State holds the base in English, and affix names from whichever language was
 *  active when they were picked, so look both up again in the current one. */
export function withLocalNames(
  state: ItemsState,
  itemRegex: Record<string, ItemRegex>,
  baseNames: Record<string, string> = {},
  prefixForm: (name: string) => string = (name) => name,
): ItemsState {
  const base = state.itembase
  if (!base || state.rarity !== 'Magic') return state
  const names = new Map<string, string>()
  for (const category of itemRegex[base.baseType]?.categoryRegex ?? []) {
    for (const mod of category.modifiers) {
      for (const affix of mod.affixes) names.set(`${category.category}|${affix.key ?? affix.name}`, affix.desc)
    }
  }
  return {
    ...state,
    itembase: { ...base, item: baseNames[base.item] ?? base.item },
    selectedMagicMods: state.selectedMagicMods.map((mod) => {
      const name = mod.basetype === base.baseType && names.get(`${mod.category}|${mod.affixName}`)
      if (!name) return mod
      return { ...mod, affixDesc: mod.affix === 'PREFIX' ? prefixForm(name) : name }
    }),
  }
}

export function buildItemsRegex(affixMap: ItemsAffixMap, state: ItemsState): string {
  if (!state.itembase) return ''
  if (state.rarity === 'Rare') return buildRare(affixMap, state)
  if (!state.itembase.item) return ''
  return buildMagic(state)
}

const DECIMAL_RANGE = /\d\.\d/

/** True for mods shown with a decimal: a fractional value range, or a value stored per
 *  minute and displayed per second (a 625/min roll shows as "10.4"). */
function displaysDecimals(affix: ItemAffixRegex): boolean {
  return (
    affix.affixes.some((a) => DECIMAL_RANGE.test(a.name)) ||
    affix.stats.some((s) => s.id.includes('per_minute') && s.hasRange)
  )
}

function numberTerm(value: string, numberIndex: number, affix: ItemAffixRegex): string {
  const max = affix.stats.find((s) => s.numberIndex === numberIndex)?.max ?? affix.stats[numberIndex]?.max
  return generateBoundedValueRegex(value, max?.toString() ?? '', false, displaysDecimals(affix))
}

function numberTerms(indexes: number[], values: Record<number, string>, affix: ItemAffixRegex): string {
  return indexes
    .filter((i) => values[i] !== undefined && values[i] !== '')
    .map((i) => numberTerm(values[i], i, affix))
    .join('.*')
}

function buildRare(affixMap: ItemsAffixMap, state: ItemsState): string {
  const baseType = state.itembase?.baseType ?? ''
  const result = Object.entries(state.selectedRareMods)
    .filter(([key]) => key.startsWith(baseType))
    .flatMap(([key, sel]) => {
      const regexInfo = affixMap[key]
      if (regexInfo === undefined) return []
      const rangeInRegex = regexInfo.on[0]
      const hasRangeInsideRegex =
        rangeInRegex !== undefined && sel.values[rangeInRegex] !== '' && sel.values[rangeInRegex] !== undefined
      const regex = hasRangeInsideRegex
        ? regexInfo.regex.replace('\\d+', `${numberTerm(sel.values[rangeInRegex], rangeInRegex, regexInfo)}[^ ]+`)
        : displaysDecimals(regexInfo)
          ? regexInfo.regex.replace('\\d+', '[\\d.]+')
          : regexInfo.regex
      const numbersBefore = numberTerms(regexInfo.before, sel.values, regexInfo)
      const numbersAfter = numberTerms(regexInfo.after, sel.values, regexInfo)
      const str = [numbersBefore, regex, numbersAfter].filter((v) => v !== undefined && v !== '').join('.*')
      return [{ str, affixtype: regexInfo.affixtype }]
    })

  if (state.rareMatchMode === 'prefixSuffix') {
    const prefixes = result
      .filter((e) => e.affixtype === 'PREFIX')
      .map((e) => e.str)
      .join('|')
    const suffixes = result
      .filter((e) => e.affixtype === 'SUFFIX')
      .map((e) => e.str)
      .join('|')
    if (prefixes && suffixes) {
      return `"${prefixes}" "${suffixes}"`
    }
    return result.map((e) => `"${e.str}"`).join(' ')
  }
  if (state.rareMatchMode === 'any') {
    const regex = result.map((e) => e.str).join('|')
    return regex.length > 0 ? `"${regex}"` : ''
  }
  return result.map((e) => `"${e.str}"`).join(' ')
}

function buildMagic(state: ItemsState): string {
  const itemBase = state.itembase
  if (!itemBase) return ''
  const mods = state.selectedMagicMods.filter((e) => e.basetype === itemBase.baseType)
  const prefixes = mods.filter((e) => e.affix === 'PREFIX').map((e) => e.affixDesc)
  const suffixes = mods.filter((e) => e.affix === 'SUFFIX').map((e) => e.affixDesc)
  const item = itemBase.item

  if (!state.magicOpenAffix && !state.magicBothAffixes) {
    const prefixMatch = prefixes.length > 0 ? prefixes.map((e) => `^${e}`) : []
    const suffixMatch = suffixes.length > 0 ? suffixes.map((e) => `${e}$`) : []
    const s = prefixMatch.concat(suffixMatch).join('|')
    return s ? `"${s}"` : ''
  }
  if (!state.magicOpenAffix && state.magicBothAffixes) {
    const prefixMatch = prefixes.length > 0 ? `(${prefixes.join('|')})` : ''
    const suffixMatch = suffixes.length > 0 ? `(${suffixes.join('|')})` : ''
    return `"${prefixMatch}\\s?${item}\\s?${suffixMatch}"`
  }
  if (state.magicOpenAffix && state.magicBothAffixes) {
    const prefixMatch = prefixes.length > 0 ? `(${prefixes.join('|')})` : ''
    const suffixMatch = suffixes.length > 0 ? `(${suffixes.join('|')})` : ''
    if (prefixMatch.length === 0 && suffixMatch.length === 0) return ''
    return `"^${prefixMatch}\\s${item}|^${item}" "${item}\\s${suffixMatch}|${item}$"`
  }
  const prefixMatch = prefixes.length > 0 ? prefixes.map((e) => `^${e}`) : []
  const suffixMatch = suffixes.length > 0 ? suffixes.map((e) => `${e}$`) : []
  const s = prefixMatch
    .concat(suffixMatch)
    .concat([`^${item}`, `${item}$`])
    .join('|')
  return s ? `"${s}"` : ''
}

// ---- GroupUtils port (UI grouping; pages/item/GroupUtils.ts) -----------------

export function cleanItemsCategoryName(category: string): string {
  return category
    .replace(/suffix_?/, 'Suffix')
    .replace(/prefix_?/, 'Prefix')
    .replace('adjudicator', ' Warlord')
    .replace('basilisk', ' Hunter')
    .replace('crusader', ' Crusader')
    .replace('eyrie', ' Redeemer')
    .replace('elder', ' Elder')
    .replace('shaper', ' Shaper')
}

const CATEGORY_PRIORITY: Record<string, number> = {
  '': -1,
  shaper: 0,
  elder: 1,
  basilisk: 2,
  crusader: 3,
  eyrie: 4,
  adjudicator: 5,
}

function categoryPriority(category: string): number {
  const name = category.replace(/(prefix|suffix)_?/, '')
  return CATEGORY_PRIORITY[name] ?? Number.POSITIVE_INFINITY
}

/** Upstream RareItemSelect/MagicItemSelect pipeline: drop searing_exarch_implicit,
 *  bucket by category name with the prefix/suffix marker stripped, sort base
 *  mods first then influences. Each group is [prefixCategory, suffixCategory?]
 *  in dataset order (upstream renders index 0 left, index 1 right). */
export function groupItemsCategories(categories: CategoryRegex[]): CategoryRegex[][] {
  const filtered = categories.filter((e) => e.category !== 'searing_exarch_implicit')
  const grouped: Record<string, CategoryRegex[]> = {}
  for (const category of filtered) {
    const key = category.category.replace(/(suffix|prefix)_?/, '')
    if (!grouped[key]) grouped[key] = []
    grouped[key].push(category)
  }
  return Object.values(grouped).sort((a, b) => categoryPriority(a[0].category) - categoryPriority(b[0].category))
}
