/** What real items on the trade site say about the item mod filter: a stat on one that it hides is a mistake. */
import { fixKey, isBare, isHidden, isUnique, type ItemRef, matchItem, own, placesOf, shownBy } from './resolve'
import type { ModPools } from './types'

/** The page can forge every listing, so everything taken from one is capped. */
export const MAX_TEXT = 128
const MAX_IDS = 100
/** Listings in one message to the background. */
export const MAX_RECORDS = 100

/** The facts of one listing. */
export interface ListingRecord {
  id: string
  /** Uniques only. */
  name: string | null
  type: string
  rarity: string
  identified: boolean
  ids: string[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_TEXT

/** Every stat id on a raw item: the arrays of mods (granted skills too) and `extended.hashes`. */
export function rawItemIds(item: unknown): string[] {
  if (!isObj(item)) return []
  const ids = new Set<string>()
  const add = (id: unknown) => {
    if (isText(id) && ids.size < MAX_IDS) ids.add(id)
  }
  for (const value of Object.values(item)) {
    if (!Array.isArray(value)) continue
    for (const entry of value) {
      if (isObj(entry) && typeof entry.hash === 'string' && entry.hash.startsWith('stat.')) add(entry.hash.slice(5))
    }
  }
  const hashes = isObj(item.extended) ? item.extended.hashes : null
  if (isObj(hashes)) {
    for (const list of Object.values(hashes)) {
      if (Array.isArray(list)) for (const entry of list) if (Array.isArray(entry)) add(entry[0])
    }
  }
  return [...ids]
}

/** A checked copy with the listed fields only. */
export function asRecord(v: unknown): ListingRecord | null {
  if (!isObj(v)) return null
  const { id, name, type, rarity, identified, ids } = v
  if (!isText(id) || !isText(type) || !isText(rarity) || !(name === null || isText(name))) return null
  if (typeof identified !== 'boolean' || !Array.isArray(ids) || ids.length > MAX_IDS || !ids.every(isText)) return null
  return { id, name, type, rarity, identified, ids }
}

/** The record of one raw `fetch` result. Null for what has no rarity (gems, currency): it has no mods to filter. */
export function toRecord(raw: unknown): ListingRecord | null {
  if (!isObj(raw) || !isObj(raw.item)) return null
  const { name, baseType, rarity } = raw.item
  if (typeof rarity !== 'string') return null
  const lower = rarity.toLowerCase()
  return asRecord({
    id: raw.id,
    name: isUnique(lower) && name ? name : null,
    type: baseType,
    rarity: lower,
    identified: raw.item.identified !== false,
    ids: rawItemIds(raw.item),
  })
}

/** Some listed names carry a prefix the trade site's list of names lacks. */
export function knownName(pools: ModPools, name: string): string {
  if (Object.hasOwn(pools.uniques, name)) return name
  return name.replace(/^Foulborn /, '')
}

type Judged = { key: string; item: ItemRef }

/** What a listing is judged as: each search that it corrects, and the key that its corrections are kept under. */
function judgedAs(pools: ModPools, { name, type, rarity }: ListingRecord, category: string | null): Judged[] {
  const unique = name === null ? null : knownName(pools, name)
  const byBase = unique === null ? undefined : own(pools.uniques, unique)
  const ofBase = own(pools.bases, type) && {
    key: isUnique(rarity) ? fixKey.newUniques(type) : fixKey.base(type),
    item: { name: null, type, category: null, rarity },
  }
  if (unique !== null && byBase) {
    const byName = { key: fixKey.unique(unique), item: { name: unique, type, category: null, rarity } }
    // Corrections kept under the unique's name don't reach a search for a base that the file doesn't list for it,
    // so that base gets its own.
    return own(byBase, type) === undefined && ofBase ? [byName, ofBase] : [byName]
  }
  if (ofBase) return [ofBase]
  if (category === null) return []
  return [{ key: fixKey.category(category), item: { name: null, type: null, category, rarity } }]
}

/** Null when the filter is never on for such an item, so there is nothing to judge by. */
function hiddenFor(pools: ModPools, record: ListingRecord, { key, item }: Judged): Hidden | null {
  // Of any rarity: the first unique of a base has no stats to go by, but a search for its category hides its own.
  const ofAnyRarity = matchItem(pools, { ...item, rarity: null })
  if ('status' in ofAnyRarity || isBare(pools, ofAnyRarity.sets)) return null
  const match = matchItem(pools, item)
  if ('status' in match) return null
  // An unidentified item doesn't show what it has.
  if (!record.identified) return { key, ids: [] }
  const shown = shownBy(pools, match.sets)
  return { key, ids: record.ids.filter((id) => isHidden(placesOf(pools, id), shown)) }
}

export interface Hidden {
  key: string
  ids: string[]
}

/**
 * The stats of a listed item that the data file alone hides, for each search that it corrects: without
 * corrections, and also while the file is behind. Empty when there is nothing to judge by.
 */
export function hiddenOn(pools: ModPools, record: ListingRecord, category: string | null): Hidden[] {
  return judgedAs(pools, record, category)
    .map((judged) => hiddenFor(pools, record, judged))
    .filter((hidden): hidden is Hidden => hidden !== null)
}
