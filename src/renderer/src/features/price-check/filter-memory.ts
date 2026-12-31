// Exact-item filter memory: the last FILTER_MEMORY_LIMIT items whose price-check
// filters the user changed from the defaults. Re-checking the exact same item
// reopens where they left it (toggles, min/max, ternary chips, Settings
// dropdowns). Kept in renderer localStorage, one list per game, most-recent first.
//
// The picked unid candidate is deliberately not stored: unidentified uniques on
// the same base and item level parse to the same item, so a remembered pick would
// answer for a different unique.

import type { PoeItem } from '@shared/types'
import { isValidPriceOption } from '@shared/trade-price-options'
import type { StatFilter } from './types'
import type { ListedTime, PriceOption, StatusOption } from './search-settings'

export const FILTER_MEMORY_LIMIT = 10

export interface SessionSettings {
  listedTime: ListedTime
  priceOption: PriceOption
  statusOption: StatusOption
}

/** The user-editable part of one filter row. `id` guards against the matcher
 *  producing a different row list for the same item (stat data update). */
interface RememberedFilter {
  id: string
  enabled: boolean
  min: number | null
  max: number | null
  chipState?: StatFilter['chipState']
  autoFracture?: boolean
}

export interface FilterMemoryEntry {
  filters: RememberedFilter[]
  settings: SessionSettings
}

interface StoredEntry extends FilterMemoryEntry {
  key: string
}

/** Minimal Storage surface so tests can pass an in-memory fake. */
export interface MemoryStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const storageKey = (poeVersion: 1 | 2): string => `scalpel-pc-memory-poe${poeVersion}`
const currencyStorageKey = (poeVersion: 1 | 2): string => `scalpel-pc-currency-poe${poeVersion}`

/** cyrb53: small, fast, well-distributed 53-bit string hash. */
function hash53(str: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** Identity of one exact item: every parsed field except the raw copy text,
 *  which can carry lines (stash notes) that don't change the item. */
export function itemMemoryKey(item: PoeItem): string {
  const { originalItemText: _raw, ...parsed } = item
  return hash53(JSON.stringify(parsed))
}

const num = (v: number | null): number | null => (v == null || Number.isNaN(v) ? null : v)

function rememberedOf(f: StatFilter): RememberedFilter {
  const r: RememberedFilter = { id: f.id, enabled: f.enabled, min: num(f.min), max: num(f.max) }
  if (f.chipState) r.chipState = f.chipState
  if (f.autoFracture != null) r.autoFracture = f.autoFracture
  return r
}

function sameFilter(a: RememberedFilter, b: RememberedFilter): boolean {
  return a.enabled === b.enabled && a.min === b.min && a.max === b.max && a.chipState === b.chipState
}

function sameSettings(a: SessionSettings, b: SessionSettings): boolean {
  return a.listedTime === b.listedTime && a.priceOption === b.priceOption && a.statusOption === b.statusOption
}

/** Snapshot of a session's final state, or null when it matches the defaults
 *  it opened with (nothing worth remembering). */
export function snapshotSession(
  filters: StatFilter[],
  settings: SessionSettings,
  defaultFilters: StatFilter[],
  defaultSettings: SessionSettings,
): FilterMemoryEntry | null {
  const current = filters.map(rememberedOf)
  const base = defaultFilters.map(rememberedOf)
  const filtersChanged =
    current.length !== base.length || current.some((c, i) => c.id !== base[i].id || !sameFilter(c, base[i]))
  if (!filtersChanged && sameSettings(settings, defaultSettings)) return null
  return { filters: current, settings: { ...settings } }
}

/** Overlays a remembered state onto freshly matched filters. Null when the row
 *  list no longer lines up (same item, different matcher output). */
export function applyMemory(fresh: StatFilter[], entry: FilterMemoryEntry): StatFilter[] | null {
  if (fresh.length !== entry.filters.length) return null
  if (fresh.some((f, i) => f.id !== entry.filters[i].id)) return null
  return fresh.map((f, i) => {
    const r = entry.filters[i]
    const next: StatFilter = { ...f, enabled: r.enabled, min: r.min, max: r.max, chipState: r.chipState }
    // Older snapshots have no ownership flag. Preserve the saved chip as a manual choice.
    if (f.autoFracture) next.autoFracture = r.autoFracture === true
    // The lightbulb says "learning chose this"; once the restore flips the row,
    // that is no longer true.
    if (f.learned && r.enabled !== f.enabled) next.learned = false
    return next
  })
}

function load(storage: MemoryStorage, poeVersion: 1 | 2): StoredEntry[] {
  try {
    const raw = storage.getItem(storageKey(poeVersion))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as StoredEntry[]) : []
  } catch {
    return []
  }
}

