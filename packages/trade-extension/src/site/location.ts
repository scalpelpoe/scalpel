import { encodeQuerySlug } from './slug'

export type Game = 'poe1' | 'poe2'
export type TradeType = 'search' | 'exchange'

export interface TradeLocation {
  game: Game
  origin: string
  basePath: '/trade' | '/trade2'
  realm: string | null
  type: TradeType
  league: string
  slug: string | null
  live: boolean
}

/** Path segments that name a realm rather than a league (PC has no realm segment). */
const REALMS = new Set(['xbox', 'sony', 'poe2'])

const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function parseTradeLocation(url: string): TradeLocation | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  // The trade site is https only. Any other scheme (javascript:, http:, file:) is never a trade page.
  if (u.protocol !== 'https:') return null
  const host = u.hostname.replace(/^www\./, '')
  if (host !== 'pathofexile.com' && host !== 'pathofexile2.com') return null
  const parts = u.pathname.split('/').filter(Boolean)
  const root = parts.shift()
  if (root !== 'trade' && root !== 'trade2') return null
  if (host === 'pathofexile2.com' && root !== 'trade') return null
  const type = parts.shift()
  if (type !== 'search' && type !== 'exchange') return null

  let live = false
  if (parts[parts.length - 1] === 'live') {
    live = true
    parts.pop()
  }
  let realm: string | null = null
  if (parts.length > 0 && REALMS.has(parts[0])) realm = parts.shift() as string
  const league = parts.length > 0 ? safeDecode(parts.shift() as string) : ''
  const slug = parts.length > 0 ? safeDecode(parts.shift() as string) : null

  return {
    game: host === 'pathofexile2.com' || root === 'trade2' ? 'poe2' : 'poe1',
    origin: u.origin,
    basePath: root === 'trade2' ? '/trade2' : '/trade',
    realm,
    type,
    league,
    slug,
    live,
  }
}

export function buildTradeUrl(loc: Omit<TradeLocation, 'slug' | 'live'>, slug: string): string {
  const segs = [loc.type, ...(loc.realm ? [loc.realm] : []), encodeURIComponent(loc.league), encodeURIComponent(slug)]
  return `${loc.origin}${loc.basePath}/${segs.join('/')}`
}

export async function buildQueryUrl(loc: Omit<TradeLocation, 'slug' | 'live'>, query: unknown): Promise<string> {
  return buildTradeUrl(loc, await encodeQuerySlug(query))
}

export function sameSearch(a: TradeLocation, b: TradeLocation): boolean {
  return a.game === b.game && a.type === b.type && a.league === b.league && a.slug === b.slug
}
