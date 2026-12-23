import type { RegistryEntry } from '@shared/plugin-registry-types'
import type { GameVariant } from '@shared/types'

type SearchableEntry = Pick<RegistryEntry, 'name' | 'description' | 'poeVersions'>

/** Name hits always outrank description hits: the gap is wider than the whole
 *  range `scoreWord` can return. */
const NAME_BONUS = 100

/** Lowercase, accent-free words. The dotless i is folded by hand because it has
 *  no decomposition, and a Turkish keyboard types it for every plain "i". */
function toWords(text: string): string[] {
  return (
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/ı/g, 'i')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}

/** Pull "poe1" / "poe 2" out of the query words. They name a game rather than
 *  text to look for: as plain terms "poe1" is one typo away from "PoE2". */
function splitGames(words: string[]): { games: GameVariant[]; terms: string[] } {
  const games: GameVariant[] = []
  const terms: string[] = []
  for (let i = 0; i < words.length; i++) {
    const spaced = words[i] === 'poe' && (words[i + 1] === '1' || words[i + 1] === '2')
    const word = spaced ? words[i] + words[++i] : words[i]
    if (word === 'poe1') games.push(1)
    else if (word === 'poe2') games.push(2)
    else terms.push(word)
  }
  return { games, terms }
}

/** Games named in the query. They take over from the game chips. */
export function gamesInQuery(query: string): GameVariant[] {
  return splitGames(toWords(query)).games
}

/** Typos forgiven for a term. Short terms get none, one edit there reaches
 *  unrelated words ("map" -> "tap"). */
function allowedTypos(term: string): number {
  if (term.length < 4) return 0
  return term.length < 8 ? 1 : 2
}

/** Fewest edits (insert, delete, replace, swap neighbours) turning `term` into
 *  any prefix of `word`, so a typo is forgiven before the word is fully typed. */
function prefixDistance(term: string, word: string): number {
  let beforePrev: number[] = []
  let prev = Array.from({ length: word.length + 1 }, (_, j) => j)
  for (let i = 1; i <= term.length; i++) {
    const row = [i]
    for (let j = 1; j <= word.length; j++) {
      const cost = term[i - 1] === word[j - 1] ? 0 : 1
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && term[i - 1] === word[j - 2] && term[i - 2] === word[j - 1]) {
        row[j] = Math.min(row[j], beforePrev[j - 2] + 1)
      }
    }
    beforePrev = prev
    prev = row
  }
  return Math.min(...prev)
}

/** Abbreviation match: the term's letters appear in order, from the first letter
 *  of the word ("crncy" -> "currency"). At least half the word has to be typed,
 *  otherwise a few letters would match most long words. */
function isAbbreviation(term: string, word: string): boolean {
  if (term.length < 3 || term[0] !== word[0] || term.length * 2 < word.length) return false
  let matched = 0
  for (const ch of word) if (ch === term[matched]) matched++
  return matched === term.length
}

/** 0 means no match; higher is a closer match. */
function scoreWord(term: string, word: string): number {
  if (word === term) return 50
  if (word.startsWith(term)) return 40
  if (term.length > 1 && word.includes(term)) return 30
  if (isAbbreviation(term, word)) return 20
  const typos = allowedTypos(term)
  if (typos > 0) {
    const distance = prefixDistance(term, word)
    if (distance <= typos) return 15 - distance
  }
  return 0
}

function scoreWords(term: string, words: string[]): number {
  return words.reduce((best, word) => Math.max(best, scoreWord(term, word)), 0)
}

/** Entries that run on `game`, including those that support both games. An
 *  omitted or empty `poeVersions` means both; a null `game` means no filter. */
export function filterByGame<T extends Pick<RegistryEntry, 'poeVersions'>>(
  entries: T[],
  game: GameVariant | null,
): T[] {
  if (game === null) return entries
  return entries.filter((e) => !e.poeVersions?.length || e.poeVersions.includes(game))
}

/** Fuzzy-filter registry entries by name and description, best match first.
 *  Every word of the query has to match somewhere; ties keep registry order.
 *  `game` is the active chip; a game in the query ("poe2 prices") replaces it. */
export function searchPlugins<T extends SearchableEntry>(
  entries: T[],
  query: string,
  game: GameVariant | null = null,
): T[] {
  const { games, terms } = splitGames(toWords(query))
  const candidates = games.length > 0 ? games.reduce<T[]>(filterByGame, entries) : filterByGame(entries, game)
  if (terms.length === 0) return candidates

  const ranked: Array<{ entry: T; score: number }> = []
  for (const entry of candidates) {
    const nameWords = toWords(entry.name)
    // Joined and initials forms cover "stashninja" and "cer".
    const nameForms = [...nameWords, nameWords.join(''), nameWords.map((w) => w[0]).join('')]
    const descriptionWords = toWords(entry.description)

    let total = 0
    for (const term of terms) {
      const nameScore = scoreWords(term, nameForms)
      const score = nameScore > 0 ? nameScore + NAME_BONUS : scoreWords(term, descriptionWords)
      if (score === 0) {
        total = 0
        break
      }
      total += score
    }
    if (total > 0) ranked.push({ entry, score: total })
  }
  return ranked.sort((a, b) => b.score - a.score).map((r) => r.entry)
}
