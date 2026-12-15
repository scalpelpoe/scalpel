import { relicRegex, type RelicRegex } from './vendor/relics/Relic.Gen'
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

export function getRelicMods(lang: RegexLanguage = 'en'): RelicMod[] {
  if (lang === 'en') return RELIC_MODS
  return RELIC_MODS.map((m) => {
    const tr = RELIC_MODS_TR[m.id]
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
