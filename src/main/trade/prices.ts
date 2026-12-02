import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, net } from 'electron'
import uniqueInfoPoe1 from '@shared/data/items/unique-info.json'
import uniqueInfoPoe2 from '@shared/data/items/unique-info-poe2.json'
import { POE_NINJA_API } from '@shared/endpoints'
import type { NinjaItemRef } from '@shared/external-link'
import { deriveItemVariant } from '@shared/external-link'
import { hasGeneratedName } from '@shared/poe-item'
import type { PriceEntry, PriceInfo } from '@shared/types'
import { getPoeVersion } from '../game-state'
import { getManifest } from '../manifest'
import {
  fetchAndBuildPoe2PriceMap,
  fetchPoe2PricesFromProxy,
  poe2LeagueToProxySlug,
  type Poe2PriceResult,
} from './prices.poe2'
import { modTemplate } from './unique-tracker'

const staticUniquesByVersion: Record<1 | 2, Record<string, string[]>> = {
  1: uniqueInfoPoe1 as Record<string, string[]>,
  2: uniqueInfoPoe2 as Record<string, string[]>,
}
// PoE1's map gets augmented at runtime from the dense endpoint; PoE2 stays
// static (poe.ninja's PoE2 overviews don't carry base info in the variant
// string the way PoE1's do, so we trust the bundled poe2db scrape).
const poe1StaticUniquesByBase = staticUniquesByVersion[1]

// Dynamic map built from poe.ninja data, falls back to cached file, then static file
let uniqueBaseMap: Record<string, string[]> = loadCachedUniquesByBase()

function getCachePath(): string {
  return join(app.getPath('userData'), 'uniques-by-base-cache.json')
}

// Merges dynamic/cached entries over the bundled static map (static supplies
// the floor, extra supplements it). Shared by the dense-response builder and
// the cache loader below.
function mergeOverStatic(extra: Record<string, Iterable<string>>): Record<string, string[]> {
  const merged = { ...(poe1StaticUniquesByBase as Record<string, string[]>) }
  for (const [base, names] of Object.entries(extra)) {
    const existing = new Set(merged[base] ?? [])
    for (const n of names) existing.add(n)
    merged[base] = [...existing]
  }
  return merged
}

function loadCachedUniquesByBase(): Record<string, string[]> {
  try {
    const cachePath = getCachePath()
    if (existsSync(cachePath)) {
      // The cache file is a point-in-time merge from the last successful
      // refreshPrices() call, not a live re-merge. Without re-merging over
      // the bundled static map here, a shipped data fix (e.g. new flask
      // bases added to unique-info.json) would stay invisible for an
      // existing user until their next successful price refresh overwrote
      // the file.
      return mergeOverStatic(JSON.parse(readFileSync(cachePath, 'utf-8')))
    }
  } catch {
    /* fall through */
  }
  return poe1StaticUniquesByBase as Record<string, string[]>
}

function saveCachedUniquesByBase(data: Record<string, string[]>): void {
  try {
    writeFileSync(getCachePath(), JSON.stringify(data), 'utf-8')
  } catch {
    /* ignore */
  }
}

// PoE2 keeps its own cache file. Both games share the userData dir and the
// app relaunches on game switch, so a shared file would let one game clobber
// the other's cached base map. Falls back to the bundled static PoE2 scrape.
function getPoe2CachePath(): string {
  return join(app.getPath('userData'), 'uniques-by-base-poe2-cache.json')
}

function loadCachedUniquesByBasePoe2(): Record<string, string[]> {
  try {
    const cachePath = getPoe2CachePath()
    if (existsSync(cachePath)) {
      return JSON.parse(readFileSync(cachePath, 'utf-8'))
    }
  } catch {
    /* fall through */
  }
  return staticUniquesByVersion[2]
}

function saveCachedUniquesByBasePoe2(data: Record<string, string[]>): void {
  try {
    writeFileSync(getPoe2CachePath(), JSON.stringify(data), 'utf-8')
  } catch {
    /* ignore */
  }
}

let uniqueBaseMapPoe2: Record<string, string[]> = loadCachedUniquesByBasePoe2()

