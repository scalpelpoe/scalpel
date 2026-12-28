import type { ModPools } from './types'

/** The item selected on the trade site, as the page names it. The page can forge all of it. */
export interface ItemRef {
  name: string | null
  type: string | null
  category: string | null
  rarity: string | null
}

const MAX_NAME_LENGTH = 128
const isName = (v: unknown): boolean => v === null || (typeof v === 'string' && v.length <= MAX_NAME_LENGTH)

/** Structural check of an item from the page. It may carry more fields than these. */
export function isItemRef(v: unknown): v is ItemRef {
  if (typeof v !== 'object' || v === null) return false
  const { name, type, category, rarity } = v as Record<string, unknown>
  return [name, type, category, rarity].every(isName)
}

/** With more stats than this that the build can't know, the filter would hide too little to be of use. */
export const MAX_UNKNOWN = 300

export type ItemModsReply =
  /**
   * `hide` and `keep` are every stat the file knows. `spare` is how many stats that it doesn't know the
   * site's list may hold before the data counts as behind.
   */
  | { status: 'filtered'; label: string; hide: string[]; keep: string[]; spare: number }
  | { status: 'behind' } // the data doesn't have the new patch yet
  | { status: 'no-data'; label: string } // the data says nothing about this item or category
  | { status: 'no-item' }
  | { status: 'unavailable' } // no data file, or a base it doesn't know

/**
 * Stats that real items had although the file hides them (src/background/corrections.ts): what they were
 * seen on (`fixKey`) -> the ids as the items carried them.
 */
export type Fixes = Record<string, string[]>

export const fixKey = {
  base: (base: string) => `base:${base}`,
  /** Uniques of this base that the file doesn't have. */
  newUniques: (base: string) => `uniques:${base}`,
  unique: (name: string) => `unique:${name}`,
  category: (id: string) => `category:${id}`,
}

/** With this many corrections the file is clearly wrong about a base or unique, so it gets the site's full list. */
export const MAX_FIXES = 5

interface Match {
  label: string
  /** Indices into `pools.sets`. */
  sets: Set<number>
  /** The bases it covers. */
  bases: string[]
}

type Base = ModPools['bases'][string]

