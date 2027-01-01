/** Language of the game client the regex is for. Not every game or tab has all of them. */
export type RegexLanguage = 'en' | 'ru' | 'tr'

export const REGEX_LANGUAGES: Record<1 | 2, readonly RegexLanguage[]> = { 1: ['en', 'ru'], 2: ['en', 'ru', 'tr'] }

/** The player's pick, if that game has it. Until they pick, only Turkish follows the app's
 *  own language: many Russian players run the game in English, because price checks need it. */
export function resolveRegexLanguage(version: 1 | 2, picked: string, appLocale: string): RegexLanguage {
  const has = (lang: string): RegexLanguage | undefined => REGEX_LANGUAGES[version].find((l) => l === lang)
  return has(picked) ?? (appLocale === 'tr' ? has('tr') : undefined) ?? 'en'
}

const TR_DIACRITIC_MAP: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  İ: 'i',
  i: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
}

/** Normalize text for case-insensitive + Turkish diacritic-tolerant search.
 *  Produces a lowercased ASCII-folded string so both "yoltası"/"yoltaşı" and
 *  "İsabet"/"isabet" match seamlessly. */
export function normalizeTurkishSearch(input: string): string {
  return input
    .toLocaleLowerCase('tr')
    .replace(/[çğıİiöşüâîû]/g, (ch) => TR_DIACRITIC_MAP[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

/** Returns true if every whitespace-separated token in `query` appears in at
 *  least one of `fields` (comparing both raw Turkish lowercase and ASCII-folded
 *  forms so accented and unaccented queries both match). */
export function matchesLocalizedSearch(query: string, ...fields: Array<string | undefined>): boolean {
  const trimmed = query.trim()
  if (!trimmed) return true

  const normQuery = normalizeTurkishSearch(trimmed)
  if (!normQuery) return true
  const terms = normQuery.split(/\s+/).filter(Boolean)

  const haystack = fields
    .filter((f): f is string => typeof f === 'string' && f.length > 0)
    .map((f) => `${f.toLocaleLowerCase('tr')} ${normalizeTurkishSearch(f)}`)
    .join(' | ')

  if (!haystack) return false
  return terms.every((term) => haystack.includes(term))
}
