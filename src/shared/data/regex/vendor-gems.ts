import { regexGems } from './vendor/gems/Generated.Gems.English'
import { regexGemsRUSSIAN } from './vendor/gems/Generated.Gems.RUSSIAN'
import type { RegexLanguage } from './regex-language'
import { localizeMods } from './localized-mods'

export interface VendorGem {
  id: number
  text: string
  regex: string
  /** Socket colour: r, g, b or w. */
  color: string
  searchText?: string
}

const ENGLISH: VendorGem[] = regexGems.tokens.map((token) => ({
  id: token.id,
  text: token.rawText.replace(/\|/g, ' '),
  regex: token.regex,
  color: token.options.c,
}))

/** A few gems have no Russian entry upstream and keep their English one. */
const RUSSIAN: VendorGem[] = localizeMods(
  ENGLISH,
  Object.fromEntries(
    regexGemsRUSSIAN.tokens.map((token) => [token.id, { text: token.rawText.replace(/\|/g, ' '), regex: token.regex }]),
  ),
)

export function getVendorGems(lang: RegexLanguage = 'en'): VendorGem[] {
  return lang === 'ru' ? RUSSIAN : ENGLISH
}