// Cache: "<poeVersion>:<league>" -> (name -> price). Versioning the key prevents
// "Standard" from one game silently serving the other game's prices if an
// in-process flip ever happens (relaunch on game switch makes that rare today,
// but the cost of the discriminator is one string concat per refresh).
let cachedKey = ''
let priceMap = new Map<string, PriceInfo>()
// Variant-keyed prices for items that ninja's dense API splits across multiple
// lines (skill gems by level/quality/corruption, multi-link uniques by link count).
// Key shape: `${name.toLowerCase()}|${variant}`. Fallback to name-only priceMap is
// handled by lookupPriceForItem below. PoE2 populates this from the EE2 proxy for
// unique items; the direct-ninja exchange fallback leaves it empty.
let pricesByVariant = new Map<string, PriceInfo>()
let lastFetchTime = 0
// Plugin-facing price snapshot, rebuilt on each successful refresh. Separate
// from priceMap because it retains display-case names + category slugs that the
// lowercased lookup map discards.
let priceEntries: PriceEntry[] = []
// Lazily built name -> ninjaType index over priceEntries. Nulled on every
// snapshot swap so it can't outlive the entries it was derived from.
let ninjaTypeByName: Map<string, string> | null = null
let priceEntriesUpdatedAt: number | null = null
const priceUpdateListeners = new Set<() => void>()

function notifyPriceUpdate(): void {
  for (const cb of priceUpdateListeners) cb()
}

// PoE2 now uses the EE2 proxy by default (one CDN-cached request per refresh),
// matching the same load profile as PoE1's dense endpoint. Both versions use
// the same 10-minute TTL; the direct-ninja fallback path is kept but is not
// the default.
const CACHE_TTL_BY_VERSION: Record<1 | 2, number> = {
  1: 10 * 60 * 1000,
  2: 10 * 60 * 1000,
}

// Dense endpoint — returns ALL item types in one request with current prices
// (same endpoint Awakened PoE Trade uses)
const DENSE_URL = POE_NINJA_API

interface DenseLine {
  name?: string
  chaos?: number
  graph?: (number | null)[]
  variant?: string
}

interface DenseOverview {
  type: string
  lines: DenseLine[]
}

interface DenseResponse {
  currencyOverviews: DenseOverview[]
  itemOverviews: DenseOverview[]
}

/** Bare JSON GET over Electron's net stack. Exported so sibling ninja fetchers
 *  (beast-prices) can be handed a real fetcher without importing electron
 *  themselves, which keeps them unit-testable. */
export function fetchJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = net.request(url)
    request.setHeader('User-Agent', 'Scalpel-Prices')
    request.setHeader('Accept', 'application/json')
    let data = ''
    request.on('response', (response) => {
      response.on('data', (chunk) => {
        data += chunk.toString()
      })
      response.on('end', () => {
        try {
          resolve(JSON.parse(data))
        } catch (e) {
          reject(e)
        }
      })
    })
    request.on('error', reject)
    request.end()
  })
}

// Separate price map for div cards to avoid name collisions with other item types
let divCardPriceMap = new Map<string, PriceInfo>()

// Scrying Orb prices keyed by lowercased map area. Ninja's ScryingOrb overview
// names each line by its bare area ("Dunes", not "Scrying Orb (Dunes)"), a
// name that means nothing on its own in the shared name-keyed map.
let scryingOrbPriceMap = new Map<string, PriceInfo>()

// Viscera prices keyed by `${name.toLowerCase()}|${modTemplates}` since ninja
// splits each Viscera piece by its rolled implicit modifier template.
let visceraPriceMap = new Map<string, PriceInfo>()

function visceraKey(name: string, mods: string[]): string {
  return `${name.toLowerCase()}|${mods.map(modTemplate).filter(Boolean).join(' / ')}`
}

// Gem names seen in the most recent poe.ninja response. Used by the item-search
// handler to populate the gem section of the combobox -- static gem data would quickly
// rot as GGG adds/renames gems, so we rely on the live overview instead.
let gemNames: Set<string> = new Set()

// Known jewel base types for variant parsing
const JEWEL_BASES = [
  'Prismatic Jewel',
  'Cobalt Jewel',
  'Crimson Jewel',
  'Viridian Jewel',
  'Large Cluster Jewel',
  'Medium Cluster Jewel',
  'Small Cluster Jewel',
  'Timeless Jewel',
]

