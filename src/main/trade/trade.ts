import { app, net } from 'electron'
import { CHART_ZONES } from '@shared/data/trade/charts'
import {
  MERCENARY_WARRANT_BASE_TYPE,
  MERCENARY_WARRANT_BUILDS,
  MERCENARY_WARRANT_DISCRIMINATOR,
} from '@shared/data/trade/mercenary-warrants'
import { SCRYING_ORB_AREAS, SCRYING_ORB_DISCRIMINATOR } from '@shared/data/trade/scrying-orbs'
import tabletModMap from '@shared/data/trade/tablet-mods.json'
import { TRANSFIGURED_GEM_DISC } from '@shared/data/trade/transfigured-gems'
import { vaalGemType } from '@shared/data/trade/vaal-gems'
import { getTradeUrls } from '@shared/endpoints'
import type { TradeActionResult } from '@shared/types'
import { stripTradeTokens } from '@shared/game-text'
import { grantedSkillSockets } from '@shared/granted-skill-sockets'
import type { SocketedRune } from '@shared/socketed-rune'
import { hasGeneratedName, isClusterJewel, isSkillGem, splitRuneTier } from '@shared/poe-item'
import { recordMainBreadcrumb } from '../diagnostics'
import { getPoeVersion } from '../game-state'
import { getOverlayWindow } from '../overlay'
import { harvestIcons } from './icon-cache'
import { listingCopyText } from './listing-copy-text'
import { getUniquesByBase } from './prices'
import { emitAppEvent } from '../plugins/app-events'
import { adjustRateLimits, RateLimiter } from './rate-limiter'
import { isEndgameFilterIndexed } from './endgame-filter-support'
import { getStatEntries, statTextById } from './stat-matcher/stats-cache'
import { normalizeTabletModKey, stripTabletMapScoping } from './stat-matcher/producers/tablets'
import type { RegexTradeMod } from '@shared/contracts/regex'

/** Trade pseudo id for "# Enchant Modifiers" — used to NOT-filter enchanted BPs. */
export function resolveEnchantModsPseudoId(): string | null {
  const hit = getStatEntries().find((e) => e.id.startsWith('pseudo.') && /Enchant Modifiers/i.test(e.text))
  return hit?.id ?? null
}

/** Forward any newly-harvested name->icon pairs to the overlay so it can merge
 *  them into the in-session iconMap. Without this the renderer would only pick
 *  up new icons on next launch (when it re-reads the on-disk cache at boot). */
function broadcastNewIcons(added: Record<string, string>): void {
  if (Object.keys(added).length === 0) return
  const win = getOverlayWindow()
  if (win && !win.isDestroyed()) win.webContents.send('icon-cache-updated', added)
}

/** Tell the overlay when the trade API has locked us out for a specific
 *  duration. Sent as an absolute epoch ms (end-of-penalty) so the renderer's
 *  countdown isn't sensitive to IPC-delivery jitter or its own clock skew. */
function broadcastTradePenalty(untilEpochMs: number): void {
  const win = getOverlayWindow()
  if (win && !win.isDestroyed()) win.webContents.send('trade-penalty', untilEpochMs)
  emitAppEvent({ type: 'trade-rate-limited', until: untilEpochMs })
}

// Re-export stat-matcher functions so existing importers don't need to change
export {
  _setStatEntriesForTests,
  ensureStatsLoaded,
  ITEM_CLASS_TO_CATEGORY,
  matchItemMods,
  matchModToStat,
} from './stat-matcher'

// ─── Version-specific trade dialect ──────────────────────────────────────────
//
// The PoE2 trade API diverges from PoE1 in a handful of small ways -- filter
// group names, baseline-currency option values, etc. Rather than sprinkling
// `poeVersion === 2 ?` ternaries through the query builders, collect every
// version-specific knob here. When PoE2 grows additional overrides (new filter
// groups, PoE2-only fields, different item-class routing), extend this table
// instead of adding more branches at call sites.

interface TradeDialect {
  /** Filter group name for defensive stats (AR/EV/ES/ward/block). PoE2 merges
   *  these with weapon DPS into one group; PoE1 keeps them separate. */
  defenceFilterGroup: 'armour_filters' | 'equipment_filters'
  /** Filter group name for weapon DPS stats (pdps/edps/aps/crit). */
  weaponFilterGroup: 'weapon_filters' | 'equipment_filters'
  /** The "baseline or divine" option value -- chaos_divine (PoE1) or
   *  exalted_divine (PoE2). Sent as-is to the API. */
  priceDivinePair: 'chaos_divine' | 'exalted_divine'
  /** The client-side "equivalent" option. Not a valid API value; when selected
   *  we omit the price filter entirely and the consumer does the math locally. */
  priceEquivalent: 'chaos_equivalent' | 'exalted_equivalent'
  /** Calculated pseudo ids this game's trade API does NOT support as native
   *  `pseudo.*` stat ids and must instead be sent as Weighted Sum (`weight`)
   *  groups over their contributing real stat ids. PoE1 supports all of them
   *  (empty set); PoE2 supports the totals (resistances, life, mana) but not
   *  added-elemental-damage, so only those ids live here. Remove ids as GGG
   *  adds support. */
  weightedPseudoIds: ReadonlySet<string>
}

export { stripTradeTokens }

/** Special categories GGG tags onto a folded `explicitMods` entry. */
const MOD_CATEGORY_FLAGS = ['fractured', 'crafted', 'desecrated', 'mutated'] as const
export type ModCategory = (typeof MOD_CATEGORY_FLAGS)[number]

/** A single entry in a trade-fetch item's `*Mods` array.
 *
 *  PoE1 (and, as of 2026-06, PoE2 *implicit* mods) send a plain string. PoE2's
 *  /api/trade2 now sends the *explicit-family* mods (explicit/fractured/crafted/
 *  desecrated/enchant) as objects: the display text moves to `description` and
 *  the per-mod tier/magnitude data that used to live only in `extended.mods`
 *  (now absent for explicits) is inlined under `mods`. Consumers must read the
 *  text via `modEntryText` rather than assuming a string -- treating the object
 *  as a string threw `t.replace is not a function` for every PoE2 search.
 *
 *  As of 2026-07, GGG additionally folds the whole explicit family into a
 *  single `explicitMods` array on both /api/trade and /api/trade2: the
 *  dedicated `fracturedMods`/`craftedMods`/`desecratedMods`/`mutatedMods`
 *  arrays are gone, and each entry instead tags its own category via
 *  `domain`/`flags`. See `modEntryCategory`. */
export type FetchItemMod =
  | string
  | {
      description: string
      hash?: string
      domain?: string
      flags?: Partial<Record<ModCategory, boolean>>
      mods?: Array<{
        // name/tier are omitted for fixed unique rolls (only magnitudes present).
        name?: string
        tier?: string
        level?: number
        magnitudes: Array<{ hash?: string; min: string; max: string }> | null
      }>
    }

/** Display text of a `*Mods` entry regardless of which shape GGG sent. */
export function modEntryText(e: FetchItemMod | undefined): string {
  return typeof e === 'string' ? e : (e?.description ?? '')
}

/** Which special category a folded `explicitMods` entry belongs to, or null for a
 *  plain explicit. `domain` mirrors the flag for fractured/crafted/desecrated but
 *  stays 'explicit' for foulborn (mutated), so `flags` is the authoritative signal. */
export function modEntryCategory(e: FetchItemMod | undefined): ModCategory | null {
  if (!e || typeof e === 'string') return null
  for (const c of MOD_CATEGORY_FLAGS) if (e.flags?.[c]) return c
  const d = e.domain as ModCategory | undefined
  return d && (MOD_CATEGORY_FLAGS as readonly string[]).includes(d) ? d : null
}

/** Stripped text of every folded `explicitMods` entry in `cat`, or undefined if none. */
export function pickCategory(mods: FetchItemMod[] | undefined, cat: ModCategory): string[] | undefined {
  const out = (mods ?? []).filter((e) => modEntryCategory(e) === cat).map((e) => stripTradeTokens(modEntryText(e)))
  return out.length > 0 ? out : undefined
}

// Calculated pseudos that PoE2's /api/trade2 rejects as native `pseudo.*` stat
// ids (it 400s on them). Sent as Weighted Sum groups instead. Everything else we
// compute (total resistances, life, mana) IS a valid PoE2 pseudo id and stays on
// the native path. PoE1 supports all of them, so its set is empty.
const POE2_WEIGHTED_PSEUDO_IDS: ReadonlySet<string> = new Set([
  'pseudo.pseudo_adds_elemental_damage',
  'pseudo.pseudo_adds_elemental_damage_to_attacks',
  'pseudo.pseudo_adds_elemental_damage_to_spells',
  // Custom (non-GGG) summary pseudos: sum of the four "Gain #% of Damage as Extra
  // <element>" affixes. Sent as Weighted Sum groups over the real explicit stat ids.
  'pseudo.pseudo_damage_as_extra_elemental',
  'pseudo.pseudo_damage_as_extra_elemental_chaos',
])

