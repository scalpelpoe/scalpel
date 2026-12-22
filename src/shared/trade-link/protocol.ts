/** Sent both ways for diagnostics. A mismatch doesn't refuse the link: unknown messages are ignored. */
export const LINK_VERSION = 1
export const LINK_PORTS = [37146, 37147, 37148, 37149] as const
export const LINK_PING_MS = 20_000
export const LINK_MAX_BYTES = 2 * 1024 * 1024
export const LINK_LIMITS = { title: 200, slug: 4000, filters: 60 } as const
export const LIVE_LIMITS = { listings: 10, matched: 12, more: 999 } as const

export type LinkGame = 'poe1' | 'poe2'

/** The link's name for a game version. */
export function linkGame(v: 1 | 2): LinkGame {
  return v === 2 ? 'poe2' : 'poe1'
}

export interface HandoffFilter {
  text: string
  min: number | null
  max: number | null
  learned: boolean
}
export interface Handoff {
  game: LinkGame
  slug: string
  name: string
  baseType: string
  rarity: string
  filters: HandoffFilter[]
}

export interface LiveLine {
  text: string
  kind: string
}
export interface LiveListing {
  id: string
  name: string
  baseType: string
  rarity: string
  art: string | null
  ilvl: number | null
  corrupted: boolean
  matched: LiveLine[]
  price: { amount: number; currency: string } | null
  seller: { account: string; character: string | null }
  instant: boolean
  /** ISO time from the listing. */
  indexed: string | null
}
/** New results from one live search, newest first. */
export interface LiveBatch {
  game: LinkGame
  league: string
  slug: string
  listings: LiveListing[]
  /** Results that didn't fit in `listings`. */
  more: number
}

/** Extension -> Scalpel */
export type ToApp =
  | { type: 'hello'; v: number; clientId: string; version: string }
  | { type: 'opened'; id: number; ok: boolean }
  | { type: 'ping' }
  | ({ type: 'live' } & LiveBatch)
/** Scalpel -> extension */
export type ToExtension =
  | { type: 'welcome'; app: 'scalpel'; v: number; version: string }
  | { type: 'open'; id: number; url: string }
  | { type: 'handoff'; handoff: Handoff }
  | { type: 'pong' }

const SLUG = /^[A-Za-z0-9_-]+$/
const ART_PREFIX = 'https://web.poecdn.com/'
/** Longest ordinary string field (ids, names, versions). */
const SHORT = 500

type Obj = Record<string, unknown>

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Own-property read, so keys like `constructor` never reach the prototype. */
function get(o: Obj, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined
}

function str(v: unknown, max = SHORT): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= max ? v : null
}