function buildUniquesByBaseFromDense(resp: DenseResponse): void {
  const dynamicMap: Record<string, Set<string>> = {}

  for (const overview of resp.itemOverviews ?? []) {
    if (!overview.type.startsWith('Unique')) continue

    for (const line of overview.lines ?? []) {
      if (!line.name || !line.variant) continue
      // Strip "Foulborn " prefix from name
      const name = line.name.replace(/^Foulborn\s+/i, '')

      // Try to extract base type from variant
      const parts = line.variant.split(',').map((s) => s.trim())

      // For jewels: last part is the base type
      if (overview.type === 'UniqueJewel') {
        const base = parts.find((p) => JEWEL_BASES.some((b) => p.endsWith(b)))
        if (base) {
          const baseType = JEWEL_BASES.find((b) => base.endsWith(b))!
          if (!dynamicMap[baseType]) dynamicMap[baseType] = new Set()
          dynamicMap[baseType].add(name)
        }
      }

      // For weapons/armour: find a part that matches a known base type from static data
      if (
        overview.type === 'UniqueWeapon' ||
        overview.type === 'UniqueArmour' ||
        overview.type === 'UniqueAccessory' ||
        overview.type === 'UniqueFlask'
      ) {
        for (const part of parts) {
          // Skip common non-base parts
          if (/^\d+L$/.test(part) || part === 'Relic' || part === 'Relics') continue
          if (poe1StaticUniquesByBase[part as keyof typeof poe1StaticUniquesByBase]) {
            if (!dynamicMap[part]) dynamicMap[part] = new Set()
            dynamicMap[part].add(name)
            break
          }
        }
      }
    }
  }

  // Merge dynamic data into the base map (dynamic supplements static)
  const merged = mergeOverStatic(dynamicMap)
  uniqueBaseMap = merged
  saveCachedUniquesByBase(merged)
}

