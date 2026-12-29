import bundledJson from '../../data/selectors.json'
import { TRADE_SELECTORS_MANIFEST_URL, TRADE_SELECTORS_URL } from '@shared/endpoints'
import type { KeyValueStore } from '../storage/kv'
import type { Game } from './location'

export const SELECTORS_SCHEMA_VERSION = 1
export const SELECTORS_TTL_MS = 6 * 60 * 60 * 1000
export const SELECTORS_FAILURE_BACKOFF_MS = 30 * 60 * 1000
const CACHE_KEY = 'selectors:cache'
const FAILURE_KEY = 'selectors:failure'

export interface SiteSelectors {
  appRoot: string
  tradeRoot: string
  resultsList: string
  resultRow: string
  rowIdAttr: string
  itemFrame: string
  modLine: string
  /** Attribute on a mod line's text span holding `stat.<kind>.stat_N`. An attribute name, not a selector. */
  modStatAttr: string
  /** The site's own tier label on a mod line (`S3`/`P5` plus a `[lo—hi]` range child); inside `modLine`. */
  nativeTier: string
  detailsButtons: string
  /** The site's Copy Item button. It has the class `hidden` when the site can't copy the item. */
  copyButton: string
  filterLabel: string
  sellerLink: string
  itemHeader: string
  priceBlock: string
  /** Matches the item frame of a unique (fixed sockets, no max-socket warning). */
  uniqueItem: string
  /** An item's "Grants Skill" line. */
  skillLine: string
  /** The site's "search is no longer valid" state, shown for a dead (legacy short-id) slug. */
  unknownSearch: string
}

export interface SelectorTable {
  schemaVersion: number
  games: Record<Game, SiteSelectors>
}

export interface SelectorDeps {
  fetchJson(url: string): Promise<unknown>
  fetchText(url: string): Promise<string>
  cache: KeyValueStore
  now(): number
  /** Syntax check for a selector; defaults to a DOM check where `document` exists, else accepts. */
  isValidSelector?: (s: string) => boolean
}

function defaultIsValidSelector(s: string): boolean {
  if (typeof document === 'undefined') return true
  try {
    document.createDocumentFragment().querySelector(s)
    return true
  } catch {
    return false
  }
}

interface CacheEntry {
  table: SelectorTable
  fetchedAt: number
}

const KEYS: Array<keyof SiteSelectors> = [
  'appRoot',
  'tradeRoot',
  'resultsList',
  'resultRow',
  'rowIdAttr',
  'itemFrame',
  'modLine',
  'modStatAttr',
  'nativeTier',
  'detailsButtons',
  'copyButton',
  'filterLabel',
  'sellerLink',
  'itemHeader',
  'priceBlock',
  'uniqueItem',
  'skillLine',
  'unknownSearch',
]
/** Keys holding an attribute name (used as `[name]` and getAttribute), not a CSS selector. */
const ATTR_KEYS = new Set<keyof SiteSelectors>(['rowIdAttr', 'modStatAttr'])
const ATTR_NAME = /^[a-z][a-z0-9-]*$/i
const GAMES: Game[] = ['poe1', 'poe2']

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** Strict validation: right schema version, both games, every key a non-empty string. */
function parseTable(v: unknown, valid: (s: string) => boolean = () => true): SelectorTable | null {
  if (!isObj(v) || v.schemaVersion !== SELECTORS_SCHEMA_VERSION || !isObj(v.games)) return null
  const games = {} as Record<Game, SiteSelectors>
  for (const g of GAMES) {
    const entry = v.games[g]
    if (!isObj(entry)) return null
    const out = {} as SiteSelectors
    for (const k of KEYS) {
      const s = entry[k]
      if (typeof s !== 'string' || s === '') return null
      if (ATTR_KEYS.has(k) ? !ATTR_NAME.test(s) : !valid(s)) return null
      out[k] = s
    }
    games[g] = out
  }
  return { schemaVersion: SELECTORS_SCHEMA_VERSION, games }
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Validates an untrusted table (e.g. the background's reply) with this context's selector syntax check. */
export const parseSelectorTable = (v: unknown): SelectorTable | null => parseTable(v, defaultIsValidSelector)

export const bundledSelectors: SelectorTable = parseTable(bundledJson) ?? (bundledJson as SelectorTable)

async function fetchRemote(deps: SelectorDeps, valid: (s: string) => boolean): Promise<SelectorTable | null> {
  const manifest = await deps.fetchJson(TRADE_SELECTORS_MANIFEST_URL)
  if (!isObj(manifest) || manifest.schemaVersion !== SELECTORS_SCHEMA_VERSION || typeof manifest.hash !== 'string')
    return null
  const text = await deps.fetchText(TRADE_SELECTORS_URL)
  if ((await sha256Hex(text)) !== manifest.hash) return null
  return parseTable(JSON.parse(text), valid)
}

/** Bundled table, overridden by a fresh cached or hash-verified remote copy. Never throws. */
export async function loadSelectors(deps: SelectorDeps): Promise<SelectorTable> {
  const valid = deps.isValidSelector ?? defaultIsValidSelector
  let cached: CacheEntry | undefined
  try {
    const c = await deps.cache.get<CacheEntry>(CACHE_KEY)
    const table = c && parseTable(c.table, valid)
    if (c && table && typeof c.fetchedAt === 'number') cached = { table, fetchedAt: c.fetchedAt }
  } catch {
    // unreadable cache: treat as empty
  }
  const age = cached ? deps.now() - cached.fetchedAt : -1
  if (cached && age >= 0 && age < SELECTORS_TTL_MS) return cached.table
  try {
    const f = await deps.cache.get<{ failedAt?: number }>(FAILURE_KEY)
    const since = typeof f?.failedAt === 'number' ? deps.now() - f.failedAt : -1
    if (since >= 0 && since < SELECTORS_FAILURE_BACKOFF_MS) return cached?.table ?? bundledSelectors
  } catch {
    // ignore
  }
  try {
    const remote = await fetchRemote(deps, valid)
    if (remote) {
      await deps.cache.set(CACHE_KEY, { table: remote, fetchedAt: deps.now() } satisfies CacheEntry)
      return remote
    }
  } catch {
    // offline or malformed: fall through
  }
  try {
    await deps.cache.set(FAILURE_KEY, { failedAt: deps.now() })
  } catch {
    // ignore
  }
  return cached?.table ?? bundledSelectors
}

const inFlight = new WeakMap<KeyValueStore, Promise<SelectorTable>>()

/** loadSelectors with concurrent callers (every tab asking the background at once) sharing one load. */
export function loadSelectorsShared(deps: SelectorDeps): Promise<SelectorTable> {
  const pending = inFlight.get(deps.cache)
  if (pending) return pending
  const p = loadSelectors(deps).finally(() => inFlight.delete(deps.cache))
  inFlight.set(deps.cache, p)
  return p
}