function int(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : null
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function game(v: unknown): LinkGame | null {
  return v === 'poe1' || v === 'poe2' ? v : null
}

function clip(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

function parseJson(raw: string): Obj | null {
  try {
    const v: unknown = JSON.parse(raw)
    return isObj(v) ? v : null
  } catch {
    return null
  }
}

/** Keeps the filters that parse (up to LINK_LIMITS.filters) and clips strings. Null for a bad game or slug. */
export function parseHandoff(raw: unknown): Handoff | null {
  if (!isObj(raw)) return null
  const g = game(get(raw, 'game'))
  const slug = str(get(raw, 'slug'), LINK_LIMITS.slug)
  if (g === null || slug === null || !SLUG.test(slug)) return null
  const list = get(raw, 'filters')
  const filters: HandoffFilter[] = []
  if (Array.isArray(list)) {
    for (const f of list) {
      if (filters.length >= LINK_LIMITS.filters) break
      if (!isObj(f)) continue
      const text = str(get(f, 'text'), SHORT)
      if (text === null) continue
      filters.push({ text, min: num(get(f, 'min')), max: num(get(f, 'max')), learned: get(f, 'learned') === true })
    }
  }
  const text = (k: string) => {
    const v = get(raw, k)
    return typeof v === 'string' ? v.slice(0, LINK_LIMITS.title) : ''
  }
  return { game: g, slug, name: text('name'), baseType: text('baseType'), rarity: text('rarity'), filters }
}

function parseLines(raw: unknown): LiveLine[] {
  const lines: LiveLine[] = []
  if (!Array.isArray(raw)) return lines
  for (const l of raw) {
    if (lines.length >= LIVE_LIMITS.matched) break
    if (!isObj(l)) continue
    const text = str(get(l, 'text'))
    if (text !== null) lines.push({ text, kind: clip(get(l, 'kind'), SHORT) })
  }
  return lines
}

/** A missing price is fine. A broken one is not: the listing must never show the wrong price. */
function parseListing(raw: unknown): LiveListing | null {
  if (!isObj(raw)) return null
  const id = str(get(raw, 'id'))
  const seller = get(raw, 'seller')
  // The id goes into a trade site request path.
  if (id === null || !SLUG.test(id) || !isObj(seller)) return null
  const account = str(get(seller, 'account'))
  if (account === null) return null
  let price: LiveListing['price'] = null
  const rawPrice = get(raw, 'price') ?? null
  if (rawPrice !== null) {
    if (!isObj(rawPrice)) return null
    const amount = num(get(rawPrice, 'amount'))
    const currency = str(get(rawPrice, 'currency'))
    if (amount === null || currency === null) return null
    price = { amount, currency }
  }
  const art = str(get(raw, 'art'), LINK_LIMITS.slug)
  return {
    id,
    name: clip(get(raw, 'name'), LINK_LIMITS.title),
    baseType: clip(get(raw, 'baseType'), LINK_LIMITS.title),
    rarity: clip(get(raw, 'rarity'), LINK_LIMITS.title),
    art: art?.startsWith(ART_PREFIX) ? art : null,
    ilvl: int(get(raw, 'ilvl')),
    corrupted: get(raw, 'corrupted') === true,
    matched: parseLines(get(raw, 'matched')),
    price,
    seller: { account, character: str(get(seller, 'character')) },
    instant: get(raw, 'instant') === true,
    indexed: str(get(raw, 'indexed')),
  }
}

/** Keeps the first LIVE_LIMITS.listings good listings and counts the rest in `more`. Null for a bad game, slug or league. */
export function parseLiveBatch(raw: unknown): LiveBatch | null {
  if (!isObj(raw)) return null
  const g = game(get(raw, 'game'))
  const slug = str(get(raw, 'slug'), LINK_LIMITS.slug)
  const league = get(raw, 'league')
  const list = get(raw, 'listings')
  if (g === null || slug === null || !SLUG.test(slug) || typeof league !== 'string' || !Array.isArray(list)) return null
  const listings: LiveListing[] = []
  const given = int(get(raw, 'more'))
  let more = given !== null && given > 0 ? given : 0
  for (const l of list) {
    const parsed = parseListing(l)
    if (!parsed) continue
    if (listings.length < LIVE_LIMITS.listings) listings.push(parsed)
    else more++
  }
  return { game: g, league: league.slice(0, LINK_LIMITS.title), slug, listings, more: Math.min(more, LIVE_LIMITS.more) }
}

/** Raw frame text -> message; null for anything malformed or unknown. Never throws. */
export function parseToApp(raw: string): ToApp | null {
  const o = parseJson(raw)
  if (!o) return null
  switch (get(o, 'type')) {
    case 'hello': {
      const v = int(get(o, 'v'))
      const clientId = str(get(o, 'clientId'))
      const version = str(get(o, 'version'))
      return v === null || clientId === null || version === null ? null : { type: 'hello', v, clientId, version }
    }
    case 'opened': {
      const id = int(get(o, 'id'))
      const ok = get(o, 'ok')
      return id === null || typeof ok !== 'boolean' ? null : { type: 'opened', id, ok }
    }
    case 'ping':
      return { type: 'ping' }
    case 'live': {
      const batch = parseLiveBatch(o)
      return batch ? { type: 'live', ...batch } : null
    }
    default:
      return null
  }
}

export function parseToExtension(raw: string): ToExtension | null {
  const o = parseJson(raw)
  if (!o) return null
  switch (get(o, 'type')) {
    case 'welcome': {
      const v = int(get(o, 'v'))
      const version = str(get(o, 'version'))
      return get(o, 'app') !== 'scalpel' || v === null || version === null
        ? null
        : { type: 'welcome', app: 'scalpel', v, version }
    }
    case 'open': {
      const id = int(get(o, 'id'))
      const url = str(get(o, 'url'), LINK_LIMITS.slug + SHORT)
      return id === null || url === null ? null : { type: 'open', id, url }
    }
    case 'handoff': {
      const handoff = parseHandoff(get(o, 'handoff'))
      return handoff ? { type: 'handoff', handoff } : null
    }
    case 'pong':
      return { type: 'pong' }
    default:
      return null
  }
}