const TRADE_DIALECTS: Record<1 | 2, TradeDialect> = {
  1: {
    defenceFilterGroup: 'armour_filters',
    weaponFilterGroup: 'weapon_filters',
    priceDivinePair: 'chaos_divine',
    priceEquivalent: 'chaos_equivalent',
    weightedPseudoIds: new Set(),
  },
  2: {
    defenceFilterGroup: 'equipment_filters',
    weaponFilterGroup: 'equipment_filters',
    priceDivinePair: 'exalted_divine',
    priceEquivalent: 'exalted_equivalent',
    weightedPseudoIds: POE2_WEIGHTED_PSEUDO_IDS,
  },
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface TradeSearchResult {
  id: string
  result: string[]
  total: number
  /** Set on rejected queries (HTTP 400 bodies parse into this same shape), e.g.
   *  code 2 "Query is too complex ... Logging in will increase this limit." */
  error?: { code?: number; message?: string }
}

interface TradeListing {
  id: string
  price: { amount: number; currency: string } | null
  account: string
  characterName?: string
  online: boolean
  whisper?: string
  instantBuyout: boolean
  icon?: string
  indexed?: string
  itemData?: {
    name?: string
    baseType?: string
    explicitMods?: string[]
    implicitMods?: string[]
    enchantMods?: string[]
    runeMods?: string[]
    fracturedMods?: string[]
    foulbornMods?: string[]
    craftedMods?: string[]
    desecratedMods?: string[]
    /** Unrevealed veiled affixes, in listing order (#693). Shown as grey "Veiled Mod" lines. */
    veiledSlots?: Array<'prefix' | 'suffix'>
    ilvl?: number
    /** Level needed to equip the item. Absent when it has no level requirement. */
    requiredLevel?: number
    sockets?: Array<{ group: number; sColour: string; rune?: SocketedRune }>
    gemLevel?: number
    quality?: number
    corrupted?: boolean
    twiceCorrupted?: boolean
    mirrored?: boolean
    sanctified?: boolean
    identified?: boolean
    templeOpenRooms?: string[]
    templeObstructedRooms?: string[]
    storedExperience?: number
    memoryStrands?: number
    intangibility?: number
    modStatIds?: Record<string, Record<string, string>>
    modTiers?: Record<string, { tier: string; name: string; ranges: string }>
    rarity?: string
    mapProperties?: Array<{ name: string; value: string }>
    areaLevel?: number
    heistJob?: { skill: string; level: number }
    chartZone?: string
    /** `sockets` is how many support gems the skill can hold. */
    grantedSkills?: Array<{ text: string; icon?: string; sockets?: number }>
    /** Mercenary Warrant kit, in the order the item prints it. */
    mercenarySkills?: Array<{ name: string; icon?: string; supports: Array<{ name: string; tier?: number }> }>
    /** The item's in-game Ctrl+C text, for the listing's Copy to Clipboard (#697). */
    copyText?: string
  }
}

export interface TradeResult {
  total: number
  listings: TradeListing[]
  queryId: string
  remainingIds: string[]
  /** Ids of the Weighted Sum pseudos (e.g. added elemental damage on PoE2) that
   *  were dropped from the query because the user is not logged in -- the trade
   *  API rejects weighted searches for anonymous users. The UI shows a login tip
   *  on each matching filter row. Absent when nothing was dropped. */
  loginRequiredPseudoIds?: string[]
  /** Ids of Mercenary Warrant support rows that searched unscoped because the user
   *  is not logged in -- scoping a support to its skill needs a `mercenary` stat
   *  group, and anonymous queries only fit one. The rows still filtered, just
   *  item-wide instead of per-skill. Absent when nothing was degraded. */
  loginRequiredMercenaryIds?: string[]
  /** Indexes into the searched statFilters of the rows whose value reached the search body
   *  (see buildTradeQuery). The trade-site card lists only these rows. Indexes, not ids:
   *  some producers emit two rows on one stat id where only one is sent. */
  sentFilterIndexes?: number[]
}

export interface BulkExchangeListing {
  id: string
  account: string
  characterName?: string
  online: boolean
  stock: number
  pay: { amount: number; currency: string }
  get: { amount: number; currency: string }
  ratio: number // pay per 1 unit of what you want
  whisper?: string
}

export interface BulkExchangeResult {
  total: number
  listings: BulkExchangeListing[]
  queryId: string
}

export interface StatFilter {
  id: string
  text: string
  value: number | null
  min: number | null
  max: number | null
  enabled: boolean
  type: string // 'explicit', 'implicit', etc.
  option?: number | string // for option-based stats like "Map contains #'s Citadel" or reward names
  // Human-readable label paired with `option` for chips whose API id differs
  // from the user-visible text (e.g. ultimatum: option="Exterminate",
  // displayValue="Defeat waves of enemies"). Flows over IPC to the renderer's
  // value box; the trade query builder reads `option`, not this.
  displayValue?: string
  timelessLeaders?: string[] // leader stat IDs a synthetic timeless chip searches (whole family, or one leader)
  foulborn?: boolean
  /** True when a unique mod rolled at or above its best possible value (perfect, or
   *  over-rolled by Vaal/corruption above the listed max / single value). Drives the
   *  price-check default-enable for uniques (issue #378). */
  perfectRoll?: boolean
  /** True when this mod is a curated "premium" mod for the item's unique name (premium-mods
   *  manifest). Force-enabled by default and preserved through Base mode like foulborn/perfectRoll. */
  premium?: boolean
  modTier?: number // mod tier if known (from advanced mod data)
  modRange?: { min: number; max: number } // possible roll range for this mod
  /** Where the mod came from (influence, delve, temple, eldritch altar) when it isn't
   *  an ordinary craftable affix. Display only - the trade query is unaffected. */
  modSource?: import('@shared/data/tiers/mod-sources').ModSource
  /** Resolved tier ladder for scrubbable affixes (single-stat or trade-averaged,
   *  non-Unique). Attached by the explicits producer; absent when not scrubbable. */
  tierLadder?: import('@shared/data/tiers/types').ModTier[]
  /** Quality magnitude multiplier (e.g. 1.2) for a quality-increased mod; the tierLadder
   *  ranges are unmodified, so the renderer multiplies by this for the modified search-value space. */
  tierQualityMult?: number
  /** True when `value` was synthesized by averaging/summing/computing multiple
   *  numbers (e.g. "Adds # to #" averages, weapon DPS) rather than read as a
   *  single literal number. Such values have no meaningful decimal precision,
   *  so the price-check slider scrubs them as integers. */
  aggregated?: boolean
  /** Ternary chip state: 'yes' | 'no' | undefined (= any). Also used by
   *  minmax chips: 'min' | 'max' | undefined (= off). */
  chipState?: 'yes' | 'no' | 'min' | 'max'
  /** Mercenary Warrant support rows only: the stat id of the skill this support
   *  sits on. Trade scopes a support to its skill via a `mercenary` stat group
   *  (the group's head is the skill), so the pair travels together. Two skills
   *  carrying the same support therefore get one row each, sharing a stat id but
   *  not a parent. */
  mercenarySkillId?: string
  /** PoE2 Weighted Sum payload for calculated pseudos: the contributing real
   *  stat ids. Present only on `type: 'pseudo'` chips; ignored on PoE1, where
   *  pseudos use their native `pseudo.*` id. */
  weightFilters?: Array<{ id: string }>
  /** Set true when the adaptive-defaults engine overrode this chip's enabled state. */
  learned?: boolean
  /** True when this mod has a fixed (non-rolled) value: advanced-mod range has min === max,
   *  or no ranges at all. Fixed mods are excluded from direction/bound math in overrides. */
  fixedRoll?: boolean
  /** True for a Forbidden Shako-style randomized support row (matched into the
   *  `indexable_support_*` family). Which supports the item rolled -- and how high --
   *  IS the item's price, so Base mode must keep the producer's enabled state instead
   *  of blanket-disabling it like an ordinary unique explicit (#564). */
  randomSupport?: boolean
}

/** Build a trade `{ min?, max? }` value object from a filter, dropping bounds
 *  that are null. */
function minMaxValue(f: { min: number | null; max: number | null }): { min?: number; max?: number } {
  return {
    ...(f.min != null ? { min: f.min } : {}),
    ...(f.max != null ? { max: f.max } : {}),
  }
}

/** True when this pseudo chip must be sent as a Weighted Sum group rather than a
 *  native `pseudo.*` id -- i.e. its id is unsupported by the current game's trade
 *  API. See TradeDialect.weightedPseudoIds. */
function isWeightedPseudo(f: StatFilter, dialect: TradeDialect): boolean {
  return (
    f.type === 'pseudo' && dialect.weightedPseudoIds.has(f.id) && f.weightFilters != null && f.weightFilters.length > 0
  )
}

/** Whether a search would emit stat groups the trade API rejects for anonymous
 *  users: Weighted Sum groups, or per-skill `mercenary` groups (two of those
 *  already blow the guest complexity budget and 400). The caller checks login
 *  before searching only when this is true, so the query builder can degrade
 *  anonymous searches instead of sending a doomed one. */
export function searchNeedsLogin(statFilters: StatFilter[]): boolean {
  const dialect = TRADE_DIALECTS[getPoeVersion()]
  return statFilters.some(
    (f) => f.enabled && (isWeightedPseudo(f, dialect) || (f.type === 'mercenary' && f.mercenarySkillId != null)),
  )
}

const ynToOption = (s: 'yes' | 'no'): 'true' | 'false' => (s === 'yes' ? 'true' : 'false')

// ─── Rate Limiter ─────────────────────────────────────────────────────────────

// Rate limit state broadcast
export interface RateLimitTier {
  used: number
  max: number
  window: number
  penalty: number
  /** Epoch ms when this tier was last refreshed from a response header. Used by the
   *  renderer to decay the `used` value over time between responses. */
  lastUpdate?: number
}
export interface RateLimitState {
  tiers: RateLimitTier[]
}

let rateLimitCallback: ((state: RateLimitState) => void) | null = null
export function onRateLimitUpdate(cb: (state: RateLimitState) => void): void {
  rateLimitCallback = cb
}

// Cumulative rate-limit state across every policy we've seen. PoE returns different tiers
// per endpoint (search vs fetch etc); if we just broadcast the latest response's tiers
// the meter flickers between policies. Keyed by window size since each tier has a unique
// window within a policy, and windows don't collide across policies we care about.
const knownTiers = new Map<number, RateLimitTier & { lastUpdate: number }>()

function parseAndBroadcastRateLimit(state: string, rules: string): void {
  // Format: "used:window:penalty,used:window:penalty,..."
  // Rules:  "max:window:timeout,max:window:timeout,..."
  const stateParts = state.split(',')
  const ruleParts = rules.split(',')
  const now = Date.now()
  for (let i = 0; i < Math.min(stateParts.length, ruleParts.length); i++) {
    const s = stateParts[i].split(':')
    const r = ruleParts[i].split(':')
    if (s.length < 3 || r.length < 2) continue
    const window = parseInt(r[1], 10)
    knownTiers.set(window, {
      used: parseInt(s[0], 10),
      max: parseInt(r[0], 10),
      window,
      penalty: parseInt(s[2], 10),
      lastUpdate: now,
    })
  }
  if (knownTiers.size > 0 && rateLimitCallback) {
    rateLimitCallback({ tiers: [...knownTiers.values()].sort((a, b) => a.window - b.window) })
  }
}

// ─── Proactive rate limiting ──────────────────────────────────────────────────
//
// GGG advertises per-endpoint bucket policies in every response; Awakened PoE
// Trade / Exiled Exchange 2 mirror those buckets client-side and wait *before*
// exceeding them, so 429s effectively never fire. We do the same: one bucket
// set per endpoint category. Seed each with a tiny 1/5s limiter so the first
// request still goes through some gating before we've seen the real policy.

/** Endpoint categories that GGG serves on separate policies. Picked per
 *  `net.request` so /search doesn't share a bucket with /fetch. */
export type RateLimitCategory = 'search' | 'fetch' | 'exchange' | 'whisper'

const RATE_LIMIT_RULES: Record<RateLimitCategory, Set<RateLimiter>> = {
  search: new Set<RateLimiter>([new RateLimiter(1, 5)]),
  fetch: new Set<RateLimiter>([new RateLimiter(1, 5)]),
  exchange: new Set<RateLimiter>([new RateLimiter(1, 5)]),
  whisper: new Set<RateLimiter>([new RateLimiter(1, 5)]),
}

/** Test hook: clear every bucket so back-to-back test cases don't inherit
 *  a "recently used" seed from an earlier call. No-op in production. */
export function _resetRateLimitsForTests(): void {
  for (const category of Object.keys(RATE_LIMIT_RULES) as RateLimitCategory[]) {
    for (const limit of RATE_LIMIT_RULES[category]) limit.destroy()
    RATE_LIMIT_RULES[category] = new Set<RateLimiter>([new RateLimiter(1, 5)])
  }
}

/** "45s" under two minutes, "8m" above -- the 10-minute Cloudflare blocks
 *  read better in minutes. */
function formatWaitSec(waitMs: number): string {
  const sec = Math.round(waitMs / 1000)
  return sec >= 120 ? `${Math.ceil(sec / 60)}m` : `${sec}s`
}

function categoryFor(url: string): RateLimitCategory {
  if (url.includes('/fetch/')) return 'fetch'
  if (url.includes('/exchange/')) return 'exchange'
  if (url.endsWith('/whisper')) return 'whisper'
  return 'search'
}

// ─── Trade auth cookie ────────────────────────────────────────────────────────
//
// Trade requests deliberately send NO session cookies: GGG's API mints an
// anonymous POESESSID on its own responses, and Cloudflare bot-challenges any
// /api/trade2 request that echoes it back (verified A/B: cookie-less requests
// pass, cookie-carrying ones are challenged from the second request on, #429).
// A genuinely logged-in POESESSID still has to reach the API for weighted-sum
// searches, so the auth flow pushes it here and we attach it by hand.
let tradeAuthCookie: string | null = null
let onTradeLoginChange: (() => void) | null = null

/** Set (on confirmed login) or clear (logout / failed auth check) the
 *  POESESSID attached to trade API requests. */
export function setTradeAuthCookie(value: string | null): void {
  const was = hasTradeLogin()
  tradeAuthCookie = value
  if (hasTradeLogin() === was) return
  try {
    onTradeLoginChange?.()
  } catch (err) {
    // This runs inside login checks and trade requests: a listener must not fail them.
    console.error('[trade] login listener failed', err)
  }
}

/** Called when trade requests start or stop carrying a login, not when one session replaces another. */
export function setOnTradeLoginChange(fn: (() => void) | null): void {
  onTradeLoginChange = fn
}

/** Trade requests carry a confirmed login. False until some login check has run. */
export function hasTradeLogin(): boolean {
  return tradeAuthCookie !== null
}

// ─── HTTP helpers ─────────────────────────────────────────────────────────────
//
// Match the approach APT + EE2 use (verified in their main/src/proxy.ts):
//   - `net.request` with `useSessionCookies: false`: GGG's API mints an
//     anonymous POESESSID on its own responses, and Cloudflare bot-challenges
//     any request that echoes it back (#429). Never let Electron attach the
//     session cookie jar; a logged-in POESESSID is injected by hand in
//     setTradeHeaders when the auth flow provides one.
//   - No `Origin`, no `Referer`, no `Sec-Fetch-*`, no `Accept-Language`. APT
//     actively strips these from their proxy -- sending them puts us in a
//     stricter bucket than the trade website.
//   - `app.userAgentFallback` is Electron's default Chrome/Electron UA and is
//     what APT forwards; GGG is fine with it.
//   - `referrerPolicy: 'no-referrer-when-downgrade'` is the same option APT
//     uses; it's the default, but setting it explicitly documents intent.
function commonRequestOpts(url: string, method: string): Electron.ClientRequestConstructorOptions {
  return {
    url,
    method,
    useSessionCookies: false,
    referrerPolicy: 'no-referrer-when-downgrade',
  }
}

function setTradeHeaders(request: Electron.ClientRequest): void {
  request.setHeader('Content-Type', 'application/json')
  request.setHeader('Accept', 'application/json')
  request.setHeader('User-Agent', app.userAgentFallback)
  if (tradeAuthCookie) request.setHeader('Cookie', `POESESSID=${tradeAuthCookie}`)
}

// Hard ceiling on a single HTTP attempt. electron's `net.request` has no
// built-in timeout, so a half-open TCP socket / silent upstream drop will
// hang the renderer's shimmer loader indefinitely. PoE2's /trade2 endpoints
// are prone to this during busy hours while the /trade2 web UI keeps serving
// out of cache. Fail fast and let the retry loop try again -- worst case the
// user sees a short "timed out" after two misses instead of an endless spinner.
const REQUEST_TIMEOUT_MS = 15000

/** The final timeout of a fetchJson call. Its own type so a POST caller can tell "no
 *  answer" (the request may have been acted on) from a refusal. */
class TradeRequestTimeoutError extends Error {}

async function fetchJson(
  url: string,
  options?: { method?: string; body?: string; headers?: Record<string, string> },
  retries = 2,
): Promise<unknown> {
  const category = categoryFor(url)
  // Proactive wait: block until every bucket the server has advertised for
  // this endpoint category has a free slot. This is what keeps 429s from
  // firing under normal use. Seed limiters handle the first request before
  // we've seen a response's headers.
  await RateLimiter.waitMulti(RATE_LIMIT_RULES[category])
  // One-shot auth-cookie drop for Cloudflare challenges (see the challenged
  // branch below): attempted once per call when a logged-in POESESSID is
  // active, then we surface the error.
  let challengeResetDone = false
  for (let attempt = 0; attempt <= retries; attempt++) {
    const started = Date.now()
    try {
      const result = await new Promise((resolve, reject) => {
        const request = net.request(commonRequestOpts(url, options?.method ?? 'GET'))
        setTradeHeaders(request)
        for (const [name, value] of Object.entries(options?.headers ?? {})) request.setHeader(name, value)

        // Abort+reject on no-response-within-timeout. Single-shot so retries
        // from the rate-limit path stay in charge of when to try again.
        let timedOut = false
        const timer = setTimeout(() => {
          timedOut = true
          try {
            request.abort()
          } catch {
            /* already done */
          }
          console.error(`[trade] timeout after ${REQUEST_TIMEOUT_MS}ms: ${options?.method ?? 'GET'} ${url}`)
          reject({ timedOut: true })
        }, REQUEST_TIMEOUT_MS)

        let data = ''
        request.on('response', (response) => {
          // Two things happen with rate-limit headers on every response:
          //   1. Proactive limiters get re-synced against the server's
          //      advertised buckets so the *next* waitMulti knows the truth.
          //   2. The UI-facing state (knownTiers + broadcast) continues to
          //      drive the meter + tooltip.
          // net.request's headers come as string | string[]; cast down for
          // adjustRateLimits which expects plain strings.
          const flatHeaders: Record<string, string> = {}
          for (const [k, v] of Object.entries(response.headers)) {
            flatHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : String(v)
          }
          adjustRateLimits(RATE_LIMIT_RULES[category], flatHeaders)
          const limitState = response.headers['x-rate-limit-ip-state']
          const limitRules = response.headers['x-rate-limit-ip']
          if (limitState && limitRules) {
            parseAndBroadcastRateLimit(String(limitState), String(limitRules))
          }

          if (response.statusCode === 429) {
            clearTimeout(timer)
            const retryAfter = response.headers['retry-after']
            const wait = retryAfter ? parseInt(String(retryAfter), 10) * 1000 : 5000
            // Three 429 flavors (#429): GGG's own rate limiter always sends
            // x-rate-limit-* headers; a Cloudflare bot challenge marks itself
            // with cf-mitigated: challenge (no GGG headers, no retry-after);
            // and a Cloudflare timed BLOCK has no GGG headers and no
            // cf-mitigated but a concrete Retry-After countdown. Blocks behave
            // like rate limits (wait it out); challenges do not (waiting never
            // helps an API client).
            const cfMitigated = flatHeaders['cf-mitigated']
            const hasGggHeaders = !!flatHeaders['x-rate-limit-rules']
            const challenged = cfMitigated === 'challenge' || (!hasGggHeaders && !retryAfter)
            const edgeBlocked = !challenged && !hasGggHeaders
            console.error(`[trade] 429 rate limited: retry-after=${Math.round(wait / 1000)}s for ${url}`)
            // Broadcast only when the penalty is long enough to surface to the
            // user. Short waits are absorbed by the retry loop and never reach
            // the UI, so lighting up the Greg banner for a 1-second blip would
            // just flicker. Challenges never broadcast: a countdown would hide
            // the challenge error and promise a recovery that won't come.
            if (!challenged && wait >= 10000) broadcastTradePenalty(Date.now() + wait)
            // One line per 429 into scalpel.log: issue #429 reports first-request 429s
            // we can't reproduce, and the rule/state headers are the only evidence that
            // can tell a hot per-IP bucket apart from an edge-level 429 with no GGG
            // headers at all.
            const ruleNames = (flatHeaders['x-rate-limit-rules'] ?? '')
              .split(',')
              .map((r) => r.trim().toLowerCase())
              .filter(Boolean)
            const ruleDetail = ruleNames
              .map(
                (r) =>
                  `${r}=${flatHeaders[`x-rate-limit-${r}`] ?? '?'} ${r}-state=${flatHeaders[`x-rate-limit-${r}-state`] ?? '?'}`,
              )
              .join(' ')
            // Cookie names (not values) the edge plants on the 429 itself --
            // challenge-state cookies here are what keep a flagged session
            // flagged across connection resets.
            const setCookieNames = ([] as string[])
              .concat((response.headers['set-cookie'] as unknown as string | string[]) ?? [])
              .map((s) => s.split('=')[0])
              .join(',')
            recordMainBreadcrumb(
              `trade 429 (${category}) retry-after=${flatHeaders['retry-after'] ?? 'none'} ${ruleDetail || 'no rate-limit headers'}${cfMitigated ? ` cf-mitigated=${cfMitigated}` : ''} cf-ray=${flatHeaders['cf-ray'] ?? 'none'} set-cookie=${setCookieNames || 'none'}`,
            )
            reject({ rateLimited: true, wait, challenged, edgeBlocked })
            return
          }
          response.on('data', (chunk) => {
            data += chunk.toString()
          })
          response.on('end', () => {
            if (timedOut) return
            clearTimeout(timer)
            const elapsed = Date.now() - started
            try {
              const parsed = JSON.parse(data)
              // Surface trade-API error bodies (e.g. invalid stat ID, bad category) so
              // they don't silently appear as "0 results". Leave rate limits (429) to
              // the dedicated branch above.
              if (response.statusCode && response.statusCode >= 400) {
                console.error(`[trade] ${response.statusCode} in ${elapsed}ms from ${url}:`, data.slice(0, 500))
              } else if (parsed && typeof parsed === 'object' && 'error' in parsed) {
                console.error(`[trade] API error in ${elapsed}ms from ${url}:`, data.slice(0, 500))
              }
              resolve(parsed)
            } catch (e) {
              console.error(`[trade] JSON parse failed after ${elapsed}ms from ${url}:`, data.slice(0, 200))
              reject(e)
            }
          })
        })
        request.on('error', (err) => {
          if (timedOut) return
          clearTimeout(timer)
          console.error(`[trade] request error for ${url}:`, err)
          reject(err)
        })
        if (options?.body) request.write(options.body)
        request.end()
      })
      return result
    } catch (e: unknown) {
      if (e && typeof e === 'object' && 'rateLimited' in e) {
        // With the proactive limiter, reaching this path means a hidden tier
        // we can't see in the response headers kicked in (GGG does bucket by
        // things like UA fingerprint on top of the advertised policies). No
        // point sleeping the retry out silently -- surface the wait to the
        // user and let the Greg banner count it down.
        const { wait, challenged, edgeBlocked } = e as unknown as {
          wait: number
          challenged?: boolean
          edgeBlocked?: boolean
        }
        if (challenged) {
          if (!challengeResetDone && attempt < retries && tradeAuthCookie) {
            challengeResetDone = true
            // The only cookie we ever send is the logged-in POESESSID; if the
            // edge has started challenging that too, degrade to anonymous (the
            // auth cache re-validates within minutes) rather than hard-fail.
            recordMainBreadcrumb('trade 429 challenge: dropping auth cookie, retrying anonymously')
            setTradeAuthCookie(null)
            continue
          }
          // Anonymous cookie-less requests that still get challenged mean the
          // edge is in an elevated mode nothing client-side can clear.
          throw new Error(
            "Cloudflare challenged Scalpel's connection to the trade site -- this is a bot check, not a rate limit. It usually clears on its own within a few minutes",
          )
        }
        const MAX_SILENT_WAIT_MS = 30000
        if (wait <= MAX_SILENT_WAIT_MS && attempt < retries) {
          await new Promise((r) => setTimeout(r, wait))
          continue
        }
        // Surface the countdown even for short waits: on this path the search
        // has failed for good, so the banner is the result, not a flicker.
        // Waits of 10s+ already broadcast in the response handler.
        if (wait < 10000) broadcastTradePenalty(Date.now() + wait)
        if (edgeBlocked) {
          throw new Error(
            `Cloudflare (the trade site's CDN) temporarily blocked this connection -- it lifts in ${formatWaitSec(wait)}`,
          )
        }
        throw new Error(
          `GGG's trade API rate limited this search (limits are per IP, shared with the trade website) -- wait ${formatWaitSec(wait)} and try again`,
        )
      }
      if (e && typeof e === 'object' && 'timedOut' in e && attempt < retries) {
        // Re-loop without sleeping: the remote just ate our connection, try
        // the next endpoint immediately rather than stalling the user further.
        console.error(`[trade] timeout after ${REQUEST_TIMEOUT_MS}ms on ${url}, retrying (${attempt + 1}/${retries})`)
        continue
      }
      if (e && typeof e === 'object' && 'timedOut' in e) {
        throw new TradeRequestTimeoutError(
          `GGG's trade API timed out after ${REQUEST_TIMEOUT_MS / 1000}s -- retry when you're ready`,
        )
      }
      throw e
    }
  }
  throw new Error('Max retries exceeded')
}

// ─── Trade API ────────────────────────────────────────────────────────────────

import {
  ensureStatsLoaded as _ensureStatsLoaded,
  ITEM_CLASS_TO_CATEGORY as _ITEM_CLASS_TO_CATEGORY,
  matchModToStat,
} from './stat-matcher'

export interface SearchTradeOptions {
  tradeStatus?: string
  tradePriceOption?: string
  listedTime?: string
  collapseListings?: boolean
  loggedIn?: boolean
}

export type TradeQueryItem = {
  name: string
  baseType: string
  itemClass: string
  rarity: string
  armour?: number
  evasion?: number
  energyShield?: number
  ward?: number
  block?: number
  vaalGem?: boolean
}

export interface BuiltTradeQuery {
  body: { query: Record<string, unknown>; sort: { price: 'asc' } }
  loginRequiredField: { loginRequiredPseudoIds?: string[]; loginRequiredMercenaryIds?: string[] }
  /** Indexes of the statFilters rows whose value reached the body, ascending. */
  sentFilterIndexes: number[]
}

/** Pure, synchronous query builder behind searchTrade. Stats must already be loaded. */
export function buildTradeQuery(
  item: TradeQueryItem,
  statFilters: StatFilter[],
  options: SearchTradeOptions = {},
): BuiltTradeQuery {
  const { tradeStatus = 'available', tradePriceOption, listedTime, collapseListings = true, loggedIn = true } = options
  const dialect = TRADE_DIALECTS[getPoeVersion()]
  const priceOption = tradePriceOption ?? dialect.priceDivinePair

  // Build query - div cards always use 'available' (most listings aren't instant buyout)
  const isDivCard = item.itemClass === 'Divination Cards'
  const query: Record<string, unknown> = {
    status: { option: isDivCard ? 'available' : tradeStatus },
  }

  // Rows whose value lands in the body, for the trade-site card (sentFilterIndexes). Marked where
  // each value is written, not where it is read, so the card can't drift from the search. Rows,
  // not ids: a Shako twin or a support under two skills shares an id with a row that isn't sent.
  const sentRows = new Set<StatFilter>()
  const sent = (f: StatFilter): void => {
    sentRows.add(f)
  }
  // query.type is last-write-wins: a later chip (chart zone, scrying area, mercenary build)
  // replaces the base-type/rune type, and the replaced rows no longer reach the body.
  let typeRows: StatFilter[] = []
  const setTypeFrom = (type: unknown, ...rows: StatFilter[]): void => {
    for (const r of typeRows) sentRows.delete(r)
    query.type = type
    typeRows = rows
    for (const r of rows) sent(r)
  }

  // Unid items hide rolled explicits, so the stat-filter loop below drops those
  // when the unid chip is on (implicits/enchants/runes that stay visible still
  // flow through). Computed up here too because an unidentified unique must skip
  // the name search (see the Unique branch).
  const unidEnabled = statFilters.some((f) => f.id === 'misc.identified' && f.enabled)

  // For uniques, search by name + base type
  // Strip "Foulborn " prefix from the trade search name
  if (item.rarity === 'Unique' && item.itemClass === 'Maps') {
    // Unique maps: search by name only (type "Map" doesn't work with name).
    // An unid unique map has name == baseType, which the trade API rejects as
    // an unknown name, and map bases are not valid query.type values either
    // (#470). Legacy clipboards named the base (e.g. "Machinarium Map"), which
    // the uniques-by-base data resolves to the real unique name --
    // Replica/Infused variants never drop unidentified (Heist curios and
    // vendor recipes produce identified items), so prefer the droppable
    // candidate on shared bases. (lookupBestUniquePrice in prices.ts picks by
    // highest chaos value instead - different goal: price estimate there, a
    // name the trade API accepts here.)
    if (unidEnabled && item.name === item.baseType) {
      const candidates = getUniquesByBase()[item.baseType] ?? []
      const droppable = candidates.filter((n) => !/^(?:Replica|Infused)\s/.test(n))
      const resolved = droppable[0] ?? candidates[0]
      if (resolved) {
        query.name = resolved
      } else {
        // Post-atlas-rework clients print every map base as the generic
        // "Map (Tier N)" -- the base no longer says WHICH unique map dropped,
        // so there is no name to resolve. Search the generic Map type at
        // unique rarity with the tier pinned; the unid chip's identified:false
        // (added with the other misc filters below) narrows the comps to
        // unidentified listings, the market these actually sell on.
        const unidTierMatch = item.baseType.match(/\(Tier (\d+)\)/)
        query.type = { option: 'Map', discriminator: 'map' }
        query.filters = {
          type_filters: { filters: { rarity: { option: 'unique' } } },
          ...(unidTierMatch
            ? {
                map_filters: {
                  filters: { map_tier: { min: parseInt(unidTierMatch[1], 10), max: parseInt(unidTierMatch[1], 10) } },
                },
              }
            : {}),
        }
      }
    } else {
      query.name = item.name
    }
  } else if (item.rarity === 'Unique' && item.itemClass === 'Stackable Currency') {
    // Captured beasts: a beast IS its own base, so the trade listing's typeLine is
    // the beast name and the name field is empty. Setting query.name would AND-filter
    // every listing out. Match APT's behavior and search by type only.
    query.type = item.baseType
  } else if (item.rarity === 'Unique' && unidEnabled && item.name === item.baseType) {
    // A genuinely-unknown unid unique has no name line in the clipboard, so the parser
    // sets name == baseType. Sending that as query.name searches for a unique literally
    // named e.g. "Heavy Belt" (no such unique) and returns 0 results. Search by base
    // type + rarity:unique instead, matching the trade site's own unid-unique search.
    // The name == baseType guard is load-bearing: when a user clicks a specific unique
    // in the UniquesForBase list, the synthetic is unidentified but its name IS the real
    // unique name (name != baseType), so it falls through to the by-name Unique branch.
    query.type = item.baseType
    query.filters = {
      ...((query.filters as Record<string, unknown>) ?? {}),
      type_filters: { filters: { rarity: { option: 'unique' } } },
    }
  } else if (item.rarity === 'Unique') {
    query.name = item.name.replace(/^Foulborn\s+/i, '')
    const runeChip = statFilters.find((f) => f.id === 'misc.rune_base')
    const { tier: runeTier, bare: runeBare } = splitRuneTier(item.baseType)
    if (runeTier && runeChip) {
      if (runeChip.enabled) setTypeFrom({ option: item.baseType, discriminator: 'legacy' }, runeChip)
      else query.type = runeBare
    } else {
      query.type = item.baseType
    }
  } else if (item.itemClass === 'Maps') {
    // Maps: use "Map" type with discriminator, add tier + blight filters
    const isValdoMap = item.baseType === 'Valdo Map'
    const tierMatch = item.baseType.match(/\(Tier (\d+)\)/)
    const mapTier = tierMatch ? parseInt(tierMatch[1], 10) : null
    const isBlighted = /^Blighted /i.test(item.baseType)
    const isBlightRavaged = /^Blight-ravaged /i.test(item.baseType)
    query.type = isValdoMap ? 'Valdo Map' : { option: 'Map', discriminator: 'map' }
    const mapFilterObj: Record<string, unknown> = {}
    if (mapTier) mapFilterObj.map_tier = { min: mapTier, max: mapTier }
    if (isBlighted) mapFilterObj.map_blighted = { option: 'true' }
    if (isBlightRavaged) mapFilterObj.map_uberblighted = { option: 'true' }
    query.filters = {
      ...(isValdoMap ? {} : { type_filters: { filters: { rarity: { option: 'nonunique' } } } }),
      map_filters: { filters: mapFilterObj },
    }
  } else if (item.baseType === 'Scrying Orb') {
    // Scrying Orbs are Stackable Currency but each is bound to a map area, so
    // they price per area, not as a fungible stack (#513). The bare type covers
    // every area; the map-area chip below narrows it to the discriminator form.
    // Skipping the generic branch also keeps its `rarity: nonunique` type filter
    // off a currency-frame item.
    query.type = item.baseType
  } else if (item.itemClass === 'Divination Cards') {
    query.type = item.baseType
  } else if (isSkillGem(item)) {
    query.type = buildGemTypeField(item.baseType, item.vaalGem)
  } else {
    // Non-uniques: search by item class, not base type. The implicit covers the base.
    // Cluster jewels narrow to the cluster subcategory (jewel.cluster) so the
    // results don't bleed into abyss/timeless/regular jewels which are priced
    // very differently and would dilute the comparison.
    const classCategory = isClusterJewel(item) ? 'jewel.cluster' : _ITEM_CLASS_TO_CATEGORY[item.itemClass]
    const typeFilters: Record<string, unknown> = {
      rarity: { option: 'nonunique' },
    }
    if (classCategory) {
      typeFilters.category = { option: classCategory }
    }
    query.filters = {
      type_filters: { filters: typeFilters },
    }
    if (!classCategory) {
      query.type = item.baseType
    }
  }

  // Add armour filters from defence-type stat filters
  const defenceFilters = statFilters.filter((f) => f.type === 'defence' && f.enabled)
  if (defenceFilters.length > 0) {
    const armourFilters: Record<string, { min?: number; max?: number }> = {}
    const idMap: Record<string, string> = {
      'defence.armour': 'ar',
      'defence.evasion': 'ev',
      'defence.energy_shield': 'es',
      'defence.ward': 'ward',
      'defence.block': 'block',
      'defence.base_percentile': 'base_defence_percentile',
    }
    for (const f of defenceFilters) {
      const key = idMap[f.id]
      if (key) {
        armourFilters[key] = minMaxValue(f)
        sent(f)
      }
    }
    const existing = (query.filters as Record<string, unknown>) ?? {}
    const existingGroup = (existing[dialect.defenceFilterGroup] as { filters?: Record<string, unknown> } | undefined)
      ?.filters
    query.filters = {
      ...existing,
      [dialect.defenceFilterGroup]: { disabled: false, filters: { ...(existingGroup ?? {}), ...armourFilters } },
    }
  }

  // Add weapon DPS filters
  const weaponDpsFilters = statFilters.filter((f) => f.type === 'weapon' && f.enabled)
  if (weaponDpsFilters.length > 0) {
    const weaponQuery: Record<string, { min?: number; max?: number }> = {}
    const idMap: Record<string, string> = {
      'weapon.pdps': 'pdps',
      'weapon.edps': 'edps',
      'weapon.cdps': 'cdps',
      'weapon.dps': 'dps',
      'weapon.aps': 'aps',
      'weapon.crit': 'crit',
      'weapon.damage': 'damage',
    }
    for (const f of weaponDpsFilters) {
      const key = idMap[f.id]
      if (key) {
        weaponQuery[key] = minMaxValue(f)
        sent(f)
      }
    }
    const existing = (query.filters as Record<string, unknown>) ?? {}
    const existingGroup = (existing[dialect.weaponFilterGroup] as { filters?: Record<string, unknown> } | undefined)
      ?.filters
    query.filters = {
      ...existing,
      [dialect.weaponFilterGroup]: { disabled: false, filters: { ...(existingGroup ?? {}), ...weaponQuery } },
    }
  }

  // Add socket filters
  const socketFilters = statFilters.filter((f) => (f.type === 'socket' || f.id === 'socket.white_sockets') && f.enabled)
  if (socketFilters.length > 0) {
    const socketQuery: Record<string, Record<string, number>> = {}
    // PoE2's rune_sockets filter lives under equipment_filters (same group as AR/EV/ES).
    const runeSocketRange: { min?: number; max?: number } = {}
    // Which row wrote each socket_filters key (a later row overwrites an earlier one's).
    const socketRows: Record<string, StatFilter> = {}
    const runeSocketRows: StatFilter[] = []
    for (const f of socketFilters) {
      if (f.id === 'socket.white_sockets') {
        // White sockets: value = white count, min = total sockets
        socketQuery.sockets = { w: f.value as number, min: f.min as number }
        socketRows.sockets = f
      } else if (f.id === 'socket.sockets') {
        // Generic socket filter
        const socketsFilter: Record<string, number> = {}
        if (f.min != null) socketsFilter.min = f.min
        if (f.max != null) socketsFilter.max = f.max
        socketQuery.sockets = socketsFilter
        socketRows.sockets = f
      } else if (f.id === 'socket.links') {
        socketQuery.links = minMaxValue(f)
        socketRows.links = f
      } else if (f.id === 'socket.rune_sockets') {
        if (f.min != null) runeSocketRange.min = f.min
        if (f.max != null) runeSocketRange.max = f.max
        if (f.min != null || f.max != null) runeSocketRows.push(f)
      }
    }
    const existing = (query.filters as Record<string, unknown>) ?? {}
    if (Object.keys(socketQuery).length > 0) {
      query.filters = { ...existing, socket_filters: { filters: socketQuery } }
      for (const f of Object.values(socketRows)) sent(f)
    }
    if (Object.keys(runeSocketRange).length > 0) {
      for (const f of runeSocketRows) sent(f)
      const filtersObj = (query.filters as Record<string, unknown>) ?? existing
      const group = (filtersObj[dialect.defenceFilterGroup] as { filters?: Record<string, unknown> } | undefined)
        ?.filters
      query.filters = {
        ...filtersObj,
        [dialect.defenceFilterGroup]: {
          disabled: false,
          filters: { ...(group ?? {}), rune_sockets: runeSocketRange },
        },
      }
    }
  }

  // Add heist filters (wings revealed / job levels)
  const heistFilters = statFilters.filter((f) => f.type === 'heist' && f.enabled)
  if (heistFilters.length > 0) {
    const heistQuery: Record<string, { min?: number; max?: number }> = {}
    for (const f of heistFilters) {
      // Map filter IDs like "heist.heist_engineering" -> trade query key "heist_engineering"
      const key = f.id.replace('heist.', '')
      heistQuery[key] = minMaxValue(f)
      sent(f)
    }
    const existing = (query.filters as Record<string, unknown>) ?? {}
    query.filters = { ...existing, heist_filters: { disabled: false, filters: heistQuery } }
  }

  // Add base type filter if enabled. For maps, the generic "Map" base isn't valid as a
  // plain string on the trade API -- it needs the discriminator form. Specific map names
  // (e.g. "Strand Map", "Nightmare Map") work as plain strings.
  const baseTypeFilter = statFilters.find((f) => f.id === 'misc.basetype' && f.enabled)
  if (baseTypeFilter) {
    if (item.itemClass === 'Maps' && baseTypeFilter.text === 'Map') {
      setTypeFrom({ option: 'Map', discriminator: 'map' }, baseTypeFilter)
    } else {
      // The basetype chip carries the bare base; the rune chip composes the
      // "Runeforged"/"Runemastered" prefix back on. Rune is a refinement of the
      // pinned base -- it only takes effect while the basetype chip is on (the
      // trade API has no generic "all runeforged" filter to fall back to).
      const runeChip = statFilters.find((f) => f.id === 'misc.rune_base' && f.enabled)
      if (runeChip) setTypeFrom(`${runeChip.text} ${baseTypeFilter.text}`, baseTypeFilter, runeChip)
      else setTypeFrom(baseTypeFilter.text, baseTypeFilter)
    }
  }

  // Charts: a zone is its own trade type, expressed as a discriminator pair
  // ({option: "SeaPillars", discriminator: "chart_coral_forest"}). This has to
  // run AFTER the base-type block -- that block sets query.type to the plain
  // "Coral Forest Chart" string, which would drop the zone. Same shape as the
  // map and rune-base discriminator handling above.
  const chartZoneFilter = statFilters.find((f) => f.id === 'misc.chart_zone' && f.enabled)
  const chartZoneEntry = chartZoneFilter ? CHART_ZONES[chartZoneFilter.text] : undefined
  if (chartZoneFilter && chartZoneEntry) {
    setTypeFrom({ option: chartZoneEntry.option, discriminator: chartZoneEntry.discriminator }, chartZoneFilter)
  }

  // Scrying Orbs: same deal, one trade type per bound map area. The API rejects
  // the displayed "Scrying Orb (Dunes)" text as a base type -- only the opaque
  // option id paired with the scrying_orb discriminator works. Runs after the
  // base-type block for the same reason the chart one does.
  const scryingAreaFilter = statFilters.find((f) => f.id === 'misc.scrying_area' && f.enabled)
  const scryingAreaOption = scryingAreaFilter ? SCRYING_ORB_AREAS[scryingAreaFilter.text] : undefined
  if (scryingAreaFilter && scryingAreaOption) {
    setTypeFrom({ option: scryingAreaOption, discriminator: SCRYING_ORB_DISCRIMINATOR }, scryingAreaFilter)
  }

  // Mercenary Warrants: one trade type per mercenary build, "Infamous" variants
  // included. Without this the search is the bare "Mercenary Warrant" type, which
  // matches every build in the league and prices a Cardinal against the cheapest
  // Striker. Runs after the base-type block for the same reason the two above do.
  const mercenaryBuildFilter = statFilters.find((f) => f.id === 'misc.mercenary_build' && f.enabled)
  const mercenaryBuildOption = mercenaryBuildFilter ? MERCENARY_WARRANT_BUILDS[mercenaryBuildFilter.text] : undefined
  if (mercenaryBuildFilter && mercenaryBuildOption) {
    setTypeFrom({ option: mercenaryBuildOption, discriminator: MERCENARY_WARRANT_DISCRIMINATOR }, mercenaryBuildFilter)
  }

  // Add misc filters (quality, ilvl, corrupted, mirrored)
  const miscFiltersAll = statFilters.filter(
    (f) =>
      ((f.type === 'misc' || f.type === 'gem' || f.type === 'currency') && f.id !== 'misc.basetype') ||
      f.id === 'misc.memory_level' ||
      f.id === 'misc.area_level',
  )
  const miscQuery: Record<string, unknown> = {}
  for (const f of miscFiltersAll) {
    const put = (key: string, value: unknown): void => {
      miscQuery[key] = value
      sent(f)
    }
    if (f.id === 'misc.quality' && f.enabled && getPoeVersion() === 1) put('quality', minMaxValue(f))
    if (f.id === 'misc.ilvl' && f.enabled && getPoeVersion() === 1) put('ilvl', minMaxValue(f))
    if (f.id === 'misc.unidentified_tier' && f.enabled) put('unidentified_tier', minMaxValue(f))
    if (f.id === 'misc.gem_level' && f.enabled) put('gem_level', minMaxValue(f))
    if (f.id === 'misc.gem_sockets' && f.enabled) put('gem_sockets', minMaxValue(f))
    if (f.id === 'misc.gem_transfigured') put('gem_transfigured', { option: f.enabled ? 'true' : 'false' })
    if (f.id === 'misc.corrupted' && (f.chipState === 'yes' || f.chipState === 'no'))
      put('corrupted', { option: ynToOption(f.chipState) })
    if (f.id === 'misc.twice_corrupted' && (f.chipState === 'yes' || f.chipState === 'no'))
      put('twice_corrupted', { option: ynToOption(f.chipState) })
    if (f.id === 'misc.mirrored' && (f.chipState === 'yes' || f.chipState === 'no'))
      put('mirrored', { option: ynToOption(f.chipState) })
    if (f.id === 'misc.vestigial' && (f.chipState === 'yes' || f.chipState === 'no'))
      put('vestigial', { option: ynToOption(f.chipState) })
    if (f.id === 'misc.foulborn' && (f.chipState === 'yes' || f.chipState === 'no'))
      put('mutated', { option: ynToOption(f.chipState) })
    // Veiled lines are hidden on unidentified items, so an unid search drops the filter.
    if (f.id === 'misc.veiled' && !unidEnabled && (f.chipState === 'yes' || f.chipState === 'no'))
      put('veiled', { option: ynToOption(f.chipState) })
    if (f.id === 'misc.sanctified' && (f.chipState === 'yes' || f.chipState === 'no'))
      put('sanctified', { option: ynToOption(f.chipState) })
    if (f.id === 'misc.identified') put('identified', { option: f.enabled ? 'false' : 'true' })
    if (f.id === 'misc.memory_level' && f.enabled) put('memory_level', minMaxValue(f))
    if (f.id === 'misc.area_level' && f.enabled) put('area_level', minMaxValue(f))
    if (f.id === 'misc.stored_experience' && f.enabled) put('stored_experience', minMaxValue(f))
    // Allflame intangibility (#588). Ships as a cap, so the search keeps listings with no
    // Intangibility property at all -- those are the uncrafted copies, the best ones.
    if (f.id === 'misc.intangibility' && f.enabled) put('intangibility', minMaxValue(f))
    // Influence filters (misc_filters for traditional influences)
    if (f.id.startsWith('misc.influence_') && f.enabled) {
      const influenceKeyMap: Record<string, string> = {
        'misc.influence_elder': 'elder_item',
        'misc.influence_shaper': 'shaper_item',
        'misc.influence_crusader': 'crusader_item',
        'misc.influence_redeemer': 'redeemer_item',
        'misc.influence_hunter': 'hunter_item',
        'misc.influence_warlord': 'warlord_item',
      }
      const key = influenceKeyMap[f.id]
      if (key) put(key, { option: 'true' })
      // Searing Exarch and Eater of Worlds use misc_filters too
      if (f.id === 'misc.influence_searing_exarch') put('searing_item', { option: 'true' })
      if (f.id === 'misc.influence_eater_of_worlds') put('tangled_item', { option: 'true' })
    }
  }
  const fracturedFilter = miscFiltersAll.find((f) => f.id === 'misc.fractured')
  if (fracturedFilter?.chipState === 'yes' || fracturedFilter?.chipState === 'no') {
    miscQuery.fractured_item = { option: ynToOption(fracturedFilter.chipState) }
    sent(fracturedFilter)
  }
  if (Object.keys(miscQuery).length > 0) {
    const existing = (query.filters as Record<string, unknown>) ?? {}
    query.filters = { ...existing, misc_filters: { filters: miscQuery } }
  }

  // Add map property filters (only real map_filter keys, skip display-only ones)
  const validMapKeys = new Set([
    'map_iiq',
    'map_iir',
    'map_packsize',
    'map_completion_reward',
    // PoE1 chart property filters
    'chart_shape',
    // PoE2 waystone property filters
    'map_tier',
    'map_revives',
    'map_bonus',
    'map_gold',
    'map_magic_monsters',
    'map_rare_monsters',
  ])
  const mapPropFilters = statFilters.filter(
    (f) => f.type === 'map' && f.enabled && validMapKeys.has(f.id.replace('map.', '')),
  )
  if (mapPropFilters.length > 0) {
    const mapQuery: Record<string, unknown> = {}
    for (const f of mapPropFilters) {
      const key = f.id.replace('map.', '')
      if ((key === 'map_completion_reward' || key === 'chart_shape') && f.option) {
        mapQuery[key] = { option: f.option }
      } else {
        mapQuery[key] = minMaxValue(f)
      }
      sent(f)
    }
    const existing = (query.filters as Record<string, unknown>) ?? {}
    const existingMapFilters =
      ((existing.map_filters as Record<string, unknown>)?.filters as Record<string, unknown>) ?? {}
    query.filters = { ...existing, map_filters: { filters: { ...existingMapFilters, ...mapQuery } } }
  }

  // Override rarity in type_filters if the rarity chip is enabled
  const rarityFilter = statFilters.find((f) => f.id === 'misc.rarity' && f.enabled)
  if (rarityFilter) {
    sent(rarityFilter)
    const existing = (query.filters as Record<string, unknown>) ?? {}
    const existingTypeFilters =
      ((existing.type_filters as Record<string, unknown>)?.filters as Record<string, unknown>) ?? {}
    query.filters = {
      ...existing,
      type_filters: { filters: { ...existingTypeFilters, rarity: { option: rarityFilter.text.toLowerCase() } } },
    }
  }

  // PoE2 indexes item level AND quality under type_filters, not misc_filters (which it
  // silently ignores), so those chips must be routed there for PoE2 (#436). PoE1 keeps
  // them in misc_filters above.
  if (getPoeVersion() === 2) {
    const typeFilterExtras: Record<string, unknown> = {}
    const ilvlFilter = statFilters.find((f) => f.id === 'misc.ilvl' && f.enabled)
    if (ilvlFilter) {
      typeFilterExtras.ilvl = minMaxValue(ilvlFilter)
      sent(ilvlFilter)
    }
    const qualityFilter = statFilters.find((f) => f.id === 'misc.quality' && f.enabled)
    if (qualityFilter) {
      typeFilterExtras.quality = minMaxValue(qualityFilter)
      sent(qualityFilter)
    }
    if (Object.keys(typeFilterExtras).length > 0) {
      const existing = (query.filters as Record<string, unknown>) ?? {}
      const existingTypeFilters =
        ((existing.type_filters as Record<string, unknown>)?.filters as Record<string, unknown>) ?? {}
      query.filters = {
        ...existing,
        type_filters: { filters: { ...existingTypeFilters, ...typeFilterExtras } },
      }
    }
  }

  // Level Requirement row (#570). Both games index this under req_filters -- unlike
  // ilvl there is no per-game split, so no version gate. It must not be folded into
  // miscQuery above: misc_filters has no `lvl` key, so the cap would be accepted and
  // silently dropped.
  const reqLevelFilter = statFilters.find((f) => f.id === 'misc.req_level' && f.enabled)
  if (reqLevelFilter) {
    sent(reqLevelFilter)
    const existing = (query.filters as Record<string, unknown>) ?? {}
    const existingReqFilters =
      ((existing.req_filters as Record<string, unknown>)?.filters as Record<string, unknown>) ?? {}
    query.filters = {
      ...existing,
      req_filters: { filters: { ...existingReqFilters, lvl: minMaxValue(reqLevelFilter) } },
    }
  }

  // Add stat filters (exclude non-stat types, but include pseudo filters from misc chips)
  const miscPseudoIds = new Set([
    'pseudo.pseudo_number_of_empty_prefix_mods',
    'pseudo.pseudo_number_of_empty_suffix_mods',
    'pseudo.pseudo_number_of_affix_mods',
  ])
  // Map pseudo stats (More Threads, etc.) go through stat filters too
  const mapPseudoIds = new Set([
    'pseudo.pseudo_map_more_scarab_drops',
    'pseudo.pseudo_map_more_currency_drops',
    'pseudo.pseudo_map_more_map_drops',
    'pseudo.pseudo_map_more_card_drops',
  ])
  // Unid items hide rolled explicits/crafted/pseudos, so those must not enter the
  // query when the unid chip is on. Mods that remain visible on unid items still
  // match trade listings: enchants/imbues/runes, and implicits — including every
  // map-category implicit (Elder/Shaper influence, guardian "occupied by …", and
  // Conqueror citadel lines like Al-Hezmin/Baran/Veritania/Drox).
  // `unidEnabled` is computed once near the top.
  const survivesUnid = (f: StatFilter): boolean =>
    f.type === 'enchant' || f.type === 'imbued' || f.type === 'rune' || f.type === 'implicit'
  const enabledFilters = statFilters.filter(
    (f) =>
      f.enabled &&
      f.type !== 'timeless' &&
      f.type !== 'mageblood-dup' &&
      f.type !== 'mageblood-legacy' &&
      f.id !== 'misc.memory_level' &&
      f.id !== 'misc.area_level' &&
      f.id !== 'socket.white_sockets' &&
      (!['defence', 'weapon', 'socket', 'misc', 'gem', 'map', 'heist', 'currency', 'ultimatum'].includes(f.type) ||
        miscPseudoIds.has(f.id) ||
        mapPseudoIds.has(f.id)) &&
      (!unidEnabled || survivesUnid(f)),
  )
  // A few calculated pseudos (added elemental damage on PoE2) aren't valid native
  // `pseudo.*` ids on their trade API and 400 if sent, so we emit a Weighted Sum
  // group over the contributing real stat ids instead. Natively-supported pseudos
  // (resistances, life, mana) and all PoE1 pseudos stay in the `and` group as
  // native ids. dialect.weightedPseudoIds names the ids that need this routing.
  const weightPseudoFilters = enabledFilters.filter((f) => isWeightedPseudo(f, dialect))

  // Mercenary Warrant kit. A support only means anything scoped to the skill it
  // sits on, and trade expresses that as a `mercenary` stat group whose head is
  // the skill: probed, Bladefall + Brutality + Increased AoE returned 2632 as
  // flat `and` filters (the supports could sit on any skill) versus 979 as one
  // group, and hanging Bladefall's supports off Frost Shield returned 0.
  //
  // One group per skill that has an enabled support; a group also needs its skill
  // even when the user unticked that row, since a support-only group matches
  // everything. Skills with no enabled support stay flat -- a one-filter group and
  // a flat filter return the same count (5395 vs 5396), and groups are what the
  // complexity budget charges for.
  const mercenaryFilters = enabledFilters.filter((f) => f.type === 'mercenary')
  const mercenarySupports = mercenaryFilters.filter((f) => f.mercenarySkillId)
  // Anonymous queries fit exactly one stat group: six groups, or even one group
  // alongside a populated `and` group, come back "Query is too complex ... Logging
  // in will increase this limit". Rather than drop the supports, degrade to the
  // unscoped flat filters (a superset of the scoped search, still narrowing) and
  // report the row ids so the UI can offer a login for real scoping.
  const scopeSupports = loggedIn && mercenarySupports.length > 0
  const mercenaryGroups = scopeSupports
    ? [...new Set(mercenarySupports.map((f) => f.mercenarySkillId!))].map((skillId) => ({
        type: 'mercenary',
        filters: [
          { id: skillId },
          ...mercenarySupports.filter((f) => f.mercenarySkillId === skillId).map((f) => ({ id: f.id })),
        ],
      }))
    : []
  const groupedMercenaryIds = new Set(mercenaryGroups.flatMap((g) => g.filters.map((f) => f.id)))
  const loginRequiredMercenaryIds = loggedIn ? [] : mercenarySupports.map((f) => f.id)

  const andFilters = enabledFilters.filter(
    (f) =>
      !weightPseudoFilters.includes(f) &&
      // A skill that heads a group must not also ride in the `and` group: it is
      // already constrained there, and every extra filter costs complexity.
      !(f.type === 'mercenary' && groupedMercenaryIds.has(f.id)),
  )

  // The trade API rejects weighted searches for anonymous users ("too complex,
  // log in"), so emit weight groups only when logged in. When not, the unsupported
  // pseudos are dropped (already excluded from andFilters) and we report their ids
  // so the UI can prompt a login on those rows rather than silently lose them.
  const loginRequiredPseudoIds = loggedIn ? [] : weightPseudoFilters.map((f) => f.id)
  // Spread into whichever TradeResult we return below; empty object when nothing
  // was dropped or degraded so the fields are absent.
  const loginRequiredField = {
    ...(loginRequiredPseudoIds.length > 0 ? { loginRequiredPseudoIds } : {}),
    ...(loginRequiredMercenaryIds.length > 0 ? { loginRequiredMercenaryIds } : {}),
  }

  const timelessFilters = unidEnabled ? [] : statFilters.filter((f) => f.enabled && f.type === 'timeless')

  const statGroups: Array<{
    type: string
    filters: Array<{ id: string; value?: Record<string, unknown>; disabled?: boolean }>
    value?: Record<string, unknown>
    disabled?: boolean
  }> = []

  if (andFilters.length > 0) {
    for (const f of andFilters) sent(f)
    statGroups.push({
      type: 'and',
      filters: andFilters.map((f) => ({
        id: f.id,
        value: f.option ? { option: f.option } : minMaxValue(f),
      })),
    })
  }

  // One `mercenary` group per Mercenary Warrant skill carrying an enabled support
  // (empty unless logged in -- see scopeSupports above). Presence-only, so no
  // per-filter or per-group value: sending `value: {min: 1}` made the group match
  // every warrant instead of narrowing.
  statGroups.push(...mercenaryGroups)
  // Each group's head is its skill row, sent even when unticked: the support needs it.
  for (const g of mercenaryGroups) {
    const head = statFilters.find((f) => f.type === 'mercenary' && !f.mercenarySkillId && f.id === g.filters[0].id)
    if (head) sent(head)
  }
  if (scopeSupports) for (const f of mercenarySupports) sent(f)

  // One Weighted Sum group per pseudo that needs it. The trade2 weight group
  // lists each stat id as `{id, disabled:false}` and sums at the implicit weight
  // of 1; it does NOT accept a per-filter `value:{weight}` (that renders the saved
  // search blank). Skipped for anonymous users (see loginRequiredPseudoIds above).
  if (loggedIn) {
    for (const f of weightPseudoFilters) {
      sent(f)
      statGroups.push({
        type: 'weight',
        disabled: false,
        filters: f.weightFilters!.map((w) => ({ id: w.id, disabled: false })),
        value: minMaxValue(f),
      })
    }
  }

  // Timeless jewel: "Any Leader" searches the seed across the leader family (count group);
  // the other chips search one leader, at the seed or at any seed (and group).
  const timelessAny = timelessFilters.find((f) => f.id === 'timeless-any')
  const timelessOne = timelessFilters.find((f) => f.id !== 'timeless-any')
  if (timelessAny?.timelessLeaders) {
    sent(timelessAny)
    statGroups.push({
      type: 'count',
      filters: timelessAny.timelessLeaders.map((id) => ({
        id,
        value: { min: timelessAny.min, max: timelessAny.max },
      })),
      value: { min: 1 },
    })
  } else if (timelessOne) {
    sent(timelessOne)
    statGroups.push({
      type: 'and',
      filters: (timelessOne.timelessLeaders ?? [timelessOne.id]).map((id) => ({ id, value: minMaxValue(timelessOne) })),
    })
  }

  // Mageblood: each Mage's Legacy is its own trade stat id (the specific Legacy is
  // baked into the id as an "|N" suffix; the trade index counts copies of that id).
  // The stat-matcher post-processor collapses same-Legacy duplicates to one chip per
  // distinct Legacy plus a synthetic Duplicates chip (duplicates = 4 - distinctCount).
  // Only the "easy" cases (every Legacy row still enabled, so distinct + duplicates ==
  // 4) get full count-group fidelity; anything else (a user-deselected Legacy row, or
  // an inconsistent duplicate count) degrades to present-only filters.
  // Legacy mods are explicit (hidden pre-ID), so an unidentified search must not leak
  // them -- zero them out under unid exactly like the timeless block above.
  const legacyChips = unidEnabled ? [] : statFilters.filter((f) => f.enabled && f.type === 'mageblood-legacy')
  const dupChip = unidEnabled ? undefined : statFilters.find((f) => f.enabled && f.type === 'mageblood-dup')
  if (legacyChips.length > 0) {
    const knownCount = legacyChips.length
    const dupCount = dupChip ? (dupChip.min ?? dupChip.value ?? 0) : 0
    // Easy case = every Legacy still enabled, so distinct + duplicates == 4. This
    // is strictly stronger than "<= 4", so it also guards against an inconsistent
    // chip set claiming more than 4 total Legacies.
    const isEasyCase = dupChip != null && dupCount > 0 && knownCount + dupCount === 4
    for (const f of legacyChips) sent(f)
    // The duplicates count only reaches the body in the 1+3 shape and the 2+2 / 3+1 count group.
    if (dupChip && ((knownCount === 1 && dupCount === 3) || (isEasyCase && (knownCount === 2 || knownCount === 3))))
      sent(dupChip)

    if (knownCount === 4 && dupCount === 0) {
      // All 4 Legacies distinct: each must appear at least once.
      statGroups.push({
        type: 'and',
        filters: legacyChips.map((f) => ({ id: f.id, value: { min: 1 } })),
      })
    } else if (knownCount === 1 && dupCount === 3) {
      // A single Legacy repeated 4 times: that Legacy must appear exactly 4 times.
      statGroups.push({
        type: 'and',
        filters: legacyChips.map((f) => ({ id: f.id, value: { min: 4 } })),
      })
    } else {
      // Hard cases and the 2+2 / 3+1 easy cases (which carry their exact-count
      // constraint in the count group below) both emit present-only filters.
      statGroups.push({
        type: 'and',
        filters: legacyChips.map((f) => ({ id: f.id })),
      })
    }

    if (isEasyCase && (knownCount === 2 || knownCount === 3)) {
      // 2 distinct + 2 duplicates: one Legacy has 3 copies, the other 1 (or 2+2) --
      // total count across both Legacy ids must reach 4.
      // 3 distinct + 1 duplicate: one Legacy has 2 copies, the other two have 1 each
      // -- total count across all three must reach 7.
      // Each Legacy is queried by its own suffixed id with a count bound (value:{min/
      // max}); this is EE2's proven buildMageBloodNotFilter form and matches the live
      // trade2 stat ids. The count-as-value semantics are inherited from EE2.
      const countValue = knownCount === 2 ? 4 : 7
      const perLegacyValues: Array<{ min?: number; max?: number }> =
        knownCount === 2 ? [{ min: 1 }, { min: 2 }, { min: 3 }] : [{ min: 1 }, { min: 2 }, { max: 2 }]
      statGroups.push({
        type: 'count',
        filters: legacyChips.flatMap((f) => perLegacyValues.map((v) => ({ id: f.id, value: { ...v } }))),
        value: { min: countValue },
      })
    }
  }

  // Inscribed Ultimatum filters. Each enabled chip carries the API-internal id
  // in its `option` field (resolved at chip-generation time in stat-matcher).
  const ultimatumChips = statFilters.filter((f) => f.type === 'ultimatum' && f.enabled)
  if (ultimatumChips.length > 0) {
    const ultiKeyMap: Record<string, string> = {
      'ultimatum.challenge': 'ultimatum_challenge',
      'ultimatum.reward': 'ultimatum_reward',
      'ultimatum.input': 'ultimatum_input',
      'ultimatum.output': 'ultimatum_output',
    }
    const ultimatumFilters: Record<string, { option: string }> = {}
    for (const f of ultimatumChips) {
      const key = ultiKeyMap[f.id]
      if (key && typeof f.option === 'string') {
        ultimatumFilters[key] = { option: f.option }
        sent(f)
      }
    }
    if (Object.keys(ultimatumFilters).length > 0) {
      query.filters = {
        ...((query.filters as Record<string, unknown>) ?? {}),
        ultimatum_filters: { disabled: false, filters: ultimatumFilters },
      }
    }
  }

  // Plain originator (Zana memory) maps: NOT the Elder influence implicit so the comps
  // are other plain 16.5s, not the far pricier Elder Guardian copies (#556). Only reached
  // when the chip is present, which the producer does solely for non-Elder originator maps.
  // The catalog id is flattened (`implicit.stat_1792283443|2`) and must ship bare -- pairing
  // a `|N` id with value.option returns zero listings.
  const excludeElderChip = statFilters.find((f) => f.id === 'misc.exclude_elder')
  if (excludeElderChip?.enabled) {
    const elderStat = matchModToStat('Area is influenced by The Elder', false, 'implicit')
    if (elderStat) {
      sent(excludeElderChip)
      statGroups.push({ type: 'not', filters: [{ id: elderStat.statId, value: {} }] })
    } else {
      recordMainBreadcrumb('trade: Exclude Elder enabled but the Elder map implicit is not in the stats catalog')
    }
  }

  // Unenchanted Heist Blueprints: NOT `# Enchant Modifiers` so comps exclude
  // Enchanted Armaments / other enchanted listings. Honors the Exclude Enchanted chip.
  const excludeEnchantChip = statFilters.find((f) => f.id === 'misc.exclude_enchanted')
  if (excludeEnchantChip?.enabled) {
    const enchantModsPseudoId = resolveEnchantModsPseudoId()
    if (enchantModsPseudoId) {
      sent(excludeEnchantChip)
      statGroups.push({
        type: 'not',
        filters: [{ id: enchantModsPseudoId, value: {} }],
      })
    } else {
      recordMainBreadcrumb('trade: Exclude Enchanted enabled but Enchant Modifiers pseudo id not in stats catalog')
    }
  }

  query.stats = statGroups.length > 0 ? statGroups : [{ type: 'and', filters: [] }]

  // Add trade filters: collapse by account, price currency option, optional listed-time.
  // The "equivalent" pseudo-option isn't valid for trade_filters.price.option -- sending
  // it drops the whole filter block and returns broken results. APT/EE2 omit the price
  // filter entirely in that mode and do the equivalence math client-side; same here.
  const existing = (query.filters as Record<string, unknown>) ?? {}
  const tradeFiltersInner: Record<string, unknown> = {}
  // Only send the collapse option when grouping is wanted; sending 'false' is
  // not the same as omitting it and produces ungrouped-but-noisy results.
  if (collapseListings) {
    tradeFiltersInner.collapse = { option: 'true' }
  }
  if (priceOption !== dialect.priceEquivalent) {
    tradeFiltersInner.price = { min: null, max: null, option: priceOption }
  }
  if (listedTime) tradeFiltersInner.indexed = { option: listedTime }
  query.filters = {
    ...existing,
    trade_filters: { disabled: false, filters: tradeFiltersInner },
  }

  const sentFilterIndexes = statFilters.flatMap((f, i) => (sentRows.has(f) ? [i] : []))
  return { body: { query, sort: { price: 'asc' } }, loginRequiredField, sentFilterIndexes }
}

export async function searchTrade(
  league: string,
  item: TradeQueryItem,
  statFilters: StatFilter[],
  options: SearchTradeOptions = {},
): Promise<TradeResult> {
  await _ensureStatsLoaded()
  const { body: queryBody, loginRequiredField, sentFilterIndexes } = buildTradeQuery(item, statFilters, options)
  const body = JSON.stringify(queryBody)

  const urls = getTradeUrls(getPoeVersion())
  const searchResult = (await fetchJson(urls.search(league), {
    method: 'POST',
    body,
  })) as TradeSearchResult

  // A rejected query parses fine and would otherwise render as "No listings
  // found" -- surface it instead. Complexity rejections get the house wording
  // (matched on message text: code 2 is GGG's generic invalid-query code);
  // anything else passes GGG's own message through.
  if (searchResult.error) {
    if (/too complex/i.test(searchResult.error.message ?? '')) {
      throw new Error('This trade is too complicated for the API unless you are logged in. Blame Greg. Log in.')
    }
    throw new Error(
      `GGG's trade API rejected this search: ${searchResult.error.message?.replace(/\s+/g, ' ') ?? 'unknown error'}`,
    )
  }

  if (!searchResult.result || searchResult.result.length === 0) {
    return {
      total: searchResult.total ?? 0,
      listings: [],
      queryId: searchResult.id ?? '',
      remainingIds: [],
      ...loginRequiredField,
      sentFilterIndexes,
    }
  }

  // Fetch first 10 results
  const ids = searchResult.result.slice(0, 10).join(',')
  const fetchResult = (await fetchJson(urls.fetch(ids, searchResult.id ?? ''))) as {
    result: Array<FetchEntry | null>
  }

  // The trade fetch endpoint occasionally returns `null` for entries whose
  // listing was deleted between our search call and our fetch call -- guard
  // both consumers below so we don't NPE inside the map callback.
  const fetchedEntries = (fetchResult.result ?? []).filter((r): r is FetchEntry => r != null)
  rememberActionTokens(fetchedEntries)

  broadcastNewIcons(
    harvestIcons(
      getPoeVersion(),
      fetchedEntries.map((r) => ({
        name: r.item?.name,
        baseType: r.item?.baseType,
        rarity: ['Normal', 'Magic', 'Rare', 'Unique'][r.item?.frameType ?? 0],
        icon: r.item?.icon,
      })),
    ),
  )

  const listings = parseFetchedListings(fetchedEntries)

  return {
    total: searchResult.total,
    listings,
    queryId: searchResult.id,
    remainingIds: searchResult.result.slice(10),
    ...loginRequiredField,
    sentFilterIndexes,
  }
}

/** A single result entry from a trade `/fetch` response. Extracted so the
 *  GGG-JSON -> TradeListing mapping (the only place that has to absorb GGG's
 *  periodic shape changes) is a pure, unit-testable function. */
export interface FetchEntry {
  id: string
  listing: {
    price?: { amount: number; currency: string }
    account: { name: string; lastCharacterName?: string; online?: { status?: string } }
    indexed?: string
    whisper?: string
    method?: string
    fee?: number
    offers?: unknown[]
    /** Present on a logged-in fetch: what Travel to Hideout / Direct Whisper POST. */
    hideout_token?: string
    whisper_token?: string
  }
  item?: {
    icon?: string
    name?: string
    typeLine?: string
    baseType?: string
    explicitMods?: FetchItemMod[]
    implicitMods?: FetchItemMod[]
    mutatedMods?: FetchItemMod[]
    fracturedMods?: FetchItemMod[]
    craftedMods?: FetchItemMod[]
    desecratedMods?: FetchItemMod[]
    veiledMods?: FetchItemMod[]
    enchantMods?: FetchItemMod[]
    runeMods?: FetchItemMod[]
    ilvl?: number
    /** PoE2 rune sockets also carry `type: 'rune'`. */
    sockets?: Array<{ group: number; sColour: string; type?: string }>
    /** Socketed items. Skill gems granted by the item ride here too, with no `socket`. */
    socketedItems?: Array<{
      typeLine?: string
      baseType?: string
      icon?: string
      socketedIcon?: string
      socket?: number
      frameTypeId?: string
      /** On a skill gem: one entry per support socket. */
      gemSockets?: string[]
      explicitMods?: FetchItemMod[]
      bondedMods?: FetchItemMod[]
    }>
    properties?: Array<{ name: string; values: Array<[string, number]>; type?: number; displayMode?: number }>
    requirements?: Array<{ name: string; values: Array<[string, number]>; displayMode?: number }>
    additionalProperties?: Array<{ name: string; values: Array<[string, number]>; type?: number }>
    corrupted?: boolean
    doubleCorrupted?: boolean
    duplicated?: boolean
    sanctified?: boolean
    identified?: boolean
    frameType?: number
    extended?: {
      /** PoE1 only: base64 of GGG's own Ctrl+C text for the item. */
      text?: string
      ar?: number
      ev?: number
      es?: number
      pdps?: number
      edps?: number
      dps?: number
      mods?: Record<
        string,
        Array<{
          name: string
          tier: string
          level: number
          magnitudes: Array<{ hash: string; min: string; max: string }> | null
        }>
      >
      hashes?: Record<string, Array<[string, number[]]>>
    }
    grantedSkills?: Array<{ name: string; values: Array<[string, number]>; icon?: string }>
    /** Mercenary Warrants: the mercenary's kit. `supports` is absent on a skill
     *  with none (an aura like Grace). */
    mercenarySkills?: Array<{
      name: string
      icon?: string
      supports?: Array<{ name: string; tier?: number }>
    }>
  }
}

/** Index the displayed lines before folding or sorting them. A hybrid's magnitude
 *  hashes can describe other stats, so use the line's own hash. Older responses
 *  keep it at the same index in extended.hashes, independent of tier data. */
function listingModStatIds(item: NonNullable<FetchEntry['item']>): Record<string, Record<string, string>> {
  const ids: Record<string, Record<string, string>> = {}
  for (const group of ['explicit', 'implicit', 'enchant', 'rune', ...MOD_CATEGORY_FLAGS] as const) {
    const entries = item[`${group}Mods`]
    entries?.forEach((entry, index) => {
      const inline = typeof entry === 'string' ? undefined : entry.hash
      const hash = inline ?? item.extended?.hashes?.[group]?.[index]?.[0]
      if (typeof hash !== 'string' || !hash.includes('.')) return
      const domain = modEntryCategory(entry) ?? group
      const lines = (ids[domain] ??= {})
      lines[stripTradeTokens(modEntryText(entry))] = hash.replace(/^stat\./, '')
    })
  }
  return ids
}

/** Level needed to equip a listed item. PoE2 can wrap the name in a localization tag. */
function listingRequiredLevel(item: NonNullable<FetchEntry['item']>): number | undefined {
  const value = item.requirements?.find((r) => stripTradeTokens(r.name) === 'Level')?.values?.[0]?.[0]
  return value ? parseInt(value, 10) || undefined : undefined
}

/** Item sockets with each PoE2 rune attached to the socket it sits in. */
function socketsWithRunes(item: NonNullable<FetchEntry['item']>) {
  const { sockets, socketedItems } = item
  if (!socketedItems?.length) return sockets
  const clean = (mods?: FetchItemMod[]): string[] => (mods ?? []).map((e) => stripTradeTokens(modEntryText(e)))
  return sockets?.map((socket, index) => {
    const held = socket.type === 'rune' ? socketedItems.find((s) => s.socket === index) : undefined
    if (!held) return socket
    const rune: SocketedRune = {
      name: held.typeLine || held.baseType || '',
      icon: held.icon,
      socketedIcon: held.socketedIcon,
      mods: clean(held.explicitMods),
      bondedMods: clean(held.bondedMods),
    }
    return { ...socket, rune }
  })
}

/** Map raw `/fetch` result entries into the renderer-facing TradeListing model.
 *  Pure (no IPC / network) so it can be unit-tested against captured GGG JSON --
 *  this is the seam where GGG's recurring item-shape changes land. */
export function parseFetchedListings(fetchedEntries: FetchEntry[]): TradeListing[] {
  return fetchedEntries.map((r) => ({
    id: r.id,
    price: r.listing.price ?? null,
    account: r.listing.account.name,
    characterName: r.listing.account.lastCharacterName,
    online: r.listing.account.online?.status === 'online',
    whisper: r.listing.whisper,
    // `fee` is the PoE market fee charged on instant-buy-eligible listings. Present =
    // supports Travel to Hideout; absent = whisper-only. More reliable than `method` (always
    // 'psapi') or `whisper` (can be present as fallback on instant listings).
    instantBuyout: !!r.listing.fee,
    icon: r.item?.icon,
    indexed: r.listing.indexed,
    itemData: r.item
      ? (() => {
          // GGG sends mod entries as plain strings (PoE1, PoE2 implicits) or as
          // objects carrying the text in `description` (PoE2 explicit family).
          // Normalize to text before stripping tokens -- calling .replace on the
          // object form is what threw `t.replace is not a function` (#PoE2 fetch).
          const clean = (arr?: FetchItemMod[]): string[] | undefined =>
            arr?.map((e) => stripTradeTokens(modEntryText(e)))
          // GGG folded the whole explicit family into one `explicitMods` array (2026-07):
          // the dedicated fracturedMods/craftedMods/desecratedMods/mutatedMods arrays are
          // gone and each entry now carries its category on `flags`/`domain`. Split them
          // back out or the listing preview colours a fractured mod as a plain explicit
          // (#512). Legacy arrays are still merged in so a GGG rollback stays handled.
          const folded = r.item.explicitMods ?? []
          const inCategory = (cat: ModCategory | null): FetchItemMod[] =>
            folded.filter((e) => modEntryCategory(e) === cat)
          const merge = (legacy: FetchItemMod[] | undefined, cat: ModCategory): string[] | undefined => {
            const out = clean([...(legacy ?? []), ...inCategory(cat)]) ?? []
            return out.length > 0 ? out : undefined
          }
          const explicit = clean(inCategory(null))
          const implicit = clean(r.item.implicitMods)
          const enchant = clean(r.item.enchantMods)
          const rune = clean(r.item.runeMods)
          const fractured = merge(r.item.fracturedMods, 'fractured')
          const crafted = merge(r.item.craftedMods, 'crafted')
          const foulborn = merge(r.item.mutatedMods, 'mutated')
          const desecrated = merge(r.item.desecratedMods, 'desecrated')
          const skillSockets = grantedSkillSockets(r.item)
          return {
            // Magic items (frameType 1) carry an empty `name`; their affixed
            // display name lives in `typeLine` (e.g. "Glaciated Prismatic Ring"),
            // with `baseType` holding the clean base. Fall back to typeLine so the
            // magic name renders instead of nothing. Rare/Unique already set `name`;
            // Normal stays nameless (typeLine == baseType, shown dim below).
            name: r.item.name || (r.item.frameType === 1 ? r.item.typeLine : undefined),
            baseType: r.item.baseType,
            rarity: ['Normal', 'Magic', 'Rare', 'Unique'][r.item.frameType ?? 0] ?? 'Normal',
            explicitMods: [
              ...(fractured ?? []),
              ...(explicit ?? []),
              ...(crafted ?? []),
              ...(foulborn ?? []),
              ...(desecrated ?? []),
            ],
            implicitMods: implicit,
            enchantMods: enchant,
            runeMods: rune,
            fracturedMods: fractured,
            craftedMods: crafted,
            foulbornMods: foulborn,
            desecratedMods: desecrated,
            modStatIds: listingModStatIds(r.item),
            // Each veiled entry's description is its slot ("Prefix02", "Suffix04").
            veiledSlots: r.item.veiledMods?.length
              ? r.item.veiledMods.map((e) => (/^suffix/i.test(modEntryText(e)) ? 'suffix' : 'prefix'))
              : undefined,
            ilvl: r.item.ilvl,
            requiredLevel: listingRequiredLevel(r.item),
            sockets: socketsWithRunes(r.item),
            gemLevel: (() => {
              const value = r.item.properties?.find((p) => stripTradeTokens(p.name) === 'Level')?.values?.[0]?.[0]
              return value ? parseInt(value, 10) : undefined
            })(),
            quality: (() => {
              // PoE1 names the property "Quality"; PoE2 wraps it in a localization
              // tag ("[Quality]"). Both carry GGG's quality property type code 6,
              // so match on that (with a name fallback) instead of the literal name.
              const v = r.item.properties?.find((p) => p.type === 6 || p.name === 'Quality')?.values?.[0]?.[0]
              return v ? parseInt(v.replace(/[+%]/g, ''), 10) : undefined
            })(),
            storedExperience: r.item.properties?.find((p) => p.name.startsWith('Stored Experience'))?.values?.[0]?.[0]
              ? parseInt(r.item.properties.find((p) => p.name.startsWith('Stored Experience'))!.values[0][0], 10)
              : undefined,
            // Gear dropped inside a Memory carries a "Memory Strands: N" property
            // (PoE1-only, GGG tags it type 99) -- it's the whole reason these bases sell.
            memoryStrands: r.item.properties?.find((p) => p.name === 'Memory Strands')?.values?.[0]?.[0]
              ? parseInt(r.item.properties.find((p) => p.name === 'Memory Strands')!.values[0][0], 10)
              : undefined,
            // Allflame intangibility, printed as "12%". GGG ships the name in raw tag form
            // ("[Intangibility|Intangibility]") on this one, so match its property type code
            // 110 first and keep a name test as the fallback (#588).
            intangibility: (() => {
              const v = r.item.properties?.find((p) => p.type === 110 || p.name.includes('Intangibility'))
                ?.values?.[0]?.[0]
              return v ? parseInt(v.replace('%', ''), 10) : undefined
            })(),
            areaLevel: r.item.properties?.find((p) => p.name === 'Area Level')?.values?.[0]?.[0]
              ? parseInt(r.item.properties.find((p) => p.name === 'Area Level')!.values[0][0], 10)
              : undefined,
            // Charts carry the zone name as an UNNAMED property (name: "") tagged
            // with GGG's chart-zone type code 105, so the type is the only thing to
            // match on -- the same trick the quality lookup above uses with type 6.
            chartZone: r.item.properties?.find((p) => p.type === 105)?.values?.[0]?.[0],
            heistJob: (() => {
              const prop = r.item?.properties?.find((p) => p.type === 46)
              if (!prop?.values?.[0]?.[0] && !prop?.values?.[1]?.[0]) return undefined
              return { skill: prop?.values[1]?.[0] as string, level: parseInt(prop?.values[0]?.[0] as string, 10) }
            })(),
            corrupted: r.item.corrupted,
            twiceCorrupted: r.item.doubleCorrupted,
            mirrored: r.item.duplicated,
            sanctified: r.item.sanctified,
            identified: r.item.identified,
            ...(() => {
              const ap = r.item?.additionalProperties
              if (!ap) return {}
              const open: string[] = []
              const obstructed: string[] = []
              let target = open
              for (const p of ap) {
                if (p.name === 'Open Rooms:') {
                  target = open
                  continue
                }
                if (p.name === 'Obstructed Rooms:') {
                  target = obstructed
                  continue
                }
                if (p.type === 49 && p.values?.[0]?.[0]) {
                  target.push(p.values[0][0].replace(/\s*\(Tier \d+\)/, ''))
                }
              }
              if (open.length === 0 && obstructed.length === 0) return {}
              return { templeOpenRooms: open, templeObstructedRooms: obstructed }
            })(),
            modTiers: (() => {
              const extMods = r.item?.extended?.mods
              const extHashes = r.item?.extended?.hashes

              // Detect implicit magnitude multipliers (e.g. "25% increased Suffix Modifier magnitudes")
              let prefixMult = 1
              let suffixMult = 1
              for (const imp of r.item?.implicitMods ?? []) {
                const mm = modEntryText(imp).match(/(\d+)% increased (Prefix|Suffix) Modifier magnitudes/)
                if (mm) {
                  if (mm[2] === 'Prefix') prefixMult += parseInt(mm[1], 10) / 100
                  if (mm[2] === 'Suffix') suffixMult += parseInt(mm[1], 10) / 100
                }
              }
              // `tier` is absent on unique mods (GGG's inline objects carry only
              // magnitudes for fixed unique rolls), so treat it as optional and
              // default to '' -- a missing tier is neither prefix nor suffix.
              const multFor = (key: string, tier: string | undefined): number => {
                const isAffix = key === 'explicit' || key === 'fractured' || key === 'crafted' || key === 'desecrated'
                if (!isAffix) return 1
                return tier?.startsWith('P') ? prefixMult : tier?.startsWith('S') ? suffixMult : 1
              }
              // The trade API can return magnitudes: null for mods with no numeric
              // ranges (Inscribed Ultimatum challenges, fixed unique mods, etc), so
              // guard the array. min/max are strings on both shapes.
              const rangesOf = (mags: Array<{ min: string; max: string }> | null | undefined, mult: number): string =>
                (mags ?? [])
                  .map((mag) => {
                    const min = Math.trunc(parseFloat(mag.min) * mult)
                    const max = Math.trunc(parseFloat(mag.max) * mult)
                    return min === max ? String(min) : `${min}-${max}`
                  })
                  .join(', ')

              const result: Record<string, { tier: string; name: string; ranges: string }> = {}
              const categories: Array<{ key: string; texts?: FetchItemMod[] }> = [
                { key: 'explicit', texts: r.item?.explicitMods },
                { key: 'implicit', texts: r.item?.implicitMods },
                { key: 'fractured', texts: r.item?.fracturedMods },
                { key: 'crafted', texts: r.item?.craftedMods },
                { key: 'enchant', texts: r.item?.enchantMods },
                { key: 'desecrated', texts: r.item?.desecratedMods },
              ]
              for (const { key, texts } of categories) {
                if (!texts) continue
                const modEntries = extMods?.[key]
                const hashEntries = extHashes?.[key]
                for (let i = 0; i < texts.length; i++) {
                  const entry = texts[i]
                  // New PoE2 shape: tier/magnitude data is inlined on the mod object
                  // (extended.mods.explicit no longer exists), so read it directly.
                  if (typeof entry !== 'string') {
                    const m = entry.mods?.[0]
                    if (!m) continue
                    // tier/name are absent on unique mods -- normalize to '' so the
                    // modTiers value always matches its `{tier,name,ranges}: string`
                    // contract (a downstream `.startsWith` on undefined was the crash).
                    result[stripTradeTokens(entry.description)] = {
                      tier: m.tier ?? '',
                      name: m.name ?? '',
                      ranges: rangesOf(m.magnitudes, multFor(key, m.tier)),
                    }
                    continue
                  }
                  // Legacy shape (PoE1, PoE2 implicits): resolve the mod via the
                  // text-index -> mod-index mapping in extended.hashes/mods.
                  if (!modEntries || !hashEntries) continue
                  if (!hashEntries[i]?.[1]?.[0] && hashEntries[i]?.[1]?.[0] !== 0) continue
                  const m = modEntries[hashEntries[i][1][0]]
                  if (!m) continue
                  result[stripTradeTokens(entry)] = {
                    tier: m.tier ?? '',
                    name: m.name ?? '',
                    ranges: rangesOf(m.magnitudes, multFor(key, m.tier)),
                  }
                }
              }
              return Object.keys(result).length > 0 ? result : undefined
            })(),
            armour: r.item.extended?.ar,
            evasion: r.item.extended?.ev,
            energyShield: r.item.extended?.es,
            pdps: r.item.extended?.pdps,
            edps: r.item.extended?.edps,
            dps: r.item.extended?.dps,
            grantedSkills: r.item.grantedSkills
              ?.map((g, i) => ({
                text: stripTradeTokens(g.values?.[0]?.[0] ?? ''),
                icon: g.icon,
                sockets: skillSockets[i] || undefined,
              }))
              .filter((g) => g.text),
            // A Mercenary Warrant's kit -- the thing that sets its price. Kept as
            // skill -> supports so the listing reads the way the item does in game.
            mercenarySkills: r.item.mercenarySkills?.map((s) => ({
              name: s.name,
              icon: s.icon,
              supports: (s.supports ?? []).map((sup) => ({ name: sup.name, tier: sup.tier })),
            })),
            copyText: listingCopyText(r.item),
          }
        })()
      : undefined,
  }))
}

// ─── Bulk Exchange ──────────────────────────────────────────────────────────

import { getBulkExchangeIdMap } from '@shared/data/trade/bulk-exchange-ids'

/** Build the `type` field of a gem trade query. Returns the discriminator shape for
 *  transfigured gems (resolved to the Vaal half when the gem has a Vaal alt), a plain
 *  string for non-transfigured gems. */
export function buildGemTypeField(
  baseType: string,
  vaalGem: boolean | undefined,
): string | { option: string; discriminator: string } {
  const disc = TRANSFIGURED_GEM_DISC[baseType]
  if (disc) {
    // The transfiguration suffix is the LAST " of " -- base skills whose own name
    // carries one (Wave of Conviction, Rain of Arrows, Eye of Winter, Orb of Storms)
    // get cut down to a bare "Wave" on the first, which trade rejects with
    // "Discriminator did not match the specified item base type" (#589).
    const baseGem = baseType.slice(0, baseType.lastIndexOf(' of '))
    return { option: vaalGem ? vaalGemType(baseGem) : baseGem, discriminator: disc }
  }
  if (vaalGem && !baseType.startsWith('Vaal ')) return vaalGemType(baseType)
  return baseType
}

/** Look up the bulk exchange ID for an item by its name or base type */
export function getBulkExchangeId(
  name: string,
  baseType: string,
  rarity?: string,
  zanaMemory?: boolean,
): string | null {
  // Try exact name first (e.g. "Divine Orb", "Uncut Skill Gem (Level 20)"),
  // then base type. Map is picked per game: PoE1 uses the hand-maintained
  // legacy list, PoE2 uses EE2-sourced IDs.
  const bulkIdMap = getBulkExchangeIdMap(getPoeVersion())
  // Magic/Rare items show a randomly generated title that can collide with a
  // real currency name (e.g. a Hypnotic Eye Jewel rolling "Ancient Orb", #501),
  // so skip the name key for them -- only the base type can match.
  let id = (hasGeneratedName(rarity) ? null : bulkIdMap[name]) ?? bulkIdMap[baseType] ?? null
  if (!id || id === 'sep') return null
  // "zana-map-tier-N" and "map-tier-N" are both live exchange markets with distinct
  // listings -- an Originator (Zana memory) map belongs on the zana- market, a plain
  // map on the stripped one. Pick the id matching the item in hand (#545).
  if (id.startsWith('zana-map-tier-') && !zanaMemory) {
    id = id.replace('zana-', '')
  }
  return id
}

/** Check if an item should use bulk exchange instead of regular trade */
export function isBulkExchangeItem(
  itemClass: string,
  name: string,
  baseType: string,
  _rarity?: string,
  zanaMemory?: boolean,
): boolean {
  // Items where individual attributes matter - always regular trade
  const regularTradeClasses = new Set([
    'Divination Cards',
    'Misc Map Items', // Boss invitations (ilvl, enchants)
    'Expedition Logbook', // Area level, faction, mods
    'Incubators', // ilvl requirements
    'Wombgifts', // ilvl + Hiveblood requirement vary per drop
    // GGG lists a per-name exchange slug for each PoE1 unique Sanctum relic, so
    // without this the name lookup routes them to bulk (#600, same shape as Vaal
    // Aspects #551). The regular search indexes the exchange offers too, so it
    // loses nothing, while several relic exchange markets are near-empty (The
    // Gilded Chalice: 1 offer measured mid-league) and price by ratio only.
    // Relic BASES carry no slug in either game, so this only changes uniques.
    'Relics',
  ])
  if (regularTradeClasses.has(itemClass)) return false
  // Specific items with variable properties that need regular trade
  if (baseType === "Facetor's Lens") return false
  // A Scrying Orb is Stackable Currency but carries a bound map area, so it is
  // priced per area on regular search and has no exchange listing at all (#513).
  if (baseType === 'Scrying Orb') return false
  // A Mercenary Warrant is Map Fragments, but it sells one specific mercenary --
  // build and level are the price, and there is no bulk listing to offer.
  if (baseType === MERCENARY_WARRANT_BASE_TYPE) return false
  // The four Vaal Aspects (Ambition, Beauty, Cooperation, Curiosity) are Unique
  // Pieces that transform when combined, not fungible stacks. GGG lists a slug
  // for each in the Fragments exchange group, so the name map routes them to
  // bulk -- but nobody sells them there. Measured mid-league: Cooperation had 0
  // exchange offers against a 7-8 divine regular-search market, and Ambition had
  // a single 20c offer against a 7-divine one. Price them on regular search,
  // where name + base type is an exact match (#551).
  if (baseType === 'Vaal Aspect') return false
  // Every PoE1 reliquary key (class "Vault Keys") carries a GGG exchange slug,
  // but Faustus only has a real market for Voidborn -- the commodity key.
  // Measured in the 3.29 league and Standard: all 13 other keys had 0 exchange
  // offers against live regular-search markets (Visceral: 10 listings at 17+
  // divine, 0 offers; Ancient in Standard: 932 listings, 0 offers). PoE2's
  // reliquary keys share the class name and DO trade on Ange, so this is
  // PoE1-only. Same shape as the Vaal Aspects above: slugs stay in the map,
  // the routing must not use them.
  if (getPoeVersion() === 1 && itemClass === 'Vault Keys' && baseType !== 'Voidborn Reliquary Key') return false
  // Beasts are "Stackable Currency" but have rarity Rare/Unique and need regular trade
  if (itemClass === 'Stackable Currency' && (_rarity === 'Rare' || _rarity === 'Unique')) return false
  // Modified map-class items (Magic/Rare/Unique) aren't stackable, so they can't be on
  // the bulk exchange even when the plain base carries an exchange slug -- their mods
  // (and, for uniques, name) hold the value. Route them to a regular search. Normal
  // bases still bulk if they have a slug: PoE2 tier waystones, PoE1 named maps like
  // Vaal Temple Map. Plain farmable PoE1 maps have no slug so they fall through to
  // regular search regardless.
  const isMapClass = itemClass === 'Maps' || itemClass === 'Waystones'
  if (isMapClass && (_rarity === 'Magic' || _rarity === 'Rare' || _rarity === 'Unique')) return false
  // An Originator (Zana memory) map is a separately-priced item: its exchange market
  // only exposes a bulk ratio, and that ratio reads identically to the plain map
  // market at the cheap end (both bottom out at 1c) -- there is no way to distinguish
  // them on the exchange. Price it on the regular search instead, where the
  // originator implicit, tier, and rarity are real filters (#545).
  if (isMapClass && zanaMemory) return false

  // An exchange ID is what makes bulk possible at all -- it is the only thing the
  // /exchange endpoint accepts under `want`. Belonging to a currency-ish item class
  // is not enough: Incursion vials are Stackable Currency but GGG lists no vial in
  // the exchange's own item list, so routing one to bulk could only ever render an
  // empty panel while the regular search carries a real market (#550). This also
  // covers what the PoE2 vendor-exchange path used to gate on its own: a PoE2 base
  // not yet on the exchange falls through to regular search so the user still sees
  // real listings, and the AngeBanner surfaces independently in the renderer.
  return getBulkExchangeId(name, baseType, _rarity) != null
}

export async function searchBulkExchange(
  league: string,
  itemId: string,
  currencyId: string = 'chaos',
  minimum: number = 1,
): Promise<BulkExchangeResult> {
  // "I have currency, I want to buy the item"
  const body = JSON.stringify({
    engine: 'new',
    query: {
      status: { option: 'online' },
      have: [currencyId],
      want: [itemId],
      minimum,
    },
    sort: { have: 'asc' },
  })

  const result = (await fetchJson(getTradeUrls(getPoeVersion()).exchange(league), {
    method: 'POST',
    body,
  })) as {
    id: string
    total: number
    result: Record<
      string,
      {
        id: string
        listing: {
          indexed: string
          account: { name: string; lastCharacterName?: string; online?: { league?: string }; language?: string }
          offers: Array<{
            exchange: { currency: string; amount: number; whisper: string }
            item: { currency: string; amount: number; stock: number; id: string; whisper: string }
          }>
        }
      }
    >
  }

  const listings: BulkExchangeListing[] = []
  if (result.result) {
    for (const key of Object.keys(result.result)) {
      const r = result.result[key]
      // Only process listings with exactly 1 offer (same as APT)
      if (!r.listing?.offers || r.listing.offers.length !== 1) continue
      const offer = r.listing.offers[0]
      // Filter to matching currency
      if (offer.exchange.currency !== currencyId) continue
      listings.push({
        id: r.id,
        account: r.listing.account.name,
        characterName: r.listing.account.lastCharacterName,
        online: !!r.listing.account.online,
        stock: offer.item.stock,
        pay: { amount: offer.exchange.amount, currency: offer.exchange.currency },
        get: { amount: offer.item.amount, currency: offer.item.currency },
        ratio: offer.exchange.amount / offer.item.amount,
        whisper: offer.item.whisper
          ?.replace('{0}', String(offer.item.amount))
          ?.replace('{1}', String(offer.exchange.amount)),
      })
    }
    // Sort by ratio ascending (cheapest first) and limit to 20
    listings.sort((a, b) => a.ratio - b.ratio)
    listings.splice(20)
  }

  return { total: result.total ?? 0, listings, queryId: result.id ?? '' }
}

// ─── Trade actions (Travel to Hideout / Direct Whisper) ──────────────────────
//
// A logged-in /fetch returns a signed token per listing: `hideout_token` on
// instant-buyout listings, `whisper_token` on in-person ones. The trade site's
// "Travel to Hideout" and "Direct Whisper" buttons POST that token to /whisper
// (read from the trade2 bundle: body `{ token, continue? }`, header
// `X-Requested-With: XMLHttpRequest`). For an instant listing that is in demand
// GGG answers `{ continue }` instead of `{ success }`, and the site sends it back
// on the user's next click. Tokens stay in the main process, keyed by listing id;
// bounded like the other per-listing maps.
const MAX_REMEMBERED_LISTINGS = 2000
const listingActionTokens = new Map<string, string>()
const listingContinueTokens = new Map<string, string>()

function forgetListingAction(listingId: string): void {
  listingActionTokens.delete(listingId)
  listingContinueTokens.delete(listingId)
}

function rememberActionTokens(
  entries: Array<{ id: string; listing: { hideout_token?: string; whisper_token?: string } }>,
): void {
  for (const e of entries) {
    const token = e.listing.hideout_token ?? e.listing.whisper_token
    if (!token) continue
    // A continue token belongs to the action token it answered; a refetch mints a new one.
    if (listingActionTokens.get(e.id) !== token) listingContinueTokens.delete(e.id)
    // Re-insert so the Map's order tracks recency and eviction drops the oldest listings,
    // never the ones just fetched for the results on screen.
    listingActionTokens.delete(e.id)
    listingActionTokens.set(e.id, token)
  }
  for (const oldest of listingActionTokens.keys()) {
    if (listingActionTokens.size <= MAX_REMEMBERED_LISTINGS) break
    forgetListingAction(oldest)
  }
}

/** GGG error codes on a /whisper answer that mean the token or the login behind it
 *  is no good (2 invalid query, 6 forbidden, 8 unauthorized): an expired token, or
 *  one minted for another account. The hidden trade page loads fresh tokens, so
 *  these fall back to it instead of failing on every click. */
const STALE_TOKEN_ERROR_CODES = new Set([2, 6, 8])
/** The code 2 answer that says nothing about the token: the user isn't in the game, or is in another league.
 *  The trade page would be refused the same way. */
const NOT_ONLINE = /must be online/i

/** Travel to Hideout or Direct Whisper for a fetched listing, the request the trade
 *  site's button makes. Null when this listing has no token (fetched while logged
 *  out), the login cookie has since been dropped, or GGG rejected the token as stale;
 *  the caller then falls back. */
export async function sendListingAction(listingId: string): Promise<TradeActionResult | null> {
  const token = listingActionTokens.get(listingId)
  if (!token || !tradeAuthCookie) return null
  const continueToken = listingContinueTokens.get(listingId)
  let response: unknown
  try {
    response = await fetchJson(
      getTradeUrls(getPoeVersion()).whisper,
      {
        method: 'POST',
        body: JSON.stringify({ token, ...(continueToken ? { continue: continueToken } : {}) }),
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      },
      // Never resend on our own: a retried POST could act twice.
      0,
    )
  } catch (e) {
    listingContinueTokens.delete(listingId)
    if (e instanceof TradeRequestTimeoutError) {
      // The POST went out and may have been acted on; don't invite a blind second click.
      return {
        status: 'failed',
        message: "The trade site didn't answer in time. It may still have gone through: check in game first",
      }
    }
    if (e instanceof SyntaxError) return { status: 'failed', message: 'The trade site sent an unexpected answer' }
    return { status: 'failed', message: e instanceof Error ? e.message : "The trade site didn't answer" }
  }
  const r = response as {
    success?: boolean
    continue?: string
    error?: { code?: number; message?: string }
  } | null
  if (r?.success) {
    listingContinueTokens.delete(listingId)
    return { status: 'success' }
  }
  if (typeof r?.continue === 'string' && r.continue) {
    listingContinueTokens.set(listingId, r.continue)
    return { status: 'in-demand' }
  }
  const reason = typeof r?.error?.message === 'string' ? r.error.message.replace(/^Invalid query; /, '') : ''
  if (typeof r?.error?.code === 'number' && STALE_TOKEN_ERROR_CODES.has(r.error.code) && !NOT_ONLINE.test(reason)) {
    recordMainBreadcrumb(`trade action token rejected (code ${r.error.code}); falling back to the trade page`)
    forgetListingAction(listingId)
    return null
  }
  listingContinueTokens.delete(listingId)
  return { status: 'failed', message: reason || 'The trade site turned the request down' }
}

/** Test hook: forget every remembered listing token. */
export function _resetListingActionsForTests(): void {
  listingActionTokens.clear()
  listingContinueTokens.clear()
}

// ─── Shared listing fetch helper ─────────────────────────────────────────────

async function fetchListingEntries(ids: string[], queryId: string): Promise<FetchEntry[]> {
  const fetchResult = (await fetchJson(getTradeUrls(getPoeVersion()).fetch(ids.join(','), queryId))) as {
    result: Array<FetchEntry | null>
  }

  // Same null-entry guard as searchTrade: the fetch endpoint occasionally
  // returns null for listings deleted mid-flight.
  const fetchedEntries = (fetchResult.result ?? []).filter((r): r is NonNullable<typeof r> => r != null)
  rememberActionTokens(fetchedEntries)

  broadcastNewIcons(
    harvestIcons(
      getPoeVersion(),
      fetchedEntries.map((r) => ({
        name: r.item?.name,
        baseType: r.item?.baseType ?? r.item?.typeLine,
        rarity: ['Normal', 'Magic', 'Rare', 'Unique'][r.item?.frameType ?? 0],
        icon: r.item?.icon,
      })),
    ),
  )

  return fetchedEntries
}

/** Listings of a regex map search: every item property as its own line. Price checks use parseFetchedListings. */
function parseMapListings(fetchedEntries: FetchEntry[]): TradeListing[] {
  return fetchedEntries.map((r) => ({
    id: r.id,
    price: r.listing.price ? { amount: r.listing.price.amount, currency: r.listing.price.currency } : null,
    account: r.listing.account.name,
    characterName: r.listing.account.lastCharacterName,
    online: !!r.listing.account.online,
    instantBuyout: !!r.listing.fee,
    icon: r.item?.icon,
    indexed: r.listing.indexed,
    itemData: r.item
      ? {
          name: r.item.name,
          baseType: r.item.baseType ?? r.item.typeLine,
          rarity: ['Normal', 'Magic', 'Rare', 'Unique'][r.item.frameType ?? 0] ?? 'Normal',
          // Normalize each entry to text first: GGG sends PoE2 explicit-family
          // mods as objects (text in `description`), so stripTradeTokens must not
          // receive the raw entry. Mirrors parseFetchedListings (#PoE2 fetch).
          explicitMods: (r.item.explicitMods ?? []).map((e) => stripTradeTokens(modEntryText(e))),
          implicitMods: r.item.implicitMods?.map((e) => stripTradeTokens(modEntryText(e))),
          enchantMods: r.item.enchantMods?.map((e) => stripTradeTokens(modEntryText(e))),
          runeMods: r.item.runeMods?.map((e) => stripTradeTokens(modEntryText(e))),
          modStatIds: listingModStatIds(r.item),
          // The preview colours mods by these buckets; GGG folds them all into
          // explicitMods now, so split them back out here too (#512).
          fracturedMods: pickCategory(r.item.explicitMods, 'fractured'),
          craftedMods: pickCategory(r.item.explicitMods, 'crafted'),
          foulbornMods: pickCategory(r.item.explicitMods, 'mutated'),
          desecratedMods: pickCategory(r.item.explicitMods, 'desecrated'),
          ilvl: r.item.ilvl,
          requiredLevel: listingRequiredLevel(r.item),
          sockets: socketsWithRunes(r.item),
          // ExpandedListing surfaces these flags as status chips (Corrupted, Mirrored,
          // Unidentified); the regular trade path includes them, so map-regex listings
          // should too or corrupted maps silently appear as if they weren't.
          corrupted: r.item.corrupted,
          mirrored: r.item.duplicated,
          identified: r.item.identified,
          mapProperties: r.item.properties
            ?.filter((p) => p.values?.[0]?.[0] != null)
            .map((p) => ({ name: stripTradeTokens(p.name), value: stripTradeTokens(p.values[0][0]) })),
          copyText: listingCopyText(r.item),
        }
      : undefined,
  }))
}

// ─── Map Regex Trade Search ─────────────────────────────────────────────────

// poe.re text -> trade API text overrides for mods with different wording
const MAP_MOD_TEXT_OVERRIDES: Record<string, string> = {
  'Monsters inflict # Grasping Vines on Hit': 'Monsters inflict # Grasping Vine on Hit',
  'Players are targeted by a Meteor when they use a Flask':
    'Players have #% chance to be targeted by a Meteor when they use a Flask',
  'Rare Monsters have Volatile Cores': 'Rare Monsters have #% chance to have a Volatile Core',
}

/** Wording trade can flip to the opposite stat ("increased", "more", "faster"). */
const REDUCING_TEXT_RE = /^-#|\b(?:reduced|less|fewer|slower)\b/i

/** Trade value filter for "at least `min`" of a mod. When the matched stat is worded the
 *  other way round ("costs #% reduced Tribute" is indexed as "#% increased Tribute"), the
 *  roll is stored as a negative, so the minimum becomes a max. */
function minimumRollFilter(text: string, statId: string, min: number | undefined): Record<string, unknown> {
  if (!min) return {}
  const storedNegative = REDUCING_TEXT_RE.test(text) && !REDUCING_TEXT_RE.test(statTextById(statId))
  return storedNegative ? { max: -min } : { min }
}

/** Convert want/avoid mods to trade-API stat groups. A bare string means any roll.
 *  Compound mods use | separators and are tried part by part.
 *  Unresolvable texts are silently dropped.
 *  The optional `resolveText` param replaces the default matchModToStat-based
 *  resolver; when omitted, behavior is identical to before. */
export function buildRegexStatGroups(
  avoidMods: Array<string | RegexTradeMod>,
  wantMods: Array<string | RegexTradeMod>,
  wantMode: 'any' | 'all',
  modTextOverrides: Record<string, string> = {},
  resolveText?: (text: string) => string | null,
): Array<{
  type: string
  filters: Array<{ id: string; value: Record<string, unknown> }>
  value?: Record<string, unknown>
}> {
  const defaultResolver = (text: string): string | null => {
    const parts = text.split('|')
    for (const part of parts) {
      const p = part.trim()
      const overridden = modTextOverrides[p]
      if (overridden) {
        const result = matchModToStat(overridden, false, 'explicit')
        if (result) return result.statId
      }
      const cleaned = p.replace(/#%?/g, '').trim()
      const result = matchModToStat(cleaned, false, 'explicit') ?? matchModToStat(p, false, 'explicit')
      if (result) return result.statId
    }
    return null
  }
  const resolver = resolveText ?? defaultResolver

  const toFilters = (mods: Array<string | RegexTradeMod>): Array<{ id: string; value: Record<string, unknown> }> =>
    mods.flatMap((mod) => {
      const { text, min }: RegexTradeMod = typeof mod === 'string' ? { text: mod } : mod
      const statId = resolver(text)
      return statId ? [{ id: statId, value: minimumRollFilter(text, statId, min) }] : []
    })
  const avoidFilters = toFilters(avoidMods)
  const wantFilters = toFilters(wantMods)

  const statGroups: Array<{
    type: string
    filters: Array<{ id: string; value: Record<string, unknown> }>
    value?: Record<string, unknown>
  }> = []

  if (avoidFilters.length > 0) {
    statGroups.push({ type: 'not', filters: avoidFilters })
  }

  if (wantFilters.length > 0) {
    if (wantMode === 'all') {
      statGroups.push({ type: 'and', filters: wantFilters })
    } else {
      statGroups.push({ type: 'count', filters: wantFilters, value: { min: 1 } })
    }
  }

  return statGroups
}

export async function searchMapsByRegex(
  league: string,
  tier: number,
  avoidTexts: string[],
  wantTexts: string[],
  wantMode: 'any' | 'all',
  qualifiers: Record<string, number>,
  nightmare: boolean,
  originator: boolean,
  corrupted8mod: boolean,
  tradeStatus: string,
  tradePriceOption: string,
  collapseListings: boolean = true,
): Promise<TradeResult> {
  await _ensureStatsLoaded()
  const dialect = TRADE_DIALECTS[getPoeVersion()]

  const statGroups = buildRegexStatGroups(avoidTexts, wantTexts, wantMode, MAP_MOD_TEXT_OVERRIDES)

  // Qualifier filters as map stat requirements
  const mapFilterObj: Record<string, unknown> = {
    map_tier: { min: tier, max: tier },
  }
  // The 'quantity' qualifier is labelled Atlas Drops since 3.30, which trade indexes
  // as map_bonus; map_iiq is now the quality-only Item Quantity and matches nothing.
  if (qualifiers.quantity) mapFilterObj.map_bonus = { min: qualifiers.quantity }
  if (qualifiers.packsize) mapFilterObj.map_packsize = { min: qualifiers.packsize }
  if (qualifiers.rarity) mapFilterObj.map_iir = { min: qualifiers.rarity }

  // Pseudo stat qualifiers (More Maps, More Currency, More Threads, More Div Cards)
  const pseudoQualMap: Record<string, string> = {
    moremaps: 'pseudo.pseudo_map_more_map_drops',
    morecurrency: 'pseudo.pseudo_map_more_currency_drops',
    morescarabs: 'pseudo.pseudo_map_more_scarab_drops',
    moredivcards: 'pseudo.pseudo_map_more_card_drops',
  }
  const pseudoFilters: Array<{ id: string; value: Record<string, unknown> }> = []
  for (const [key, statId] of Object.entries(pseudoQualMap)) {
    if (qualifiers[key]) pseudoFilters.push({ id: statId, value: { min: qualifiers[key] } })
  }
  if (pseudoFilters.length > 0) {
    statGroups.push({ type: 'and', filters: pseudoFilters })
  }

  // 8-mod corrupted: add pseudo affix count filter
  if (corrupted8mod) {
    statGroups.push({ type: 'and', filters: [{ id: 'pseudo.pseudo_number_of_affix_mods', value: { min: 8 } }] })
  }

  // Originator: implicit stat "Area is Influenced by the Originator's Memories"
  if (originator && !nightmare) {
    const originatorStat = matchModToStat("Area is Influenced by the Originator's Memories", false, 'implicit')
    if (originatorStat) {
      statGroups.push({ type: 'and', filters: [{ id: originatorStat.statId, value: {} }] })
    }
  }

  const miscFilters: Record<string, unknown> = {}
  if (corrupted8mod) miscFilters.corrupted = { option: 'true' }

  const query: Record<string, unknown> = {
    status: { option: tradeStatus },
    type: nightmare ? 'Nightmare Map' : { option: 'Map', discriminator: 'map' },
    stats: statGroups.length > 0 ? statGroups : [{ type: 'and', filters: [] }],
    filters: {
      type_filters: { disabled: false, filters: { rarity: { option: 'nonunique' } } },
      map_filters: { disabled: false, filters: mapFilterObj },
      ...(Object.keys(miscFilters).length > 0 ? { misc_filters: { disabled: false, filters: miscFilters } } : {}),
      trade_filters: {
        disabled: false,
        filters: {
          // Same rule as the main search: send the buyout currency for every
          // option except the "equivalent" pseudo-option, which isn't a valid
          // API value and has to leave the price filter off entirely.
          ...(tradePriceOption !== dialect.priceEquivalent
            ? { price: { min: null, max: null, option: tradePriceOption } }
            : {}),
          ...(collapseListings ? { collapse: { option: 'true' } } : {}),
        },
      },
    },
  }

  const body = JSON.stringify({ query, sort: { price: 'asc' } })

  const searchResult = (await fetchJson(getTradeUrls(getPoeVersion()).search(league), {
    method: 'POST',
    body,
  })) as TradeSearchResult

  if (!searchResult.result || searchResult.result.length === 0) {
    return { total: searchResult.total ?? 0, listings: [], queryId: searchResult.id ?? '', remainingIds: [] }
  }

  const listings = parseMapListings(await fetchListingEntries(searchResult.result.slice(0, 10), searchResult.id))

  return {
    total: searchResult.total ?? 0,
    listings,
    queryId: searchResult.id ?? '',
    remainingIds: searchResult.result.slice(10),
  }
}

/** The next page of a search. `mapSearch` is for regex map searches, so each page maps like the search's first. */
export async function fetchMoreListings(
  queryId: string,
  ids: string[],
  mapSearch = false,
): Promise<{ listings: TradeListing[]; remainingIds: string[] }> {
  const entries = await fetchListingEntries(ids.slice(0, 10), queryId)
  const listings = mapSearch ? parseMapListings(entries) : parseFetchedListings(entries)
  return { listings, remainingIds: ids.slice(10) }
}

// ─── Waystone Regex Trade Search ────────────────────────────────────────────

/** Waystone mod text -> trade stat id. Tries the RAW placeholder-preserving text
 *  first, then the number-stripped form as a fallback. Order matters: stripping the
 *  `#%` placeholder lets matchModToStat fuzzy-match a longer wrong stat -- e.g.
 *  "increased Magic Monsters" resolves to the breach/tablet "Breaches in your Maps
 *  spawn #% increased Magic Monsters" instead of the exact waystone "#% increased
 *  Magic Monsters". The raw text matches the exact stat. Waystone mod texts carry
 *  `#`/`#%` placeholders (not literal rolls), so the raw form matches directly; the
 *  default maps resolver keeps strip-first because map texts can carry literal numbers. */
function resolveWaystoneText(text: string): string | null {
  for (const part of text.split('|')) {
    const p = part.trim()
    const r = matchModToStat(p, false, 'explicit') ?? matchModToStat(p.replace(/#%?/g, '').trim(), false, 'explicit')
    if (r?.statId) return r.statId
  }
  return null
}

interface WaystoneQuantityMinimums {
  packSize: number | null
  monsterEffectiveness: number | null
  monsterRarity: number | null
  itemRarity: number | null
  dropChance: number | null
}

/** Trade's names for the waystone properties. "Magic Monsters" / "Rare Monsters" are the
 *  old names of Monster Effectiveness / Monster Rarity. */
const WAYSTONE_QUANTITY_FILTER_KEYS: Array<[keyof WaystoneQuantityMinimums, string]> = [
  ['packSize', 'map_packsize'],
  ['monsterEffectiveness', 'map_magic_monsters'],
  ['monsterRarity', 'map_rare_monsters'],
  ['itemRarity', 'map_iir'],
  ['dropChance', 'map_bonus'],
]

export async function searchWaystonesByRegex(
  league: string,
  tier: number,
  avoidMods: Array<string | RegexTradeMod>,
  wantMods: Array<string | RegexTradeMod>,
  wantMode: 'any' | 'all',
  qualifiers: {
    corrupted: boolean
    uncorrupted: boolean
    delirious: boolean
    anyPack: boolean
    rarity?: { normal: boolean; magic: boolean; rare: boolean }
    revives?: { min: number; max: number }
  },
  quantities: WaystoneQuantityMinimums,
  tradeStatus: string,
  tradePriceOption: string,
  collapseListings = true,
): Promise<TradeResult> {
  await _ensureStatsLoaded()
  const dialect = TRADE_DIALECTS[getPoeVersion()]
  const statGroups = buildRegexStatGroups(avoidMods, wantMods, wantMode, {}, resolveWaystoneText)

  // Best-effort delirious/anyPack qualifiers, matched via matchModToStat (the stat DB
  // strips the numeric roll, so the placeholder-free text is what we match against).
  const special: Array<{ id: string; value: Record<string, unknown> }> = []
  for (const text of [
    qualifiers.delirious ? 'Players in Area are Delirious' : null,
    qualifiers.anyPack ? 'Area contains additional packs of Monsters' : null,
  ]) {
    if (!text) continue
    const m = matchModToStat(text, false, 'explicit')
    if (m?.statId) special.push({ id: m.statId, value: {} })
  }
  // Match the regex's grouping so trade and regex agree: in "any" mode the regex
  // OR-joins delir/al-pac into the good group, so fold them into the want `count`
  // group (optional, part of the any-set) rather than a separate required `and`
  // group. In "all" mode the regex makes each a required term, so a separate `and`
  // group is correct.
  if (special.length > 0) {
    const countGroup = wantMode === 'any' ? statGroups.find((g) => g.type === 'count') : undefined
    if (countGroup) countGroup.filters.push(...special)
    else if (wantMode === 'any') statGroups.push({ type: 'count', filters: special, value: { min: 1 } })
    else statGroups.push({ type: 'and', filters: special })
  }

  const miscQuery: Record<string, unknown> = {}
  if (qualifiers.corrupted && !qualifiers.uncorrupted) miscQuery.corrupted = { option: 'true' }
  if (qualifiers.uncorrupted && !qualifiers.corrupted) miscQuery.corrupted = { option: 'false' }

  const mapFilters: Record<string, unknown> = { map_tier: { min: tier, max: tier } }
  // GGG indexes these inconsistently between leagues, and a dead key empties the whole
  // search, so each one goes through the same remote allowlist as the price-check chips.
  const addMapFilter = (key: string, value: { min?: number; max?: number }): void => {
    if (isEndgameFilterIndexed(`map.${key}`)) mapFilters[key] = value
  }
  for (const [field, key] of WAYSTONE_QUANTITY_FILTER_KEYS) {
    const min = quantities[field]
    if (min && min > 0) addMapFilter(key, { min })
  }
  // Same no-op cases as the regex: the full 0-6 span and an inverted range.
  const { revives, rarity } = qualifiers
  if (revives && revives.min <= revives.max && (revives.min > 0 || revives.max < 6)) {
    addMapFilter('map_revives', { min: revives.min, max: revives.max })
  }

  const typeFilters: Record<string, unknown> = { category: { option: 'map.waystone' } }
  const selectedRarities = (['normal', 'magic', 'rare'] as const).filter((k) => rarity?.[k])
  if (selectedRarities.length === 1) typeFilters.rarity = { option: selectedRarities[0] }

  const query: Record<string, unknown> = {
    status: { option: tradeStatus },
    stats: statGroups.length > 0 ? statGroups : [{ type: 'and', filters: [] }],
    filters: {
      type_filters: { disabled: false, filters: typeFilters },
      map_filters: { disabled: false, filters: mapFilters },
      ...(Object.keys(miscQuery).length > 0 ? { misc_filters: { disabled: false, filters: miscQuery } } : {}),
      trade_filters: {
        disabled: false,
        filters: {
          // Same rule as the main search: send the buyout currency for every
          // option except the "equivalent" pseudo-option, which isn't a valid
          // API value and has to leave the price filter off entirely.
          ...(tradePriceOption !== dialect.priceEquivalent
            ? { price: { min: null, max: null, option: tradePriceOption } }
            : {}),
          ...(collapseListings ? { collapse: { option: 'true' } } : {}),
        },
      },
    },
  }

  const searchResult = (await fetchJson(getTradeUrls(getPoeVersion()).search(league), {
    method: 'POST',
    body: JSON.stringify({ query, sort: { price: 'asc' } }),
  })) as TradeSearchResult

  if (!searchResult.result || searchResult.result.length === 0) {
    return { total: searchResult.total ?? 0, listings: [], queryId: searchResult.id ?? '', remainingIds: [] }
  }

  const listings = parseMapListings(await fetchListingEntries(searchResult.result.slice(0, 10), searchResult.id))
  return {
    total: searchResult.total ?? 0,
    listings,
    queryId: searchResult.id ?? '',
    remainingIds: searchResult.result.slice(10),
  }
}

// ─── Tablet Regex Trade Search ──────────────────────────────────────────────

const TABLET_MOD_LOOKUP = tabletModMap as Record<string, string>

const TABLET_TYPE_BASE_NAMES: Record<string, string> = {
  breach: 'Breach Tablet',
  delirium: 'Delirium Tablet',
  abyss: 'Abyss Tablet',
  temple: 'Temple Tablet',
  ritual: 'Ritual Tablet',
  overseer: 'Overseer Tablet',
  irradiated: 'Irradiated Tablet',
  expedition: 'Expedition Tablet',
}

/** Covers every tablet type. The implicits don't: each type has its own
 *  "Adds X to a Map / # use remaining" stat id. */
const TABLET_USES_STAT_ID = 'pseudo.pseudo_number_of_uses_remaining'

/** Tablet texts whose trade wording differs by more than the rolled number. */
const TABLET_MOD_TEXT_OVERRIDES: Record<string, string> = {
  'Abyssal Monsters have #% increased Effectiveness for each closed Pit, up to #%':
    'Abyssal Monsters have #% increased Effectiveness for each closed Pit, up to 100%',
  'The first # unearthed Runic Monsters will be Rare Monsters in Map':
    'The first unearthed Runic Monster will be a Rare Monster in Map',
}

/** The regex tab's numbered (1-2) encounter rows are the Overseer versions of these mods.
 *  Trade indexes those under their own ids; the regular ids, which tablet-mods.json maps
 *  this wording to, have next to no rolls of 2 (probed 2026-12-26). */
const OVERSEER_ENCOUNTER_STAT_IDS: Record<string, string> = {
  'Map contains # additional Shrines': 'explicit.stat_3042527515',
  'Map contains # additional Strongboxes': 'explicit.stat_3040603554',
  'Map contains # additional Essences': 'explicit.stat_2162684861',
  'Map contains # additional Azmeri Spirits': 'explicit.stat_775597083',
}

/** Tablet text -> trade stat id. tablet-mods.json first (handles the "...in Map"
 *  clipboard phrasing for mods present in that table), then raw matchModToStat, then a
 *  fallback that strips the map-scoping phrasing and retries - this catches mods newer
 *  than the tablet-mods.json snapshot whose only difference from the live stat text is
 *  the " in Map" scoping (e.g. Wombgift / Rare Breach Monster / Vruun lines). Last, a
 *  real number stands in for the placeholder, because some stat texts hard-code the
 *  count ("Expeditions contain 1 Vaal Relic in Map") and never match a "#". */
function resolveTabletText(text: string): string | null {
  for (const part of text.split('|')) {
    const raw = part.trim()
    const p = TABLET_MOD_TEXT_OVERRIDES[raw] ?? raw
    const mapped = OVERSEER_ENCOUNTER_STAT_IDS[p] ?? TABLET_MOD_LOOKUP[normalizeTabletModKey(p)]
    if (mapped) return mapped
    const cleaned = p.replace(/#%?/g, '').trim()
    const r = matchModToStat(cleaned, false, 'explicit') ?? matchModToStat(p, false, 'explicit')
    if (r?.statId) return r.statId
    const stripped = stripTabletMapScoping(p)
    if (stripped !== p) {
      const sr = matchModToStat(stripped, false, 'explicit')
      if (sr?.statId) return sr.statId
    }
    const counted = matchModToStat(p.replace('#', '1'), false, 'explicit')
    if (counted?.statId) return counted.statId
  }
  return null
}

export async function searchTabletsByRegex(
  league: string,
  wantMods: Array<string | RegexTradeMod>,
  wantMode: 'any' | 'all',
  rarity: { normal: boolean; magic: boolean; rare: boolean },
  typeFlags: Record<string, boolean>,
  uses: { enabled: boolean; value: number },
  tradeStatus: string,
  tradePriceOption: string,
  collapseListings = true,
): Promise<TradeResult> {
  await _ensureStatsLoaded()
  const dialect = TRADE_DIALECTS[getPoeVersion()]
  const statGroups = buildRegexStatGroups([], wantMods, wantMode, {}, resolveTabletText)
  // Always its own required group: in "any" mode the mods sit in a count group,
  // and the regex ANDs the uses term with them.
  if (uses.enabled) {
    statGroups.push({ type: 'and', filters: [{ id: TABLET_USES_STAT_ID, value: { min: uses.value } }] })
  }

  const typeFilterFilters: Record<string, unknown> = { category: { option: 'map.tablet' } }
  const selectedRarities = (['normal', 'magic', 'rare'] as const).filter((k) => rarity[k])
  if (selectedRarities.length === 1) typeFilterFilters.rarity = { option: selectedRarities[0] }

  // Single selected type flag narrows base type; multiple/none stays category-wide.
  const selectedTypes = Object.entries(typeFlags)
    .filter(([, v]) => v)
    .map(([k]) => k)
  const baseTypeName = selectedTypes.length === 1 ? TABLET_TYPE_BASE_NAMES[selectedTypes[0]] : undefined

  const query: Record<string, unknown> = {
    status: { option: tradeStatus },
    ...(baseTypeName ? { type: baseTypeName } : {}),
    stats: statGroups.length > 0 ? statGroups : [{ type: 'and', filters: [] }],
    filters: {
      type_filters: { disabled: false, filters: typeFilterFilters },
      trade_filters: {
        disabled: false,
        filters: {
          // Same rule as the main search: send the buyout currency for every
          // option except the "equivalent" pseudo-option, which isn't a valid
          // API value and has to leave the price filter off entirely.
          ...(tradePriceOption !== dialect.priceEquivalent
            ? { price: { min: null, max: null, option: tradePriceOption } }
            : {}),
          ...(collapseListings ? { collapse: { option: 'true' } } : {}),
        },
      },
    },
  }

  const searchResult = (await fetchJson(getTradeUrls(getPoeVersion()).search(league), {
    method: 'POST',
    body: JSON.stringify({ query, sort: { price: 'asc' } }),
  })) as TradeSearchResult

  if (!searchResult.result || searchResult.result.length === 0) {
    return { total: searchResult.total ?? 0, listings: [], queryId: searchResult.id ?? '', remainingIds: [] }
  }

  const listings = parseMapListings(await fetchListingEntries(searchResult.result.slice(0, 10), searchResult.id))
  return {
    total: searchResult.total ?? 0,
    listings,
    queryId: searchResult.id ?? '',
    remainingIds: searchResult.result.slice(10),
  }
}
