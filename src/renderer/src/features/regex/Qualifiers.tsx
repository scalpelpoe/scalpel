import { atLeastRegex } from './number-regex'
import { MAP_REWARD_LABELS } from '@shared/data/regex/map-mods'
import { poe1ClientTokens, type MapQualifierId } from '@shared/data/regex/poe1-client-tokens'
import type { RegexLanguage } from '@shared/data/regex/regex-language'

export interface Qualifier {
  id: MapQualifierId
  label: string
  suffix: string
}

export type QualifierValues = Record<string, number | null>

export interface QualifierGroup {
  label: string
  icon: string
  defaultOpen: boolean
  qualifiers: Qualifier[]
}

export const QUALIFIER_GROUPS: QualifierGroup[] = [
  {
    label: 'General',
    icon: 'setting-config',
    defaultOpen: true,
    qualifiers: [
      // 3.30 replaced Item Quantity with Atlas Drops; the id stays 'quantity' so saved presets keep working.
      { id: 'quantity', label: MAP_REWARD_LABELS.quantity, suffix: '%' },
      { id: 'packsize', label: MAP_REWARD_LABELS.packsize, suffix: '%' },
      { id: 'morecurrency', label: MAP_REWARD_LABELS.morecurrency, suffix: '%' },
      // 3.30 replaced More Scarabs with More Threads; id kept for saved presets.
      { id: 'morescarabs', label: MAP_REWARD_LABELS.morescarabs, suffix: '%' },
      { id: 'moredivcards', label: 'More Divination Cards', suffix: '%' },
      { id: 'moremaps', label: MAP_REWARD_LABELS.moremaps, suffix: '%' },
      { id: 'rarity', label: MAP_REWARD_LABELS.rarity, suffix: '%' },
    ],
  },
  {
    label: 'Quality',
    icon: 'compass',
    defaultOpen: false,
    qualifiers: [
      { id: 'quality', label: 'Quality', suffix: '%' },
      { id: 'quality_packsize', label: 'Maven Quality - Pack Size', suffix: '%' },
      { id: 'quality_rarity', label: 'Maven Quality - Rarity', suffix: '%' },
      { id: 'quality_currency', label: 'Maven Quality - Currency', suffix: '%' },
      { id: 'quality_divination', label: 'Maven Quality - Divination Cards', suffix: '%' },
      { id: 'quality_scarab', label: 'Maven Quality - Threads', suffix: '%' },
    ],
  },
]

export const QUALIFIERS = QUALIFIER_GROUPS.flatMap((g) => g.qualifiers)

export function buildQualifierRegex(values: QualifierValues, lang: RegexLanguage = 'en'): string {
  const { qualifiers: fragments } = poe1ClientTokens(lang).map
  const parts: string[] = []
  for (const q of QUALIFIERS) {
    const val = values[q.id]
    if (val == null || val <= 0) continue
    parts.push(`"${fragments[q.id]}.*${atLeastRegex(val)}${q.suffix}"`)
  }
  return parts.join(' ')
}
