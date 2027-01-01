export interface RegexPresetTag {
  text: string
  color: string
  source?: 'qualifier' | 'avoid' | 'want' | 'custom' | 'flask'
  sourceId?: string | number
}

export interface RegexPreset {
  id: string
  name?: string
  color?: string
  favorite?: boolean
  generator?: string
  tags?: RegexPresetTag[]
  avoid: number[]
  want: number[]
  wantMode: 'any' | 'all'
  qualifiers: Record<string, number>
  wantValues?: Record<number, number>
  avoidValues?: Record<number, number>
  nightmare: boolean
  customRegex?: string
  regex?: string
  /** Game client language `regex` was built for. Missing means English. */
  regexLang?: import('../data/regex/regex-language').RegexLanguage
  selectedPrefix?: string[]
  selectedSuffix?: string[]
  flaskIlevel?: number
  flaskHighestOnly?: boolean
  flaskMatchBoth?: boolean
  flaskMatchOpen?: boolean
  flaskIgnoreEffectTiers?: boolean
  itemCrafting?: import('../data/regex/items-state').ItemsState
  beast?: import('../data/regex/beast-state').BeastState
  mapState?: import('../data/regex/map-state').MapStateSettings
}

/** A regex-tab mod sent to trade search. `min` is its slider value; absent means any roll. */
export interface RegexTradeMod {
  text: string
  min?: number
}
