import { relicRegex, type RelicRegex } from './vendor/relics/Relic.Gen'
import { relicModsRUSSIAN } from './vendor/relics/Relic.RUSSIAN'
import { localizeMods } from './localized-mods'
import type { RegexLanguage } from './regex-language'
import { RELIC_MODS_TR } from './tr/relic-mods-tr'

/** PoE2 relic affix type. Drives the Prefixes / Suffixes display groups. */
export type RelicAffix = 'PREFIX' | 'SUFFIX'

export interface RelicMod {
  /** Stable content-hash id from the build script -- used for selection sets and presets. */
  id: number
  regex: string
  /** Display text in placeholder form (e.g. "#% increased Movement Speed"). */
  text: string
  affix: RelicAffix
  /** Roll ranges per `#` placeholder. Empty for the two non-numeric relic mods. */
  ranges: number[][]
  /** Discrete sample values from upstream. Not used by the engine but carried through. */
  values: number[]
  searchText?: string
  translated?: boolean
}

/** Collapse the generated `##%`/`##` placeholders to single `#%`/`#` for display,
 *  matching waystone-mods.ts. */
function formatText(rawName: string): string {
  return rawName.replace(/##%/g, '#%').replace(/##/g, '#')
}

function tokensToMods(data: RelicRegex[]): RelicMod[] {
  return data.map((m) => ({
    id: m.id,
    regex: m.regex,
    text: formatText(m.name),
    affix: m.affix,
    ranges: m.ranges,
    values: m.values,
  }))
}

export const RELIC_MODS: RelicMod[] = tokensToMods(relicRegex)

const RELIC_MODS_BY_LANGUAGE: Record<RegexLanguage, RelicMod[]> = {
  en: RELIC_MODS,
  ru: localizeMods(RELIC_MODS, relicModsRUSSIAN),
  tr: localizeMods(RELIC_MODS, RELIC_MODS_TR),
}

export function getRelicMods(lang: RegexLanguage = 'en'): RelicMod[] {
  return RELIC_MODS_BY_LANGUAGE[lang]
}
