import { waystoneRegex, type WaystoneRegex } from './vendor/waystones/Waystone.Gen'
import type { RegexLanguage } from './regex-language'
import { WAYSTONE_MODS_TR } from './tr/waystone-mods-tr'
import type { Danger } from './map-mods'
import bonusData from './waystone-rewards.json'

/** Either affix can be placed in the Want or Avoid column. */
export type WaystoneAffix = 'PREFIX' | 'SUFFIX'

export type WaystoneRewardId = 'packSize' | 'monsterEffectiveness' | 'monsterRarity' | 'itemRarity' | 'dropChance'
export type WaystoneRewards = Partial<Record<WaystoneRewardId, number>>
const bonuses: Readonly<Record<number, { type: string; rewards: WaystoneRewards }>> = bonusData.byId

// Rate each modifier on its own at high rolls. The picker calls out risky pairs
// and build-specific effects separately. New types stay unrated until reviewed.
const dangerByType: Partial<Record<string, Danger>> = {
  MapPlayerMaximumResists: 'lethal',
  MapMonstersElementalPenetration: 'lethal',
  MapPlayerRecoveryRate: 'lethal',
  MapMonsterSpeedIncrease: 'lethal',

  MapMonsterCritIncrease: 'dangerous',
  MapMonsterDamageIncrease: 'dangerous',
  MapMonsterDamageAsChaos: 'dangerous',
  MapMonsterDamageAsCold: 'dangerous',
  MapMonsterDamageAsFire: 'dangerous',
  MapMonsterDamageAsLightning: 'dangerous',
  MapPlayerElementalWeakness: 'dangerous',
  MapPlayerTemporalChains: 'dangerous',
  MapSpreadShockedGround: 'dangerous',
  MapMonsterArmourBreak: 'dangerous',
  MapMonsterElementAilmentChance: 'dangerous',

  MapPlayerEnfeeble: 'annoying',
  MapPlayerCooldownRecovery: 'annoying',
  MapPlayerFlaskChargeGain: 'annoying',
  MapSpreadChilledGround: 'annoying',
  MapSpreadBurningGround: 'annoying',
  MapMonsterStunBuildup: 'annoying',
  MapMonsterPoisoning: 'annoying',
  MapMonsterBleeding: 'annoying',
  MapMonsterElementalResistances: 'annoying',
  MapMonsterEvasive: 'annoying',

  MapMonsterAccuracy: 'mild',
  MapMonsterArmoured: 'mild',
  MapMonsterLifeIncrease: 'mild',
  MapMonsterEnergyShield: 'mild',
  MapMonsterStunAilmentThreshold: 'mild',
  MapMonstersBaseSelfCriticalMultiplier: 'mild',
  MapMonstersCurseEffectOnSelf: 'mild',
}

export interface WaystoneMod {
  /** Stable id from the poe2.re token -- used for selection sets and presets. */
  id: number
  regex: string
  /** Display text in poe2.re's placeholder form (e.g. "Monsters deal #% of Damage as
   *  Extra Fire"). The vendor source joins the rare multi-line mod with `|`; the
   *  renderer splits on it. */
  text: string
  affix: WaystoneAffix
  /** ExileData type stays the same across client languages and roll tiers. */
  modType?: string
  danger: Danger | undefined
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
    modType: bonuses[m.id]?.type,
    danger: dangerByType[bonuses[m.id]?.type],
    rewards: bonuses[m.id]?.rewards ?? {},
    ranges: m.ranges,
    values: m.values,
    tags: m.tags,
  }))
}

export const WAYSTONE_MODS: WaystoneMod[] = tokensToMods(waystoneRegex)

export function getWaystoneMods(lang: RegexLanguage = 'en'): WaystoneMod[] {
  if (lang === 'en') return WAYSTONE_MODS
  return WAYSTONE_MODS.map((m) => {
    const tr = WAYSTONE_MODS_TR[m.id]
    if (!tr) return m
    return {
      ...m,
      text: tr.text,
      regex: tr.regex,
      searchText: tr.searchText,
      translated: tr.translated,
    }
  })
}
