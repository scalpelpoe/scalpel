/** A mod's text and regex in another client language. */
export interface LocalizedRegexMod {
  text: string
  regex: string
  searchText?: string
  /** False when the source had no translation and `text` is still English. */
  translated?: boolean
}

/** Swap in another client language's text and regex. Ids, rolls and tags stay, so
 *  selections and presets work in every language. */
export function localizeMods<T extends { id: number; text: string }>(
  mods: T[],
  localized: Record<number, LocalizedRegexMod>,
): Array<T & { searchText?: string; translated?: boolean }> {
  return mods.map((mod) => {
    const local = localized[mod.id]
    // The English text stays searchable, for players who know the mod by that name.
    return local ? { ...mod, translated: true, searchText: mod.text, ...local } : mod
  })
}
