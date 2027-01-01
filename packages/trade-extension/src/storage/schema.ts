import type { BookmarkFolder, BookmarkTrade } from '../bookmarks/types'
import type { HistoryEntry } from '../history/types'
import type { LiveFind } from '../live-finds/types'
import type { PinnedItem } from '../pins/store'

export const STORAGE_SCHEMA_VERSION = 1

export interface BookmarksData {
  folders: BookmarkFolder[]
  trades: BookmarkTrade[]
}

/** kv keys, one per slice, so independent stores never clobber each other. */
export const KEYS = {
  version: 'schemaVersion',
  bookmarks: 'bookmarks',
  /** The newest searches. The older ones are in blocks beside it (`src/history/blocks.ts`). */
  history: 'history',
  pins: 'pins',
  settings: 'settings',
  liveFinds: 'liveFinds',
} as const

export const backupKey = (key: string) => `${key}.backup`

/** `dirty` means something was dropped or repaired, so the raw value should be backed up before it is overwritten. */
export interface Normalized<V> {
  value: V
  dirty: boolean
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isStrOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string'
const isGame = (v: unknown) => v === 'poe1' || v === 'poe2'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const isFolder = (v: unknown): v is BookmarkFolder =>
  isObj(v) &&
  isStr(v.id) &&
  isStr(v.title) &&
  isGame(v.game) &&
  isStrOrNull(v.icon) &&
  isStrOrNull(v.archivedAt) &&
  isNum(v.order)

const isTrade = (v: unknown): v is BookmarkTrade =>
  isObj(v) &&
  isStr(v.id) &&
  isStr(v.folderId) &&
  isStr(v.title) &&
  isStr(v.slug) &&
  isGame(v.game) &&
  (v.type === 'search' || v.type === 'exchange') &&
  isStrOrNull(v.league) &&
  isStrOrNull(v.completedAt) &&
  isNum(v.order)

const isOptStrOrNull = (v: unknown) => v === undefined || isStrOrNull(v)

// The guards below check every field render-time code reads, so a corrupt record is dropped
// on load instead of throwing inside a sidebar page.

const isHistory = (v: unknown): v is HistoryEntry =>
  isObj(v) &&
  isStr(v.id) &&
  isStr(v.title) &&
  isStr(v.createdAt) &&
  (v.mods === undefined || (Array.isArray(v.mods) && v.mods.every(isStr))) &&
  isObj(v.location) &&
  isGame(v.location.game) &&
  isStr(v.location.league) &&
  isStrOrNull(v.location.slug) &&
  (v.location.type === 'search' || v.location.type === 'exchange')

const isPinMod = (v: unknown) => isObj(v) && isStr(v.text) && isStr(v.kind)

const isPrice = (v: unknown) => v === null || (isObj(v) && isNum(v.amount) && isStr(v.currency))

const isPin = (v: unknown): v is PinnedItem =>
  isObj(v) &&
  isStr(v.listingId) &&
  isGame(v.game) &&
  isStr(v.pinnedAt) &&
  isOptStrOrNull(v.searchSlug) &&
  isOptStrOrNull(v.league) &&
  isObj(v.listing) &&
  isStr(v.listing.id) &&
  isObj(v.listing.seller) &&
  isStr(v.listing.seller.account) &&
  isPrice(v.listing.price) &&
  isObj(v.listing.item) &&
  isStr(v.listing.item.name) &&
  isStr(v.listing.item.typeLine) &&
  Array.isArray(v.listing.item.mods) &&
  v.listing.item.mods.every(isPinMod)

const isLiveFind = (v: unknown): v is LiveFind =>
  isObj(v) &&
  isStr(v.id) &&
  isGame(v.game) &&
  isStr(v.url) &&
  isNum(v.tabId) &&
  isStr(v.foundAt) &&
  isStr(v.name) &&
  isStr(v.baseType) &&
  isStr(v.rarity) &&
  isStrOrNull(v.art) &&
  isPrice(v.price) &&
  Array.isArray(v.matched) &&
  v.matched.every(isPinMod)

function filterArray<T>(raw: unknown, ok: (v: unknown) => v is T): Normalized<T[]> {
  if (raw === undefined) return { value: [], dirty: false }
  if (!Array.isArray(raw)) return { value: [], dirty: true }
  const value = raw.filter(ok)
  return { value, dirty: value.length !== raw.length }
}

export function normalizeBookmarks(raw: unknown): Normalized<BookmarksData> {
  if (raw === undefined) return { value: { folders: [], trades: [] }, dirty: false }
  if (!isObj(raw)) return { value: { folders: [], trades: [] }, dirty: true }
  const f = filterArray(raw.folders, isFolder)
  const t = filterArray(raw.trades, isTrade)
  return {
    value: { folders: f.value, trades: t.value },
    dirty: f.dirty || t.dirty || raw.folders === undefined || raw.trades === undefined,
  }
}

export const normalizeHistory = (raw: unknown) => filterArray(raw, isHistory)
export const normalizePins = (raw: unknown) => filterArray(raw, isPin)
/** Never dirty: the list lasts one browser session, so nothing of it is worth a backup. */
export const normalizeLiveFinds = (raw: unknown): Normalized<LiveFind[]> => ({
  value: filterArray(raw, isLiveFind).value,
  dirty: false,
})

/** Anything other than an absent value or an integer in 1..current is unknown, so treated as newer: stores go read-only and never write. */
export const isFutureVersion = (stored: unknown) =>
  stored !== undefined &&
  !(Number.isInteger(stored) && (stored as number) >= 1 && (stored as number) <= STORAGE_SCHEMA_VERSION)
