import type { MapStateSettings } from '@shared/data/regex/map-state'
import { poe1ClientTokens, type Poe1ClientTokens } from '@shared/data/regex/poe1-client-tokens'
import type { RegexLanguage } from '@shared/data/regex/regex-language'

/** Port of poe.re's addRarityRegex (see __fixtures__/poere/MapStateOutput.ts), operating
 *  on MapStateSettings instead of discrete args. All-three-selected + include, or
 *  none-selected, emits no constraint. */
function buildRarityRegex(s: MapStateSettings, t: Poe1ClientTokens['map']): string {
  const { rarityPrefix } = t
  if (s.rarityNormal && s.rarityMagic && s.rarityRare) {
    return s.rarityInclude ? '' : `"!${rarityPrefix}(${t.normal}|${t.magic}|${t.rare})"`
  }
  const normalToken = s.rarityNormal ? t.normal : ''
  const magicToken = s.rarityMagic ? t.magic : ''
  const rareToken = s.rarityRare ? t.rare : ''
  const result = [normalToken, magicToken, rareToken].filter((e) => e.length > 0).join('|')

  const excludePrefix = s.rarityInclude ? '' : '!'
  if (result.length === 0) return ''
  if (result.length === 1) return `"${excludePrefix}${rarityPrefix}${result}"`
  return `"${excludePrefix}${rarityPrefix}(${result})"`
}

/** Port of poe.re's Maps "Map State" filters (rarity + corrupted + unidentified). See
 *  __fixtures__/poere/MapStateOutput.ts for the byte-parity reference. Joined
 *  rarity/corrupted/unidentified, space-separated, empty parts dropped. */
export function buildMapStateRegex(s: MapStateSettings, lang: RegexLanguage = 'en'): string {
  const t = poe1ClientTokens(lang).map
  const rarity = buildRarityRegex(s, t)
  const corrupted = s.corrupted === 'off' ? '' : s.corrupted === 'include' ? t.corrupted : `!${t.corrupted}`
  const unidentified =
    s.unidentified === 'off' ? '' : s.unidentified === 'include' ? t.unidentified : `!${t.unidentified}`
  return [rarity, corrupted, unidentified].filter(Boolean).join(' ')
}
