import type { RegexLanguage } from '@shared/data/regex/regex-language'
import { RARITY_TOKENS_TR } from '@shared/data/regex/tr/poe2-tokens-tr'

/** Faithful port of poe2.re's generateRarityRegex (src/lib/GenerateRarityRegex.ts).
 *  Shared by the tablet and waystone engines. Output: `"y: n"`, `"y: (n|m)"`, ...;
 *  all-three-or-none selected -> null (no constraint). */
export interface RaritySettings {
  normal: boolean
  magic: boolean
  rare: boolean
}

export function generateRarityRegex(settings: RaritySettings, lang: RegexLanguage = 'en'): string | null {
  if ((settings.normal && settings.magic && settings.rare) || (!settings.normal && !settings.magic && !settings.rare)) {
    return null
  }
  const tokens = lang === 'tr' ? RARITY_TOKENS_TR : { prefix: 'y: ', normal: 'n', magic: 'm', rare: 'r' }
  const normalRegex = settings.normal ? tokens.normal : ''
  const magicRegex = settings.magic ? tokens.magic : ''
  const rareRegex = settings.rare ? tokens.rare : ''
  const result = [normalRegex, magicRegex, rareRegex].filter((e) => e.length > 0).join('|')

  if (result.length === 0) return null
  if (result.length === 1 || !result.includes('|')) return `"${tokens.prefix}${result}"`
  return `"${tokens.prefix}(${result})"`
}