// Dense overview.type -> stable category slug for the plugin price API. Mirrors
// PoE2's manifest slugs where they overlap so 'currency' is identical across
// games (the one cross-game guarantee). Unlisted types fall back to a
// kebab-cased slug of the type.
const POE1_DENSE_CATEGORY: Record<string, string> = {
  Currency: 'currency',
  Fragment: 'fragments',
  DivinationCard: 'divination-cards',
  Oil: 'oils',
  Incubator: 'incubators',
  Scarab: 'scarabs',
  Fossil: 'fossils',
  Resonator: 'resonators',
  Essence: 'essences',
}
function poe1Category(type: string): string {
  return POE1_DENSE_CATEGORY[type] ?? type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

// Dense overview.type -> poe.ninja web URL category segment for deep links.
// Intentionally omits BaseType/Flask/etc. so rare equipment lookups do not get
// tagged with a ninjaCategory and expose a Ninja link.
const POE1_NINJA_CATEGORY: Record<string, string> = {
  Currency: 'currency',
  Fragment: 'fragments',
  DivinationCard: 'divination-cards',
  Essence: 'essences',
  Scarab: 'scarabs',
  Fossil: 'fossils',
  Resonator: 'resonators',
  Oil: 'oils',
  Incubator: 'incubators',
  DeliriumOrb: 'delirium-orbs',
  Vial: 'vials',
  Omen: 'omens',
  Tattoo: 'tattoos',
  Artifact: 'artifacts',
  Invitation: 'invitations',
  Coffin: 'coffins',
  AllflameEmber: 'allflame-embers',
  Runegraft: 'runegrafts',
  ScryingOrb: 'scrying-orbs',
  Thread: 'threads',
  Astrolabe: 'astrolabes',
  EnshroudingCrystal: 'enshrouding-crystals',
  Ducat: 'ducats',
  Wombgift: 'wombgifts',
  Corpse: 'corpses',
  Beast: 'beasts',
  Map: 'maps',
  SkillGem: 'skill-gems',
  UniqueWeapon: 'unique-weapons',
  UniqueArmour: 'unique-armours',
  UniqueAccessory: 'unique-accessories',
  UniqueJewel: 'unique-jewels',
  UniqueFlask: 'unique-flasks',
  UniqueMap: 'unique-maps',
  UniqueRelic: 'unique-relics',
  UniqueTincture: 'unique-tinctures',
}

export function processDenseResponse(resp: DenseResponse, entriesOut: PriceEntry[]): void {
  let divineRate = 0

  const allOverviews = [...(resp.currencyOverviews ?? []), ...(resp.itemOverviews ?? [])]

  for (const overview of allOverviews) {
    const isDivCards = overview.type === 'DivinationCard'
    const isScryingOrb = overview.type === 'ScryingOrb'
    const isViscera = overview.type === 'Viscera'
    const isForbiddenJewel = overview.type === 'ForbiddenJewel'
    const isSkillGem = overview.type === 'SkillGem'
    const isImbuedGem = overview.type === 'ImbuedGem'
    const category = poe1Category(overview.type)
    const ninjaCategory = POE1_NINJA_CATEGORY[overview.type]
    for (const line of overview.lines ?? []) {
      const name = line.name
      const chaos = line.chaos
      if (!name) continue
      if (isSkillGem) gemNames.add(name)
      if (!chaos || chaos <= 0) continue

      if (name === 'Divine Orb') divineRate = chaos

      const info: PriceInfo = {
        chaosValue: chaos,
        divineValue: divineRate > 0 ? chaos / divineRate : undefined,
        graph: line.graph,
        ...(ninjaCategory ? { ninjaCategory } : {}),
      }
      // Imbued copies share the plain gem's name; keep them out of the
      // name-only map so a variant miss never prices a plain gem as one.
      if (!isImbuedGem) priceMap.set(name.toLowerCase(), info)
      // Variant-keyed entry too (with empty-string variant for items that don't
      // have one). Lets lookupPriceForItem hit the exact gem/link variant when
      // the caller has full item context. ninja writes gem variants as
      // "21/20c"; deriveItemVariant spells them "21 20c".
      const variant = isSkillGem ? (line.variant ?? '').replace('/', ' ') : (line.variant ?? '')
      pricesByVariant.set(`${name.toLowerCase()}|${variant}`, info)
      if (isDivCards) divCardPriceMap.set(name.toLowerCase(), info)
      if (isScryingOrb) scryingOrbPriceMap.set(name.toLowerCase(), info)
      if (isViscera && line.variant) visceraPriceMap.set(visceraKey(name, line.variant.split(' / ')), info)
      if (isForbiddenJewel && line.variant) {
        const jewel = line.variant.startsWith('Forbidden Flame, ')
          ? 'forbidden flame'
          : line.variant.startsWith('Forbidden Flesh, ')
            ? 'forbidden flesh'
            : null
        if (jewel) pricesByVariant.set(`${jewel}|${name}`, info)
      }

      entriesOut.push({
        name,
        category,
        chaosValue: chaos,
        divineValue: info.divineValue,
        graph: line.graph,
        ninjaType: overview.type,
        ...(line.variant ? { variant: line.variant } : {}),
      })
    }
  }

  // Second pass to fill in divine values for items processed before Divine Orb
  // was found. Mirrored across the variant-keyed map and the plugin entries
  // snapshot; all three need backfill since they hold distinct objects.
  if (divineRate > 0) {
    for (const map of [priceMap, pricesByVariant, visceraPriceMap]) {
      for (const [key, info] of map) {
        if (info.divineValue == null) {
          map.set(key, { ...info, divineValue: info.chaosValue / divineRate })
        }
      }
    }
    for (const entry of entriesOut) {
      if (entry.divineValue == null) entry.divineValue = entry.chaosValue / divineRate
    }
    // Ninja's dense payload normally includes a Chaos Orb line, but the
    // baseline currency is the one entry the feed can omit (it IS the unit).
    // The pair-currency display needs a lookup hit for it, so synthesize one.
    if (!priceMap.has('chaos orb')) {
      const info: PriceInfo = { chaosValue: 1, divineValue: 1 / divineRate, ninjaCategory: 'currency' }
      priceMap.set('chaos orb', info)
      pricesByVariant.set('chaos orb|', info)
      entriesOut.push({
        name: 'Chaos Orb',
        category: 'currency',
        chaosValue: info.chaosValue,
        divineValue: info.divineValue,
        ninjaType: 'Currency',
      })
    }
  }
}

/** Reset all price maps + bookkeeping in one shot. Called after a successful fetch
 *  so a failed request (offline, sleep/resume, net::ERR_NETWORK_IO_SUSPENDED) leaves
 *  the old cache intact until the next scheduled retry 10-20 min later. */
function cacheKeyFor(league: string): string {
  return `${getPoeVersion()}:${league}`
}

function resetCache(league: string, now: number): void {
  cachedKey = cacheKeyFor(league)
  priceMap = new Map()
  pricesByVariant = new Map()
  divCardPriceMap = new Map()
  scryingOrbPriceMap = new Map()
  visceraPriceMap = new Map()
  gemNames = new Set()
  priceEntries = []
  ninjaTypeByName = null
  lastFetchTime = now
}

export async function refreshPrices(league: string): Promise<void> {
  if (!league) return
  const now = Date.now()
  if (cacheKeyFor(league) === cachedKey && now - lastFetchTime < CACHE_TTL_BY_VERSION[getPoeVersion()]) return

  try {
    if (getPoeVersion() === 2) {
      const categoryByType = getManifest().poe2NinjaCategories
      const staticUniques = staticUniquesByVersion[2]
      let result: Poe2PriceResult
      if (!poe2LeagueToProxySlug(league)) {
        // The proxy only serves known league slots. A custom or older saved
        // league is an ordinary direct-ninja request, not a failed proxy call.
        result = await fetchAndBuildPoe2PriceMap(league, fetchJson, categoryByType, staticUniques)
      } else {
        try {
          result = await fetchPoe2PricesFromProxy(league, fetchJson, categoryByType, staticUniques)
        } catch (proxyErr) {
          console.warn('[FilterScalpel] EE2 proxy failed, falling back to ninja direct:', proxyErr)
          result = await fetchAndBuildPoe2PriceMap(league, fetchJson, categoryByType, staticUniques)
        }
      }
      resetCache(league, now)
      priceMap = result.priceMap
      pricesByVariant = result.pricesByVariant
      uniqueBaseMapPoe2 = result.uniquesByBase
      saveCachedUniquesByBasePoe2(result.uniquesByBase)
      priceEntries = result.entries
      ninjaTypeByName = null
      priceEntriesUpdatedAt = now
      notifyPriceUpdate()
      return
    }
    const resp = (await fetchJson(`${DENSE_URL}?league=${encodeURIComponent(league)}&language=en`)) as DenseResponse
    resetCache(league, now)
    const freshEntries: PriceEntry[] = []
    processDenseResponse(resp, freshEntries)
    buildUniquesByBaseFromDense(resp)
    priceEntries = freshEntries
    ninjaTypeByName = null
    priceEntriesUpdatedAt = now
    notifyPriceUpdate()
  } catch (e) {
    console.error('[FilterScalpel] Failed to fetch prices:', e)
    // Don't update lastFetchTime on failure so the next call retries instead of being
    // short-circuited by the cache TTL check.
  }
}

/** Forget the last-fetch timestamp so the next refreshPrices() call bypasses the TTL. */
export function invalidatePriceCache(): void {
  lastFetchTime = 0
}

/** Plugin-facing read of the current price snapshot, optionally filtered to one
 *  category slug (e.g. 'currency'). `updatedAt` is the epoch-ms of the last
 *  successful fetch, or null if none yet. */
export function getPriceEntries(category?: string): { prices: PriceEntry[]; updatedAt: number | null } {
  const prices = category ? priceEntries.filter((e) => e.category === category) : priceEntries
  return { prices, updatedAt: priceEntriesUpdatedAt }
}

/** poe.ninja's raw overview type for an item ('DivinationCard', 'Ritual', ...),
 *  or undefined when the current snapshot doesn't price it. Backs the exchange
 *  details fetch, whose `type` param rejects the kebab `category` slug. Built
 *  off priceEntries so both games share one code path. */
export function getNinjaType(name: string): string | undefined {
  if (ninjaTypeByName === null) {
    ninjaTypeByName = new Map()
    for (const e of priceEntries) {
      // An imbued copy can't be fetched by its bare name, so it never claims
      // the plain gem's name.
      if (e.ninjaType && e.ninjaType !== 'ImbuedGem') ninjaTypeByName.set(e.name.toLowerCase(), e.ninjaType)
    }
  }
  return ninjaTypeByName.get(name.toLowerCase())
}

/** Subscribe to "price snapshot refreshed" events. Fires after each successful
 *  refreshPrices(). Returns an unsubscribe function. */
export function subscribePriceUpdates(cb: () => void): () => void {
  priceUpdateListeners.add(cb)
  return () => {
    priceUpdateListeners.delete(cb)
  }
}

/** Test hook: seed the plugin price snapshot without a network call. Also fires
 *  the update emitter so subscriber wiring can be asserted. */
export function _setPriceEntriesForTests(entries: PriceEntry[], updatedAt: number | null): void {
  priceEntries = entries
  ninjaTypeByName = null
  priceEntriesUpdatedAt = updatedAt
  notifyPriceUpdate()
}

export function lookupPrice(itemName: string, baseType: string): PriceInfo | undefined {
  // Try exact name first (for uniques), then base type (for currency/fragments)
  return priceMap.get(itemName.toLowerCase()) ?? priceMap.get(baseType.toLowerCase())
}

/** Unique price lookup that disambiguates same-name / different-base
 *  uniques (e.g. Grand Spectrum Emerald vs Ruby). Tries the variant key
 *  `${name}|${baseType}` first, then the legacy name-only entry. Shared
 *  by both games: exact for PoE2 (EE2 `variant` == base type), and a
 *  strict no-regression improvement for PoE1 (name-only fallback). */
export function lookupUniquePriceForBase(name: string, baseType: string): PriceInfo | undefined {
  return pricesByVariant.get(`${name.toLowerCase()}|${baseType}`) ?? priceMap.get(name.toLowerCase())
}

/** Variant-aware price lookup. Tries the exact variant key first (e.g. "hatred|21 20c"
 *  hits the corrupt 21/20 entry), falls back to the legacy name-only lookup. The
 *  variant string comes from the shared `deriveItemVariant` helper so URL slug and
 *  price lookup always agree -- when we link a user to /skill-gems/hatred-21-20c,
 *  the price chip we show is the price ninja actually has for that page. */
export function lookupPriceForItem(item: NinjaItemRef): PriceInfo | undefined {
  // Magic/Rare items show a randomly generated title that can collide with a
  // real currency/unique name (e.g. a Hypnotic Eye Jewel rolling "Ancient
  // Orb", #501), so price them by base type only -- the name carries no
  // pricing identity for these rarities.
  if (hasGeneratedName(item.rarity)) return lookupPrice(item.baseType, item.baseType)
  // A Scrying Orb is priced by its bound area: ninja has one line per area and
  // none for the bare "Scrying Orb", so an orb with no area stays unpriced.
  if (item.baseType === 'Scrying Orb') return item.scryingArea ? lookupScryingOrbPrice(item.scryingArea) : undefined
  if (item.itemClass === 'Viscera' && item.implicits?.length) {
    const exact = visceraPriceMap.get(visceraKey(item.name, item.implicits))
    if (exact) return exact
  }
  const variant = deriveItemVariant(item)
  if (variant != null) {
    const exact = pricesByVariant.get(`${item.name.toLowerCase()}|${variant}`)
    if (exact) return exact
  }
  return lookupPrice(item.name, item.baseType)
}

/** Test hook: seed the active uniques-by-base map (both versions) so
 *  lookupBestUniquePrice has deterministic data without a network fetch. */
export function _setUniquesByBaseForTests(map: Record<string, string[]>): void {
  uniqueBaseMap = map
  uniqueBaseMapPoe2 = map
}

/** Test hook: seed both maps without making network calls. The variant entry
 *  also writes into the legacy name-keyed map (last write wins) so name-only
 *  fallbacks behave the same as in production. */
export function _setPricesForTests(entries: Array<{ name: string; variant?: string; chaos: number }>): void {
  priceMap = new Map()
  pricesByVariant = new Map()
  for (const e of entries) {
    const info = { chaosValue: e.chaos, divineValue: undefined }
    priceMap.set(e.name.toLowerCase(), info)
    pricesByVariant.set(`${e.name.toLowerCase()}|${e.variant ?? ''}`, info)
  }
}

/** Look up a divination card price specifically (avoids name collisions with other item types) */
export function lookupDivCardPrice(cardName: string): PriceInfo | undefined {
  return divCardPriceMap.get(cardName.toLowerCase())
}

/** Look up the poe.ninja price of a Scrying Orb bound to `area`, the bare map
 *  area name ("Dunes"). PoE1 only: nothing populates this map in PoE2. */
export function lookupScryingOrbPrice(area: string): PriceInfo | undefined {
  return scryingOrbPriceMap.get(area.toLowerCase())
}

/** Gem names from the most recent poe.ninja SkillGem overview. Empty until the first
 *  successful refreshPrices() call. */
export function getGemNames(): Set<string> {
  return gemNames
}

/** Active baseType -> [unique names] map. Returns the PoE1 dense-augmented map
 *  in PoE1, or the dynamic (cache-backed) PoE2 map in PoE2. */
export function getUniquesByBase(): Record<string, string[]> {
  return getPoeVersion() === 2 ? uniqueBaseMapPoe2 : uniqueBaseMap
}

// Post-atlas-rework clients print every map base as the generic "Map (Tier N)",
// so an unid unique map's base cannot say which unique dropped, and listings
// for a single unique span several tiers (Death and Taxes trades at T13 and
// T16 at once), so the tier cannot narrow the pool either. Offer every unique
// map instead (#579's never-hide policy): the names under the legacy " Map"
// base keys, plus the Distant Memory series whose legacy base was their own
// name and so never needed a base key.
const DISTANT_MEMORY_MAPS = [
  'Altered Distant Memory',
  'Augmented Distant Memory',
  'Rewritten Distant Memory',
  'Twisted Distant Memory',
]
const GENERIC_MAP_BASE = /^Map \(Tier \d+\)$/
let uniqueMapNames: string[] | null = null
function getUniqueMapNames(): string[] {
  if (!uniqueMapNames) {
    const names = new Set<string>(DISTANT_MEMORY_MAPS)
    for (const [base, list] of Object.entries(uniqueInfoPoe1)) {
      if (base.endsWith(' Map')) for (const n of list) names.add(n)
    }
    uniqueMapNames = [...names]
  }
  return uniqueMapNames
}

/** Names an unidentified unique on `baseType` could be: the uniques-by-base
 *  entry when the base is a real one, or every unique map when the base is
 *  the generic "Map (Tier N)" the modern PoE1 client prints. */
function namesForUnidBase(baseType: string): string[] | undefined {
  const direct = getUniquesByBase()[baseType]
  if (direct) return direct
  if (getPoeVersion() === 1 && GENERIC_MAP_BASE.test(baseType)) return getUniqueMapNames()
  return undefined
}

export function lookupBestUniquePrice(baseType: string): PriceInfo | undefined {
  const names = namesForUnidBase(baseType)
  if (!names) return undefined
  let best: PriceInfo | undefined
  for (const name of names) {
    const info = lookupUniquePriceForBase(name, baseType)
    if (info && (!best || info.chaosValue > best.chaosValue)) {
      best = info
    }
  }
  return best
}

/** The "which unique is this?" picker shown for an unidentified unique, priced
 *  where poe.ninja has data and sorted most-valuable first.
 *
 *  Every unique on the base is offered, priced or not. This used to skip
 *  unpriced names outside Standard on the theory that no price meant not
 *  obtainable this league, but ninja only publishes uniques with enough
 *  listings: String of Servitude has no ninja entry in *any* league, so an
 *  unid Heavy Belt could never be identified as one (#579). ~146 names across
 *  the PoE1 base map were hidden the same way. Unpriced candidates land at the
 *  bottom, where the UI renders them without a price chip. */
export function buildUnidCandidates(baseType: string): Array<{ name: string; chaosValue: number }> {
  const names = namesForUnidBase(baseType) ?? []
  // lookupUniquePriceForBase disambiguates same-name uniques by base type and
  // falls back to the name-only entry when no variant key matches.
  return names
    .map((name) => ({ name, chaosValue: lookupUniquePriceForBase(name, baseType)?.chaosValue ?? 0 }))
    .sort((a, b) => b.chaosValue - a.chaosValue)
}

/** Pick the price entry to display for an item. Identified uniques -- and every
 *  non-unique -- resolve by their own name/variant via lookupPriceForItem. An
 *  *unidentified* unique doesn't expose its name in the clipboard (PoE shows
 *  only the base), so the only thing we can price it by is its base: we estimate
 *  with the most valuable unique that drops on that base. This mirrors the
 *  best-case buildUnidCandidates list shown alongside it in preloadPriceCheck. */
export function lookupItemPrice(item: NinjaItemRef & { identified?: boolean }): PriceInfo | undefined {
  if (item.rarity === 'Unique' && !item.identified) {
    return lookupBestUniquePrice(item.baseType) ?? lookupPriceForItem(item)
  }
  return lookupPriceForItem(item)
}
