import poe1Uniques from '@shared/data/items/unique-info.json'
import poe2Uniques from '@shared/data/items/unique-info-poe2.json'
import type { Game } from '../site/location'

// Background only: the unique lists are too big for the content script.

/** Base type -> the uniques on it. */
const UNIQUES: Record<Game, Record<string, string[]>> = { poe1: poe1Uniques, poe2: poe2Uniques }

/** Words people use for a kind of item -> the trade site's category id. */
const CATEGORY_WORDS: Array<{ words: string[]; category: string; game?: Game; gear?: false }> = [
  { words: ['ring', 'rings'], category: 'accessory.ring' },
  { words: ['amulet', 'amulets', 'ammy'], category: 'accessory.amulet' },
  { words: ['belt', 'belts'], category: 'accessory.belt' },
  { words: ['helmet', 'helmets', 'helm', 'helms'], category: 'armour.helmet' },
  {
    words: ['body armour', 'body armours', 'body armor', 'body armors', 'chest', 'chests'],
    category: 'armour.chest',
  },
  { words: ['gloves', 'glove'], category: 'armour.gloves' },
  { words: ['boots', 'boot'], category: 'armour.boots' },
  { words: ['shield', 'shields'], category: 'armour.shield' },
  { words: ['quiver', 'quivers'], category: 'armour.quiver' },
  { words: ['bow', 'bows'], category: 'weapon.bow' },
  { words: ['wand', 'wands'], category: 'weapon.wand' },
  { words: ['sceptre', 'sceptres'], category: 'weapon.sceptre' },
  { words: ['staff', 'staves'], category: 'weapon.staff' },
  { words: ['claw', 'claws'], category: 'weapon.claw' },
  { words: ['dagger', 'daggers'], category: 'weapon.dagger' },
  { words: ['warstaff', 'warstaves'], category: 'weapon.warstaff', game: 'poe1' },
  { words: ['quarterstaff', 'quarterstaves'], category: 'weapon.warstaff', game: 'poe2' },
  { words: ['crossbow', 'crossbows'], category: 'weapon.crossbow', game: 'poe2' },
  { words: ['spear', 'spears'], category: 'weapon.spear', game: 'poe2' },
  { words: ['focus', 'foci'], category: 'armour.focus', game: 'poe2' },
  { words: ['buckler', 'bucklers'], category: 'armour.buckler', game: 'poe2' },
  { words: ['jewel', 'jewels'], category: 'jewel' },
  { words: ['abyss jewel', 'abyss jewels'], category: 'jewel.abyss', game: 'poe1' },
  { words: ['flask', 'flasks'], category: 'flask', gear: false },
  { words: ['charm', 'charms'], category: 'flask.charm', game: 'poe2', gear: false },
  { words: ['tablet', 'tablets'], category: 'map.tablet', game: 'poe2', gear: false },
  // PoE2's maps are waystones, and people call them either.
  { words: ['waystone', 'waystones', 'map', 'maps'], category: 'map.waystone', game: 'poe2', gear: false },
]

/** Lower case, no accents or apostrophes, single spaces, and a space at each end so ` x ` matches whole words. */
export const normalizeTitle = (s: string): string =>
  ` ${s
    .normalize('NFD')
    .replace(/[\u0300-\u036f'\u2019]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `

interface Unique {
  name: string
  /** Null when the unique drops on more than one base: then the name alone is the search. */
  base: string | null
}

const uniqueIndex: Partial<Record<Game, Map<string, Unique>>> = {}

function uniquesOf(game: Game): Map<string, Unique> {
  const cached = uniqueIndex[game]
  if (cached) return cached
  const index = new Map<string, Unique>()
  for (const [base, names] of Object.entries(UNIQUES[game])) {
    for (const name of names) {
      const key = normalizeTitle(name)
      index.set(key, { name, base: index.has(key) ? null : base })
    }
  }
  uniqueIndex[game] = index
  return index
}

/** The one entry the title names. A phrase inside a longer match doesn't count; two different entries mean null. */
function onlyMatch<T>(title: string, phrases: Iterable<[string, T]>): T | null {
  const hits = [...phrases].filter(([p]) => title.includes(p)).sort((a, b) => b[0].length - a[0].length)
  const [best] = hits
  if (!best) return null
  let rest = title
  for (const [phrase, value] of hits) {
    if (!rest.includes(phrase)) continue
    if (value !== best[1]) return null
    rest = rest.split(phrase).join(' | ')
  }
  return best[1]
}

/**
 * A search for what a bookmark's title names: the unique, else rare gear of the one item kind.
 * For a legacy Better Trading search the site no longer has, whose filters are gone. It never
 * guesses stats, and returns null when the title names nothing, or more than one thing.
 */
export function queryFromTitle(game: Game, title: string): Record<string, unknown> | null {
  const text = normalizeTitle(title)
  const base = { status: { option: 'available' }, stats: [{ type: 'and', filters: [] }] }

  const unique = onlyMatch(text, uniquesOf(game))
  if (unique) return { ...base, name: unique.name, ...(unique.base ? { type: unique.base } : {}) }

  const kinds = CATEGORY_WORDS.filter((c) => !c.game || c.game === game)
  const kind = onlyMatch(
    text,
    kinds.flatMap((c) => c.words.map((w): [string, (typeof kinds)[number]] => [normalizeTitle(w), c])),
  )
  if (!kind) return null
  const rarity = kind.gear === false ? {} : { rarity: { option: 'rare' } }
  return { ...base, filters: { type_filters: { filters: { category: { option: kind.category }, ...rarity } } } }
}
