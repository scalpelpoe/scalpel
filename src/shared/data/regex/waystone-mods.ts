import { waystoneRegex, type WaystoneRegex } from './vendor/waystones/Waystone.Gen'
import { waystoneModsRUSSIAN } from './vendor/waystones/Waystone.RUSSIAN'
import { localizeMods } from './localized-mods'
import type { RegexLanguage } from './regex-language'
import { WAYSTONE_MODS_TR } from './tr/waystone-mods-tr'
import dangerData from './waystone-danger.json'
import bonusData from './waystone-rewards.json'

/** Either affix can be placed in the Want or Avoid column. */
export type WaystoneAffix = 'PREFIX' | 'SUFFIX'

export type WaystoneRewardId = 'packSize' | 'monsterEffectiveness' | 'monsterRarity' | 'itemRarity' | 'dropChance'
export type WaystoneRewards = Partial<Record<WaystoneRewardId, number>>
const bonuses: Readonly<Record<number, { type: string; rewards: WaystoneRewards }>> = bonusData.byId

/** Manually reviewed estimates at high rolls. Text fields reference Paraglide
 *  messages so translating a tooltip never changes the rating or preset IDs. */
export interface WaystoneRisk {
  level: 'lethal' | 'dangerous' | 'annoying' | 'mild'
  reason: string
  combination?: string
  mitigation?: string
}

// ExileData types are stable across roll tiers and client languages. New types
// have no entry until reviewed, even when their rewards are already known.
const riskByType = dangerData as Partial<Record<string, WaystoneRisk>>

export interface WaystoneMod {
  /** Stable id from the poe2.re token -- used for selection sets and presets. */
  id: number
  regex: string
  /** Display text in poe2.re's placeholder form (e.g. "Monsters deal #% of Damage as
   *  Extra Fire"). The vendor source joins the rare multi-line mod with `|`; the
   *  renderer splits on it. */
  text: string
  affix: WaystoneAffix
  risk?: WaystoneRisk
  rewards: WaystoneRewards
  /** Roll ranges per `#` placeholder in the mod text. Empty when the mod has no
   *  numeric component (e.g. "Players are periodically Cursed with Enfeeble"). */
  ranges: number[][]
  /** Discrete sample values seen in vendor data. Used by the regex engine to choose
   *  a default magnitude when the user selects the mod without a specific value. */
  values: number[]
  /** poe2.re affix tags (e.g. "map_key_high", "default"). Carried through for future
   *  grouping; not used by the engine. */
  tags: string[]
  /** Localized search keywords (used in TR mode so untranslated mods stay searchable). */
  searchText?: string
  /** Whether `text`/`regex` comes from an official localized client string. */
  translated?: boolean
}

/** Format the raw vendor text for display: the generated source uses `##%`/`##`
 *  placeholders for ranges; our ModList renderer expects single `#`. Collapse them and
 *  leave the `|` separator intact for the rare multi-line mod. */
function formatText(rawName: string): string {
  return rawName.replace(/##%/g, '#%').replace(/##/g, '#')
}

function tokensToMods(data: WaystoneRegex[]): WaystoneMod[] {
  return data.map((m) => ({
    id: m.id,
    regex: m.regex,
    text: formatText(m.name),
    affix: m.prefix ? 'PREFIX' : 'SUFFIX',
    risk: riskByType[bonuses[m.id]?.type],
    rewards: bonuses[m.id]?.rewards ?? {},
    ranges: m.ranges,
    values: m.values,
    tags: m.tags,
  }))
}

export const WAYSTONE_MODS: WaystoneMod[] = tokensToMods(waystoneRegex)

const WAYSTONE_MODS_BY_LANGUAGE: Record<RegexLanguage, WaystoneMod[]> = {
  en: WAYSTONE_MODS,
  ru: localizeMods(WAYSTONE_MODS, waystoneModsRUSSIAN),
  tr: localizeMods(WAYSTONE_MODS, WAYSTONE_MODS_TR),
}

export function getWaystoneMods(lang: RegexLanguage = 'en'): WaystoneMod[] {
  return WAYSTONE_MODS_BY_LANGUAGE[lang]
}