/** Names come from the page: never a bare `record[name]`, which "constructor" would answer. */
export const own = <T>(record: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined

export const isUnique = (rarity: string | null): boolean => rarity === 'unique' || rarity === 'uniquefoil'

const NON_UNIQUE = ['normal', 'magic', 'rare', 'nonunique']
const isNonUnique = (rarity: string | null): boolean => rarity !== null && NON_UNIQUE.includes(rarity)

/** A base's rollable set, the set of its uniques, or both when the rarity doesn't say which. */
function baseSets([, rollable, ofUniques]: Base, rarity: string | null): number[] {
  if (isUnique(rarity)) return [ofUniques]
  return isNonUnique(rarity) ? [rollable] : [rollable, ofUniques]
}

function matchUnique(pools: ModPools, name: string, type: string | null): Match | ItemModsReply {
  const byBase = own(pools.uniques, name)
  if (!byBase) return { status: 'no-data', label: name }
  const bases = type && Object.hasOwn(byBase, type) ? [type] : Object.keys(byBase)
  // A base without a category is one we can't tell apart from another of its name.
  if (!bases.some((base) => own(pools.bases, base)?.[0])) return { status: 'no-data', label: name }
  return { label: name, sets: new Set(bases.map((base) => byBase[base])), bases }
}

function matchBase(pools: ModPools, type: string, rarity: string | null): Match | ItemModsReply {
  const base = own(pools.bases, type)
  if (!base) return { status: 'unavailable' }
  if (base[0] === null) return { status: 'no-data', label: type }
  return { label: type, sets: new Set(baseSets(base, rarity)), bases: [type] }
}

function matchCategory(pools: ModPools, id: string, rarity: string | null): Match | ItemModsReply {
  const category = own(pools.categories, id)
  if (!category) return { status: 'unavailable' }
  const leaves = new Set<string | null>(category.leaves)
  const bases = Object.keys(pools.bases).filter((base) => leaves.has(pools.bases[base][0]))
  // No base to go by.
  if (!bases.length) return { status: 'unavailable' }
  return { label: category.label, sets: new Set(bases.flatMap((base) => baseSets(pools.bases[base], rarity))), bases }
}

/** What the file has for an item, or why it can't say. The most specific name wins: unique, then base, then category. */
export function matchItem(pools: ModPools, { name, type, category, rarity }: ItemRef): Match | ItemModsReply {
  if (name) return matchUnique(pools, name, type)
  if (type) return matchBase(pools, type, rarity)
  return category ? matchCategory(pools, category, rarity) : { status: 'no-item' }
}

/** The sets have no stat at all. */
export const isBare = (pools: ModPools, sets: Set<number>): boolean => [...sets].every((set) => !pools.sets[set].length)

/** What is worked out from one data file, on first use and kept for as long as that file is in use. */
interface Derived {
  /** Set -> its places in `pools.ids`. */
  sets: Map<number, number[]>
  /** Some sets -> the places that show with them. */
  shown: Map<string, Set<number>>
  /** Stat id -> its place, and a bare option id -> the places of all its options. */
  places: Map<string, number[]> | null
}

const derived = new WeakMap<ModPools, Derived>()

function derivedFrom(pools: ModPools): Derived {
  let out = derived.get(pools)
  if (!out) derived.set(pools, (out = { sets: new Map(), shown: new Map(), places: null }))
  return out
}

/** Sets are delta-encoded. */
function decode(pools: ModPools, set: number): number[] {
  const { sets } = derivedFrom(pools)
  let out = sets.get(set)
  if (!out) {
    let at = 0
    sets.set(set, (out = pools.sets[set].map((step) => (at += step))))
  }
  return out
}

/** The same few come again and again, and the page picks them, so only so many are kept. */
const MAX_SHOWN = 200

/** The places in `pools.ids` that the file alone shows for an item with these sets: theirs and the unexplained. */
export function shownBy(pools: ModPools, sets: Iterable<number>): ReadonlySet<number> {
  const { shown } = derivedFrom(pools)
  const all = [...sets]
  const key = all.join()
  let out = shown.get(key)
  if (!out) {
    out = new Set(pools.unexplained)
    for (const set of all) for (const at of decode(pools, set)) out.add(at)
    if (shown.size >= MAX_SHOWN) shown.clear()
    shown.set(key, out)
  }
  return out
}

/**
 * Where a stat of a real item is in `pools.ids`; empty when the file doesn't have it. An item carries an
 * option stat without its option, and the file has it only as `id|N`: that stands for all of them.
 */
export function placesOf(pools: ModPools, id: string): number[] {
  const cache = derivedFrom(pools)
  if (!cache.places) {
    const places = new Map(pools.ids.map((known, at) => [known, [at]]))
    const options = new Map<string, number[]>()
    for (const [at, known] of pools.ids.entries()) {
      const bare = known.split('|')[0]
      if (places.has(bare)) continue
      const list = options.get(bare)
      if (list) list.push(at)
      else options.set(bare, [at])
    }
    for (const [bare, list] of options) places.set(bare, list)
    cache.places = places
  }
  return cache.places.get(id) ?? []
}

/** True for a stat that the file has and doesn't show; for one with options, when it shows none of them. */
export const isHidden = (places: number[], shown: ReadonlySet<number>): boolean =>
  places.length > 0 && !places.some((at) => shown.has(at))

/** A key of `Fixes` that a search uses, with the sets that the file has for the same. */
interface FixSource {
  key: string
  sets: Iterable<number>
}

/** `own`: about the very base or unique that is searched, so these count toward `MAX_FIXES`. */
function fixSources(
  pools: ModPools,
  { name, type, category, rarity }: ItemRef,
  match: Match,
  fixes: Fixes,
): { own: FixSource[]; others: FixSource[] } {
  if (name) return { own: [{ key: fixKey.unique(name), sets: match.sets }], others: [] }

  const ofBases: FixSource[] = []
  for (const base of match.bases) {
    const [, rollable, ofUniques] = pools.bases[base]
    if (!isUnique(rarity)) ofBases.push({ key: fixKey.base(base), sets: [rollable] })
    if (!isNonUnique(rarity)) ofBases.push({ key: fixKey.newUniques(base), sets: [ofUniques] })
  }

  const others: FixSource[] = []
  if (!isNonUnique(rarity)) {
    const covered = new Set(match.bases)
    const prefix = fixKey.unique('')
    for (const key of Object.keys(fixes)) {
      const byBase = key.startsWith(prefix) ? own(pools.uniques, key.slice(prefix.length)) : undefined
      const bases = Object.keys(byBase ?? {}).filter((base) => covered.has(base))
      if (byBase && bases.length) others.push({ key, sets: bases.map((base) => byBase[base]) })
    }
  }
  if (type || !category) return { own: ofBases, others }

  for (const id of new Set([category, ...pools.categories[category].leaves])) {
    const key = fixKey.category(id)
    const itself = Object.hasOwn(fixes, key) ? matchCategory(pools, id, rarity) : null
    if (itself && 'sets' in itself) others.push({ key, sets: itself.sets })
  }
  return { own: [], others: [...ofBases, ...others] }
}

/** What the corrections add to a search, and how many stats of the base or unique itself were wrong. */
function correct(
  pools: ModPools,
  item: ItemRef,
  match: Match,
  shown: ReadonlySet<number>,
  fixes: Fixes,
): { added: Set<number>; count: number } {
  const added = new Set<number>()
  const counted = new Set<string>()
  const sources = fixSources(pools, item, match, fixes)
  const add = ({ key, sets }: FixSource, counts: boolean) => {
    const ids = own(fixes, key)
    if (!ids) return
    // Judged by what the file has for the key: in a category, another base can show one option of the stat.
    const shownThere = shownBy(pools, sets)
    for (const id of ids) {
      const places = placesOf(pools, id)
      if (!isHidden(places, shownThere)) continue
      for (const at of places) added.add(at)
      if (counts && isHidden(places, shown)) counted.add(id)
    }
  }
  for (const source of sources.own) add(source, true)
  for (const source of sources.others) add(source, false)
  return { added, count: counted.size }
}

/**
 * The stats to take off the site's filter list for an item: every stat the file knows that is neither
 * the item's, nor unexplained, nor corrected.
 */
export function resolveItemMods(pools: ModPools, item: ItemRef, fixes: Fixes = {}): ItemModsReply {
  const match = matchItem(pools, item)
  if ('status' in match) return match

  const { label, sets } = match
  // Nothing on the item: an empty join would hide every stat.
  if (isBare(pools, sets)) return { status: 'no-data', label }

  const shown = shownBy(pools, sets)
  const { added, count } = correct(pools, item, match, shown, fixes)
  if (count >= MAX_FIXES) return { status: 'no-data', label }

  if (pools.unmatched > MAX_UNKNOWN) return { status: 'behind' }

  const hide: string[] = []
  const keep: string[] = []
  for (const [at, id] of pools.ids.entries()) (shown.has(at) || added.has(at) ? keep : hide).push(id)
  return { status: 'filtered', label, hide, keep, spare: MAX_UNKNOWN - pools.unmatched }
}