function save(storage: MemoryStorage, poeVersion: 1 | 2, entries: StoredEntry[]): void {
  try {
    storage.setItem(storageKey(poeVersion), JSON.stringify(entries.slice(0, FILTER_MEMORY_LIMIT)))
  } catch {
    // Quota/serialization failure: memory is a convenience, never break price check.
  }
}

export function recallItem(storage: MemoryStorage, poeVersion: 1 | 2, key: string): FilterMemoryEntry | null {
  return load(storage, poeVersion).find((e) => e.key === key) ?? null
}

/** Stores (or refreshes) an item's state at the front of the list. */
export function rememberSession(
  storage: MemoryStorage,
  poeVersion: 1 | 2,
  key: string,
  entry: FilterMemoryEntry,
): void {
  const rest = load(storage, poeVersion).filter((e) => e.key !== key)
  save(storage, poeVersion, [{ key, ...entry }, ...rest])
}

export function forgetItem(storage: MemoryStorage, poeVersion: 1 | 2, key: string): void {
  const entries = load(storage, poeVersion)
  const rest = entries.filter((e) => e.key !== key)
  if (rest.length !== entries.length) save(storage, poeVersion, rest)
}

const CATEGORY_CURRENCY_CLASSES = new Set(['Waystones', 'Tablet'])

/** Item classes whose buyout currency is remembered per category instead of per exact item. */
export function remembersCategoryCurrency(itemClass: string): boolean {
  return CATEGORY_CURRENCY_CLASSES.has(itemClass)
}

function loadCategoryCurrencies(storage: MemoryStorage, poeVersion: 1 | 2): Record<string, PriceOption> {
  const out: Record<string, PriceOption> = Object.create(null)
  try {
    const raw = storage.getItem(currencyStorageKey(poeVersion))
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (CATEGORY_CURRENCY_CLASSES.has(k) && isValidPriceOption(v, poeVersion)) out[k] = v
    }
    return out
  } catch {
    return out
  }
}

export function recallCategoryCurrency(
  storage: MemoryStorage,
  poeVersion: 1 | 2,
  itemClass: string,
): PriceOption | null {
  if (!CATEGORY_CURRENCY_CLASSES.has(itemClass)) return null
  return loadCategoryCurrencies(storage, poeVersion)[itemClass] ?? null
}

/** Saves (or clears when null) the remembered buyout currency for an eligible item class. */
export function rememberCategoryCurrency(
  storage: MemoryStorage,
  poeVersion: 1 | 2,
  itemClass: string,
  option: PriceOption | null,
): void {
  if (!CATEGORY_CURRENCY_CLASSES.has(itemClass)) return
  const map = loadCategoryCurrencies(storage, poeVersion)
  if (option === null) {
    if (!(itemClass in map)) return
    delete map[itemClass]
  } else {
    map[itemClass] = option
  }
  try {
    storage.setItem(currencyStorageKey(poeVersion), JSON.stringify(map))
  } catch {
    // Quota/serialization failure: memory is a convenience, never break price check.
  }
}
