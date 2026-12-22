import type { Game } from '../site/location'
import type { SearchIconRequest } from '../site/search-icons-client'
import { decodeQuerySlug } from '../site/slug'
import { normalizeTitle, queryFromTitle } from './rebuild-query'

/** Item name -> art URL (`@scalpel/item-data`, the same map Scalpel uses). */
export type ItemIcons = Record<string, string>

export interface SearchIconDeps {
  loadIcons(game: Game): Promise<ItemIcons>
}

/** One base to stand for each trade category, picked to read at 22px on the dark panel. Categories we have no art for are left out. */
export const CATEGORY_ART: Record<Game, Record<string, string>> = {
  poe1: {
    'accessory.ring': 'Iolite Ring',
    'accessory.amulet': 'Gold Amulet',
    'accessory.belt': 'Vanguard Belt',
    'armour.helmet': 'Gilded Sallet',
    'armour.chest': 'Full Wyrmscale',
    'armour.gloves': 'Chimerascale Gauntlets',
    'armour.boots': 'Legion Boots',
    'armour.shield': 'Scarlet Round Shield',
    'armour.quiver': 'Heavy Arrow Quiver',
    'weapon.bow': 'Hedron Bow',
    'weapon.wand': 'Convoking Wand',
    'weapon.sceptre': 'Carnal Sceptre',
    'weapon.staff': 'Gnarled Branch',
    'weapon.warstaff': 'Potentiality Rod',
    'weapon.claw': 'Imperial Claw',
    'weapon.dagger': 'Glass Shank',
    'weapon.runedagger': 'Royal Skean',
    'weapon.oneaxe': 'Cleaver',
    'weapon.onemace': 'Stone Hammer',
    'weapon.onesword': 'Elegant Sword',
    'weapon.twoaxe': 'Gilded Axe',
    'weapon.twomace': 'Totemic Maul',
    'weapon.twosword': 'Ezomyte Blade',
    jewel: 'Cobalt Jewel',
    'jewel.base': 'Cobalt Jewel',
    'jewel.abyss': 'Searching Eye Jewel',
    'jewel.cluster': 'Large Cluster Jewel',
    flask: 'Granite Flask',
    tincture: 'Prismatic Tincture',
    map: 'Map (Tier 16)',
  },
  poe2: {
    'accessory.ring': 'Amethyst Ring',
    'accessory.amulet': 'Gold Amulet',
    'accessory.belt': 'Plate Belt',
    'armour.helmet': 'Imperial Greathelm',
    'armour.chest': 'Smuggler Coat',
    'armour.gloves': 'Gold Gloves',
    'armour.boots': 'Noble Sabatons',
    'armour.shield': 'Hardwood Targe',
    'armour.quiver': 'Primed Quiver',
    'armour.focus': 'Hallowed Focus',
    'armour.buckler': 'Jingling Buckler',
    'weapon.bow': 'Gemini Bow',
    'weapon.wand': 'Volatile Wand',
    'weapon.sceptre': 'Wrath Sceptre',
    'weapon.staff': 'Pyrophyte Staff',
    'weapon.warstaff': 'Crescent Quarterstaff',
    'weapon.crossbow': 'Construct Crossbow',
    'weapon.spear': 'Flying Spear',
    'weapon.onemace': 'Construct Hammer',
    'weapon.twomace': 'Oak Greathammer',
    'weapon.talisman': 'Familial Talisman',
    jewel: 'Emerald',
    flask: 'Ultimate Life Flask',
    'flask.life': 'Ultimate Life Flask',
    'flask.mana': 'Lesser Mana Flask',
    'flask.charm': 'Stone Charm',
    'map.tablet': 'Abyss Tablet',
    'map.waystone': 'Waystone (Tier 15)',
  },
}

const own = (o: Record<string, string>, k: unknown): string | null =>
  typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : null

/** A query's `name`, `type` or a filter: a plain string, or `{ option }`. */
const optionOf = (v: unknown): unknown => (typeof v === 'object' && v !== null ? (v as { option?: unknown }).option : v)

/** The searched item's own art, then its base's, then its category's. */
function fromQuery(game: Game, icons: ItemIcons, query: unknown): string | null {
  if (typeof query !== 'object' || query === null) return null
  const q = query as {
    name?: unknown
    type?: unknown
    filters?: { type_filters?: { filters?: { category?: unknown } } }
  }
  return (
    own(icons, optionOf(q.name)) ??
    own(icons, optionOf(q.type)) ??
    (optionOf(q.type) === 'Map' ? own(icons, CATEGORY_ART[game].map) : null) ??
    own(icons, own(CATEGORY_ART[game], optionOf(q.filters?.type_filters?.filters?.category)))
  )
}

const phraseIndex = new WeakMap<ItemIcons, Map<string, string>>()

/** The longest item name in the title. A one-word name only counts when it is the whole title. */
function fromPhrase(icons: ItemIcons, title: string): string | null {
  let index = phraseIndex.get(icons)
  if (!index) {
    index = new Map(Object.entries(icons).map(([name, url]) => [normalizeTitle(name), url]))
    phraseIndex.set(icons, index)
  }
  const words = normalizeTitle(title).trim().split(' ')
  for (let len = words.length; len > 0; len--) {
    if (len === 1 && words.length > 1) return null
    for (let at = 0; at + len <= words.length; at++) {
      const url = index.get(` ${words.slice(at, at + len).join(' ')} `)
      if (url) return url
    }
  }
  return null
}

/** PoE1 only: PoE2's maps are waystones, which `queryFromTitle` knows. */
const mapFromTitle = (game: Game, icons: ItemIcons, title: string): string | null =>
  game === 'poe1' && / maps? /.test(normalizeTitle(title)) ? own(icons, CATEGORY_ART.poe1.map) : null

export function pickIcon(game: Game, icons: ItemIcons, title: string, query: unknown): string | null {
  const searched = fromQuery(game, icons, query)
  if (searched) return searched
  const named = queryFromTitle(game, title)
  const unique = named && 'name' in named ? fromQuery(game, icons, named) : null
  return unique ?? fromPhrase(icons, title) ?? fromQuery(game, icons, named) ?? mapFromTitle(game, icons, title)
}

/** Art for each search, in order. */
export async function resolveSearchIcons(
  searches: SearchIconRequest[],
  deps: SearchIconDeps,
): Promise<Array<string | null>> {
  return Promise.all(
    searches.map(async (s) => {
      const [icons, query] = await Promise.all([deps.loadIcons(s.game), s.query ?? decodeQuerySlug(s.slug)])
      return pickIcon(s.game, icons, s.title, query)
    }),
  )
}

/** Reads each game's map once; a failed read is tried again next time. */
export function createIconLoader(read: (game: Game) => Promise<unknown>): SearchIconDeps['loadIcons'] {
  const loads: Partial<Record<Game, Promise<ItemIcons>>> = {}
  return (game) => {
    const load = (loads[game] ??= read(game) as Promise<ItemIcons>)
    load.catch(() => {
      if (loads[game] === load) delete loads[game]
    })
    return load
  }
}
