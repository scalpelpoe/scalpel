import type { StatFilter } from '../../features/price-check/types'
import type { Listing } from '../trade-types'

type ItemData = NonNullable<Listing['itemData']>
type Domain =
  | 'implicit'
  | 'enchant'
  | 'rune'
  | 'bonded'
  | 'explicit'
  | 'crafted'
  | 'fractured'
  | 'desecrated'
  | 'mutated'
export type ModComparison = 'extra' | 'matched' | { direction: 'up' | 'down'; original: number }

interface ListingMod {
  text: string
  domain: Domain
  comparison?: ModComparison
}

export interface ModSearch {
  byId: Map<string, StatFilter>
  byText: Map<string, string>
  contributors: Set<string>
  /** Local mods already counted by an enabled defence or weapon total. */
  covered: RegExp[]
}

// For responses without a hash, match the whole line within its mod family.
// Keep '%' and the wording so flat and increased evasion remain distinct.
function pattern(text: string): string {
  return text
    .replace(/\s*\((?:fractured|crafted|implicit|enchant|rune)\)$/i, '')
    .replace(/[+-]?(?:\d+(?:\.\d+)?|#)/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

// Local mods that feed each defence / weapon total, in pattern() form. The matcher
// leaves these rows unchecked because the total searches them, so a listing line
// that feeds an enabled total is part of the search, not an extra.
const increased = (stats: string): RegExp => new RegExp(`^#% (?:increased|reduced) (?:${stats})$`)
const ATTACK_SPEED = increased('attack speed')
const PHYSICAL_DAMAGE = [increased('physical damage'), /^adds # to # physical damage$/]
const ELEMENTAL_DAMAGE = [/^adds # to # (?:fire|cold|lightning) damage$/]
const CHAOS_DAMAGE = [/^adds # to # chaos damage$/]
const ALL_DAMAGE = [...PHYSICAL_DAMAGE, ...ELEMENTAL_DAMAGE, ...CHAOS_DAMAGE]
const TOTAL_SOURCES: Record<string, RegExp[]> = {
  'defence.armour': [
    /^# to armour$/,
    increased('armour|armour and evasion|armour and energy shield|armour, evasion and energy shield'),
  ],
  'defence.evasion': [
    /^# to evasion rating$/,
    increased('evasion rating|armour and evasion|evasion and energy shield|armour, evasion and energy shield'),
  ],
  'defence.energy_shield': [
    /^# to maximum energy shield$/,
    increased('energy shield|armour and energy shield|evasion and energy shield|armour, evasion and energy shield'),
  ],
  'defence.ward': [/^# to (?:maximum )?(?:runic )?ward$/, increased('(?:maximum )?(?:runic )?ward')],
  'defence.block': [increased('block chance|chance to block'), /^#% chance to block(?: \(shields\))?$/],
  'weapon.damage': ALL_DAMAGE,
  'weapon.pdps': [...PHYSICAL_DAMAGE, ATTACK_SPEED],
  'weapon.edps': [...ELEMENTAL_DAMAGE, ATTACK_SPEED],
  'weapon.cdps': [...CHAOS_DAMAGE, ATTACK_SPEED],
  'weapon.dps': [...ALL_DAMAGE, ATTACK_SPEED],
  'weapon.aps': [ATTACK_SPEED],
  'weapon.crit': [increased('critical (?:strike|hit) chance'), /^#% to critical (?:strike|hit) chance$/],
}

/** Built once for a successful search. The user can edit the next query while
 *  paging through these results, so never consult the live checkbox state. */
export function buildModSearch(filters: StatFilter[], dropped: string[] = []): ModSearch | undefined {
  const byId = new Map<string, StatFilter>()
  const byText = new Map<string, string>()
  const contributors = new Set<string>()
  const unid = filters.some((f) => f.enabled && f.id === 'misc.identified')
  for (const f of filters) {
    if (unid && !['implicit', 'enchant', 'rune'].includes(f.type)) continue
    if (f.type === 'pseudo') {
      if (!f.enabled || dropped.includes(f.id)) continue
      for (const stat of f.weightFilters ?? []) contributors.add(stat.id)
    } else if (['explicit', 'crafted', 'fractured', 'implicit', 'enchant', 'rune'].includes(f.type)) {
      // The source rows of an enabled pseudo can be unchecked. Keep their
      // text for hashless results without treating them as direct searches.
      const key = `${f.type}:${pattern(f.text)}`
      if (f.enabled || !byText.has(key)) byText.set(key, f.id)
      if (f.enabled) byId.set(f.id, f)
    }
  }
  // A total replaces its source filters by default. If the same individual
  // stat is on both items, compare their actual rolls, never the pseudo sum.
  if (contributors.size) {
    for (const f of filters) {
      if (contributors.has(f.id) && !byId.has(f.id)) byId.set(f.id, f)
    }
  }
  const covered = filters.flatMap((f) => (f.enabled ? (TOTAL_SOURCES[f.id] ?? []) : []))
  return byId.size || contributors.size ? { byId, byText, contributors, covered } : undefined
}

// Only compare simple rolls with a known direction. A larger number can be
// a drawback, a threshold, or one endpoint of a damage range.
const HIGHER_IS_BETTER = [
  /^#% to (?:all )?(?:fire|cold|lightning|chaos|elemental)(?: and (?:fire|cold|lightning|chaos))? resistances?$/,
  /^# to (?:maximum life|maximum mana|maximum energy shield|armour|evasion rating|ward|accuracy rating)$/,
  /^# to (?:all attributes|(?:strength|dexterity|intelligence)(?: and (?:strength|dexterity|intelligence))?)$/,
  /^#% increased (?:armour|evasion rating|energy shield|maximum energy shield|maximum life|maximum mana|movement speed|attack speed|cast speed|critical strike chance|rarity of items found)$/,
]

function compareRoll(f: StatFilter, text: string): ModComparison {
  if (f.value == null || f.option != null || f.aggregated) return 'matched'
  // Fixed within one tier doesn't mean fixed across tiers. Boots can go
  // from 30% movement speed (T2, 30–30) to 35% (T1, 35–35).
  if (f.fixedRoll && f.modTier == null) return 'matched'
  const key = pattern(text)
  if (key !== pattern(f.text) || !HIGHER_IS_BETTER.some((re) => re.test(key))) return 'matched'
  const roll = parseFloat(text)
  if (!Number.isFinite(roll) || roll === f.value) return 'matched'
  return { direction: roll > f.value ? 'up' : 'down', original: f.value }
}

function compareMod(search: ModSearch, domain: Domain, text: string, id?: string): ModComparison {
  const result = compareSearchedMod(search, domain, text, id)
  if (result !== 'extra') return result
  const key = pattern(text)
  return search.covered.some((re) => re.test(key)) ? 'matched' : 'extra'
}

function compareSearchedMod(search: ModSearch, domain: Domain, text: string, id?: string): ModComparison {
  // Foulborn and desecrated lines are searched as explicits. A fractured
  // line can carry the original explicit hash even on a fractured.* query.
  const family = domain === 'mutated' || domain === 'desecrated' ? 'explicit' : domain
  const stat = id ?? search.byText.get(`${family}:${pattern(text)}`)
  if (!stat) return 'extra'
  const filter = search.byId.get(stat.replace(/^[^.]+\./, `${family}.`)) ?? search.byId.get(stat)
  if (filter && (filter.option == null || pattern(filter.text) === pattern(text))) return compareRoll(filter, text)
  // Presence-only lines such as "Immune to Chill" can appear under a
  // different id. An exact label is enough here, never for a numeric roll.
  if (!filter && id && !/\d/.test(text)) {
    const labelId = search.byText.get(`${family}:${pattern(text)}`)
    const presence = labelId && search.byId.get(labelId)
    if (presence && presence.value == null && presence.option == null) return 'matched'
  }
  // A resistance total can be satisfied by a different mix of elements. Its
  // contributors are searched, but no individual roll is comparable to the sum.
  if (search.contributors.has(stat.replace(/^(?:fractured|desecrated|mutated)\./, 'explicit.'))) return 'matched'
  return 'extra'
}

export function listingMods(data: ItemData, search?: ModSearch, hideBondedMods = false) {
  const line = (domain: Domain, text: string): ListingMod => ({
    text,
    domain,
    comparison: search && compareMod(search, domain, text, data.modStatIds?.[domain]?.[text]),
  })
  const explicit = (data.explicitMods ?? []).map((text) => {
    if (data.foulbornMods?.includes(text)) return line('mutated', text)
    if (data.fracturedMods?.includes(text)) return line('fractured', text)
    if (data.craftedMods?.includes(text)) return line('crafted', text)
    if (data.desecratedMods?.includes(text)) return line('desecrated', text)
    return line('explicit', text)
  })
  const order = (mod: ListingMod): number => {
    if (mod.domain === 'fractured') return 0
    const tier = data.modTiers?.[mod.text]?.tier
    return tier?.startsWith('P') ? 1 : tier?.startsWith('S') ? 2 : 3
  }
  // Trade2 puts conditional Bonded bonuses in the same array as ordinary
  // runes. The fetch mapper has already resolved [ShamanOnlyMods|Bonded].
  const rune: ListingMod[] = []
  for (const text of data.runeMods ?? []) {
    if (/^\s*Bonded\s*:/i.test(text)) {
      if (!hideBondedMods) rune.push({ domain: 'bonded', text })
    } else {
      rune.push(line('rune', text))
    }
  }
  const groups = {
    enchant: (data.enchantMods ?? []).map((text) => line('enchant', text)),
    rune,
    implicit: (data.implicitMods ?? []).map((text) => line('implicit', text)),
    explicit: explicit.sort((a, b) => order(a) - order(b)),
  }
  // Missing metadata or a search with no corresponding visible lines should
  // never paint the entire item as extra.
  if (search) {
    const lines = Object.values(groups).flat()
    if (lines.every((mod) => !mod.comparison || mod.comparison === 'extra')) {
      for (const mod of lines) mod.comparison = undefined
    }
  }
  return groups
}
