import { POE_NINJA_API, POE_NINJA_POE2_EXCHANGE } from '@shared/endpoints'
import type { Game } from '../site/location'
import type { KeyValueStore } from '../storage/kv'
import { parseRates } from './ninja-parse'

/**
 * Price rates for equivalent-price display. "chaos" in the names is historical:
 * the unit is the game's base currency, chaos for PoE1 and exalted for PoE2.
 */
export interface Rates {
  game: Game
  league: string
  chaosPerDivine: number
  /** Base-currency value of 1 unit, keyed by the trade-site currency id. */
  chaosValue: Record<string, number>
  fetchedAt: number
}

export interface PriceDeps {
  fetchJson(url: string): Promise<unknown>
  kv: KeyValueStore
  now(): number
}

export const RATES_TTL_MS = 10 * 60 * 1000
/** A null result (private/SSF league, ninja outage) is not retried for this long. */
export const NEGATIVE_TTL_MS = 60 * 1000

const cacheKey = (game: Game, league: string) => `rates:${game}:${league}`

function ratesUrl(game: Game, league: string): string {
  const q = encodeURIComponent(league)
  return game === 'poe2'
    ? `${POE_NINJA_POE2_EXCHANGE}?league=${q}&type=Currency`
    : `${POE_NINJA_API}?league=${q}&language=en`
}

function isRates(v: unknown, game: Game, league: string): v is Rates {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Partial<Rates>
  return (
    r.game === game &&
    r.league === league &&
    typeof r.fetchedAt === 'number' &&
    typeof r.chaosPerDivine === 'number' &&
    r.chaosPerDivine > 0 &&
    typeof r.chaosValue === 'object' &&
    r.chaosValue !== null
  )
}

// Concurrent callers (one message per row) share a single fetch.
const inFlight = new WeakMap<KeyValueStore, Map<string, Promise<Rates | null>>>()

/** Null-result expiry per game+league, in memory (resets with the service worker). */
const negative = new WeakMap<KeyValueStore, Map<string, number>>()

async function load(game: Game, league: string, deps: PriceDeps): Promise<Rates | null> {
  const key = cacheKey(game, league)
  try {
    const cached = await deps.kv.get<unknown>(key)
    if (isRates(cached, game, league)) {
      const age = deps.now() - cached.fetchedAt
      if (age >= 0 && age < RATES_TTL_MS) return cached
    }
    const parsed = parseRates(game, await deps.fetchJson(ratesUrl(game, league)))
    if (!parsed) return null
    const rates: Rates = { game, league, ...parsed, fetchedAt: deps.now() }
    try {
      await deps.kv.set(key, rates)
    } catch {
      // Storage failure must not discard rates we already have.
    }
    return rates
  } catch {
    return null
  }
}

/** Rates for a game and league, cached 10 minutes. Null on any failure or an unknown league. */
export function getRates(game: Game, league: string, deps: PriceDeps): Promise<Rates | null> {
  if (!league) return Promise.resolve(null)
  let byKey = inFlight.get(deps.kv)
  if (!byKey) inFlight.set(deps.kv, (byKey = new Map()))
  const key = cacheKey(game, league)
  const pending = byKey.get(key)
  if (pending) return pending
  let misses = negative.get(deps.kv)
  if (!misses) negative.set(deps.kv, (misses = new Map()))
  const until = misses.get(key)
  if (until !== undefined && deps.now() < until) return Promise.resolve(null)
  const p = load(game, league, deps)
    .then((r) => {
      if (r) misses.delete(key)
      else misses.set(key, deps.now() + NEGATIVE_TTL_MS)
      return r
    })
    .finally(() => byKey.delete(key))
  byKey.set(key, p)
  return p
}
