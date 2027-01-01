import { ipcMain } from 'electron'
import type Store from 'electron-store'
import type { ExchangeDetails } from '@shared/contracts/exchange'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { UniqueTrackerDetails, UniqueTrackerQuery } from '@shared/contracts/unique-tracker'
import divCardsData from '@shared/data/economy/div-cards.json'
import { getItemClasses } from '@shared/data/items/item-classes'
import { TRANSFIGURED_GEM_DISC } from '@shared/data/trade/transfigured-gems'
import { ninjaSlug, ninjaUniqueDetailsUrl } from '@shared/external-link'
import { defaultPoeItem } from '@shared/poe-item'
import { isStackTier } from '@shared/stack-tiers'
import type { AppSettings, FilterBlock, FilterFile, PoeItem, SearchableItem } from '@shared/types'
import { evaluateAndSend, preloadPriceCheck, runPriceCheck } from '../evaluation'
import { findMatchingBlocks } from '../filter/matcher'
import { getCurrentFilter, onFilterLoaded } from '../filter-state'
import { getPoeVersion } from '../game-state'
import { getManifest } from '../manifest'
import { getProfileBackedSetting } from '../profiles/profile-settings'
import { getBeastPrices } from '../trade/beast-prices'
import { fetchExchangeDetails } from '../trade/exchange-details'
import { loadIconCache } from '../trade/icon-cache'
import { fetchUniqueTracker, resolveUniqueNinjaUrl } from '../trade/unique-tracker'
import {
  fetchJson,
  getGemNames,
  getNinjaType,
  getUniquesByBase,
  lookupBestUniquePrice,
  lookupDivCardPrice,
  lookupPrice,
  lookupScryingOrbPrice,
  refreshPrices,
} from '../trade/prices'

/** Classes whose BaseTypes should surface in the item search combobox. */
const STACKABLE_CLASSES = new Set([
  'Currency',
  'Stackable Currency',
  'Divination Cards',
  'Essences',
  'Map Fragments',
  'Scarabs',
  'Incubators',
  'Delve Socketable Currency',
  'Delve Stackable Socketable Currency',
  'Expedition Logbook',
  'Heist Brooches',
  'Heist Cloaks',
  'Heist Tools',
  'Sentinel',
  'Misc Map Items',
])

/** Reverse map: base type -> item class, built lazily from the active game's
 *  class sheet. Lazy because getPoeVersion() isn't meaningful at module load
 *  time -- we resolve on first use, by which point game-state has been set. */
let _baseToClass: Record<string, string> | null = null
function getBaseToClass(): Record<string, string> {
  if (_baseToClass === null) {
    const map: Record<string, string> = {}
    for (const [cls, { bases }] of Object.entries(getItemClasses(getPoeVersion()))) {
      for (const b of bases) map[b.name] = cls
    }
    _baseToClass = map
  }
  return _baseToClass
}

export function invalidateBaseToClassCache(): void {
  _baseToClass = null
}

/** Div card name -> reward text, built once from static economy data. */
const DIV_CARD_REWARDS: Record<string, string> = (() => {
  const map: Record<string, string> = {}
  for (const card of divCardsData as Array<{ name: string; reward?: string }>) {
    if (card.reward) map[card.name] = card.reward
  }
  return map
})()

/** Build the gem list to surface in search: every gem poe.ninja knows about (pulled live
 *  from the SkillGem overview), plus every transfigured name from our local static data
 *  as a backstop (so unpriced transfigured variants don't drop out if poe.ninja omits
 *  them). Called on demand since poe.ninja data can be empty until the first fetch. */
function buildGemNames(): string[] {
  const set = new Set<string>()
  for (const n of getGemNames()) set.add(n)
  for (const transfigured of Object.keys(TRANSFIGURED_GEM_DISC)) set.add(transfigured)
  return [...set]
}

/** Support gems end in " Support"; everything else is a skill gem. Filters (NeverSink-
 *  based and most others) match these classes with `Class == "Skill Gems" "Support Gems"`
 *  -- note the exact-match operator and the `Skill Gems` name, NOT `Active Skill Gems`.
 *  Using the wrong string here drops every synthetic gem through to the filter's final
 *  catch-all block instead of the proper gem tier. */
function gemItemClass(name: string): string {
  return / Support$/.test(name) ? 'Support Gems' : 'Skill Gems'
}

/** Reverse-lookup a unique name to its base type using the live uniques-by-base map. */
function resolveUniqueBase(uniqueName: string, fallback = uniqueName): string {
  for (const [base, names] of Object.entries(getUniquesByBase())) {
    if (names.includes(uniqueName)) return base
  }
  return fallback
}

/** Scan the current filter for the first block whose BaseType condition contains
 *  `baseType` and return its Class condition value (empty string if not found). */
function findItemClassInFilter(baseType: string): string {
  const currentFilter = getCurrentFilter()
  if (!currentFilter) return ''
  for (const block of currentFilter.blocks) {
    const btCond = block.conditions.find((c) => c.type === 'BaseType' && c.values.includes(baseType))
    if (!btCond) continue
    const classCond = block.conditions.find((c) => c.type === 'Class')
    return classCond?.values[0] ?? ''
  }
  return ''
}

// Searchable-items cache: building the list walks every unique + gem + map against the
// full filter, which is hundreds of ms on a strict filter. We only recompute when the
// filter reference changes (new load / quick-update) or every 6 hours (so newly-priced
// gems from poe.ninja get picked up).
const SEARCHABLE_CACHE_TTL = 6 * 60 * 60 * 1000
let searchableCache: { filter: FilterFile; items: SearchableItem[]; computedAt: number } | null = null

/** Drop the searchable-items cache so it rebuilds against the new game's data.
 *  On the common switch path the filter reference changes (filter reload) and
 *  the cache self-invalidates, but a profile with no filter keeps the previous
 *  reference; nulling here covers that edge for the in-process game switch. */
export function invalidateSearchableItemsCache(): void {
  searchableCache = null
}

/** Evaluate a synthetic item against the filter and return the full Continue
 *  chain in file order, ending with the primary non-Continue match. When no
 *  non-Continue match is found, falls back to the last Continue-chain entry
 *  (still shown as informational). */
function resolveMatchChain(filter: FilterFile, item: PoeItem): FilterBlock[] {
  const matches = findMatchingBlocks(filter, item)
  if (matches.length === 0) return []
  const primaryIdx = matches.findIndex((m) => m.isFirstMatch)
  const chain = primaryIdx >= 0 ? matches.slice(0, primaryIdx + 1) : matches
  return chain.map((m) => m.block)
}

/** Minimal LootLabel-consumable view of a FilterBlock. Drops everything the
 *  renderer doesn't need so the IPC payload stays lean. `Minimal` visibility
 *  collapses to `Show` because the renderer only distinguishes show vs. hide. */
function toLabelBlock(block: FilterBlock): NonNullable<SearchableItem['blocks']>[number] {
  return {
    visibility: block.visibility === 'Hide' ? 'Hide' : 'Show',
    actions: block.actions,
    continue: block.continue,
  }
}

/** Build a searchable row by synthesizing a PoeItem, evaluating it against the filter,
 *  and attaching the matched Continue chain's label info. Used by uniques / maps /
 *  gems so every category shares the same "synthesize -> find chain -> package" shape. */
export function buildSearchableRow(
  filter: FilterFile,
  base: Omit<SearchableItem, 'blocks'>,
  syntheticOverrides: Partial<PoeItem>,
): SearchableItem {
  const chain = resolveMatchChain(filter, defaultPoeItem(syntheticOverrides, getPoeVersion()))
  return { ...base, blocks: chain.length > 0 ? chain.map(toLabelBlock) : null }
}

/** All gem names that should surface in search for the given filter. */
function collectGems(filter: FilterFile): SearchableItem[] {
  return buildGemNames().map((name) =>
    buildSearchableRow(
      filter,
      { name, baseType: name, itemClass: gemItemClass(name), rarity: 'Gem' },
      {
        itemClass: gemItemClass(name),
        rarity: 'Gem',
        name,
        baseType: name,
        gemLevel: 20,
        quality: 20,
        transfigured: name in TRANSFIGURED_GEM_DISC,
      },
    ),
  )
}

/** Tier 1-16 regular maps, Nightmare Map, and Tier 1-16 Originator (Zana) map variants.
 *  POE1 no longer has zone-named maps so this is the entire trade universe for maps. */
function collectMaps(filter: FilterFile): SearchableItem[] {
  const rows: SearchableItem[] = []
  const mapRow = (
    name: string,
    tier: number,
    extra?: { iconKey?: string; flags?: { zanaMemory?: boolean } },
  ): SearchableItem =>
    buildSearchableRow(
      filter,
      { name, baseType: name, itemClass: 'Maps', rarity: 'Currency', ...extra },
      {
        itemClass: 'Maps',
        rarity: 'Normal',
        name,
        baseType: name,
        mapTier: tier,
        itemLevel: 67 + tier,
        zanaMemory: extra?.flags?.zanaMemory ?? false,
      },
    )
  for (let tier = 1; tier <= 16; tier++) rows.push(mapRow(`Map (Tier ${tier})`, tier))
  rows.push(mapRow('Nightmare Map', 16))
  for (let tier = 1; tier <= 16; tier++) {
    rows.push(
      mapRow(`Map (Tier ${tier})`, tier, {
        iconKey: `Zana Map (Tier ${tier})`,
        flags: { zanaMemory: true },
      }),
    )
  }
  return rows
}

/** The active game's uniques, evaluated against the filter for LootLabel styling. */
function collectUniques(filter: FilterFile): SearchableItem[] {
  const rows: SearchableItem[] = []
  const baseToClass = getBaseToClass()
  for (const [baseType, names] of Object.entries(getUniquesByBase())) {
    const itemClass = baseToClass[baseType] ?? ''
    for (const name of names) {
      rows.push(
        buildSearchableRow(
          filter,
          { name, baseType, itemClass, rarity: 'Unique' },
          { itemClass, rarity: 'Unique', name, baseType, itemLevel: 84 },
        ),
      )
    }
  }
  return rows
}

/** Stackables (currency, div cards, fragments, scarabs, etc.) harvested from the filter
 *  itself -- these are the base types the user's filter actually cares about. */
function collectStackables(filter: FilterFile): SearchableItem[] {
  const seenBase = new Map<string, { itemClass: string; block: FilterBlock }>()
  const split = new Set<string>()
  const poe2 = getPoeVersion() === 2
  for (const block of filter.blocks) {
    const classes = block.conditions.find((c) => c.type === 'Class')?.values ?? []
    // FilterBlade lists Incubators first on mixed PoE2 currency tiers.
    const itemClass = poe2 && classes.includes('Stackable Currency') ? 'Stackable Currency' : (classes[0] ?? '')
    if (itemClass && !STACKABLE_CLASSES.has(itemClass)) continue
    for (const cond of block.conditions) {
      if (cond.type !== 'BaseType') continue
      for (const v of cond.values) {
        if (isStackTier(block)) split.add(v)
        if (!seenBase.has(v)) seenBase.set(v, { itemClass, block })
      }
    }
  }
  return [...seenBase.entries()].map(([baseType, { itemClass, block }]) => {
    const row = {
      name: baseType,
      baseType,
      itemClass,
      rarity: 'Currency' as const,
      reward: itemClass === 'Divination Cards' ? DIV_CARD_REWARDS[baseType] : undefined,
    }
    // A click opens a single. Only pay for a full match where a player-added
    // stack size can make the first block's label misleading.
    return split.has(baseType) ? buildSearchableRow(filter, row, row) : { ...row, blocks: [toLabelBlock(block)] }
  })
}

export async function buildSearchableItems(store: Store<AppSettings>, filter: FilterFile): Promise<SearchableItem[]> {
  await refreshPrices(getProfileBackedSetting(store, 'league'))
  const items = [...collectStackables(filter), ...collectUniques(filter)]
  // The map tiers and the gem list (poe.ninja's PoE1 feed plus transfigured gems) only exist in PoE1.
  if (getPoeVersion() === 1) items.push(...collectMaps(filter), ...collectGems(filter))
  return items
}

/** PoeItem overrides for a click from the item search. Gems get a 20/20 baseline plus
 *  the transfigured flag; maps parse their tier from the base type and force rarity
 *  back to 'Normal' (the search row uses 'Currency' for sort/styling, but a
 *  Currency-rarity map would fail filter blocks that gate on `Rarity Normal Magic Rare`). */
export function clickSyntheticOverrides(
  baseType: string,
  itemClass: string,
  rarity: PoeItem['rarity'],
  flags?: { zanaMemory?: boolean },
): Partial<PoeItem> {
  if (itemClass === 'Maps') {
    const tierMatch = /\(Tier (\d+)\)/.exec(baseType)
    return {
      itemClass,
      rarity: 'Normal',
      baseType,
      mapTier: tierMatch ? parseInt(tierMatch[1], 10) : 16,
      itemLevel: 83,
      zanaMemory: flags?.zanaMemory ?? false,
    }
  }
  if (rarity === 'Gem') {
    return {
      itemClass,
      rarity,
      baseType,
      gemLevel: 20,
      quality: 20,
      transfigured: baseType in TRANSFIGURED_GEM_DISC,
    }
  }
  return { itemClass, rarity, baseType }
}

/** Test-only reset for the module-level cache so test cases can assert miss-vs-hit
 *  behavior in isolation. Not exported from the module's public surface. */
export function __resetSearchableCache(): void {
  searchableCache = null
}

/** Populate the searchable-items cache for the current filter. Safe to call repeatedly
 *  -- returns the cached payload if the filter hasn't changed and the 6-hour TTL isn't
 *  up yet. Called proactively at startup and on a 6-hour interval so the no-item view's
 *  first render doesn't pay the walk-every-item cost on the main process. */
export async function primeSearchableItemsCache(store: Store<AppSettings>): Promise<void> {
  const filter = getCurrentFilter()
  if (!filter) return
  if (
    searchableCache &&
    searchableCache.filter === filter &&
    Date.now() - searchableCache.computedAt < SEARCHABLE_CACHE_TTL
  ) {
    return
  }
  const items = await buildSearchableItems(store, filter)
  searchableCache = { filter, items, computedAt: Date.now() }
}

/** Resolve one item's Currency Exchange details. Split out from the IPC handler
 *  (and injected with its two dependencies) so the slug + type derivation is
 *  testable without an electron or network stub. Returns null whenever we can't
 *  form a well-defined request -- an unknown item or an unset league -- so we
 *  never fire a request we know will 404. */
export async function resolveExchangeDetails(
  name: string,
  version: 1 | 2,
  league: string,
  deps: {
    getNinjaType: (name: string) => string | undefined
    fetchDetails: (version: 1 | 2, league: string, ninjaType: string, slug: string) => Promise<ExchangeDetails | null>
  },
): Promise<ExchangeDetails | null> {
  if (!league) return null
  const ninjaType = deps.getNinjaType(name)
  if (!ninjaType) return null
  return deps.fetchDetails(version, league, ninjaType, ninjaSlug(name))
}

function uniqueDetailsUrl(league: string): (ninjaType: string, detailsId: string) => string | null {
  return (ninjaType, detailsId) => ninjaUniqueDetailsUrl(league, getManifest().ninjaLeagues.poe1, ninjaType, detailsId)
}

export function register(store: Store<AppSettings>): void {
  // Serve the current version's runtime icon cache to the renderer on startup;
  // filled over time by harvestIcons() in trade.ts.
  ipcMain.handle('get-icon-cache', () => loadIconCache(getPoeVersion()))

  ipcMain.handle('get-uniques-for-base', (_event, baseType: string): string[] => {
    return getUniquesByBase()[baseType] ?? []
  })

  ipcMain.handle(
    'lookup-base-type',
    async (
      _event,
      baseType: string,
      itemClass: string,
      rarity?: string,
      uniqueName?: string,
      flags?: { zanaMemory?: boolean },
    ) => {
      const currentFilter = getCurrentFilter()
      if (!currentFilter) return

      // If base type or class is missing for a unique, try reverse lookup from uniques-by-base
      // and search the filter for a block containing that base type
      if (currentFilter && uniqueName && (!itemClass || !baseType || baseType === uniqueName)) {
        const foundBase = resolveUniqueBase(uniqueName, baseType)
        if (foundBase && foundBase !== uniqueName) baseType = foundBase
        if (!itemClass) itemClass = findItemClassInFilter(baseType)
      }

      const resolvedRarity = (rarity as PoeItem['rarity']) || 'Normal'
      const synthetic = defaultPoeItem(
        {
          ...clickSyntheticOverrides(baseType, itemClass, resolvedRarity, flags),
          name: uniqueName || baseType,
        },
        getPoeVersion(),
      )
      evaluateAndSend(synthetic, 'item')
      // Preload the price check too so switching to the Price tab lands on populated
      // results, matching the clipboard-hotkey behavior.
      await preloadPriceCheck(synthetic, store)
    },
  )

  // Show/Hide for every unique, derived from the already-primed searchable-items cache
  // (collectUniques evaluates each unique against the filter at ilvl 84). Reuses that
  // primed result rather than re-walking the filter per unique on each Dust-tab open, and
  // shares the combobox/LootLabel rule: an item's primary block is the last in its match
  // chain; a null chain (nothing matched) reads as shown, matching the in-game default.
  ipcMain.handle('get-unique-visibility', async (): Promise<Record<string, 'Show' | 'Hide'>> => {
    if (!getCurrentFilter()) return {}
    await primeSearchableItemsCache(store)
    const result: Record<string, 'Show' | 'Hide'> = {}
    for (const item of searchableCache?.items ?? []) {
      if (item.rarity !== 'Unique') continue
      const primary = item.blocks?.[item.blocks.length - 1]
      result[item.name] = primary?.visibility === 'Hide' ? 'Hide' : 'Show'
    }
    return result
  })

  ipcMain.handle(
    'batch-lookup-prices',
    async (
      _event,
      baseTypes: string[],
      league: string,
      uniqueTier?: boolean,
    ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> => {
      await refreshPrices(league)
      const result: Record<string, { chaosValue: number; divineValue?: number } | null> = {}
      for (const bt of baseTypes) {
        result[bt] = (uniqueTier ? lookupBestUniquePrice(bt) : undefined) ?? lookupPrice(bt, bt) ?? null
      }
      return result
    },
  )

  ipcMain.handle(
    'batch-lookup-ref-prices',
    async (
      _event,
      refs: Array<{ name: string; baseType?: string }>,
      league: string,
    ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> => {
      await refreshPrices(league)
      const result: Record<string, { chaosValue: number; divineValue?: number } | null> = {}
      for (const r of refs) {
        result[r.name] = lookupPrice(r.name, r.baseType ?? r.name) ?? null
      }
      return result
    },
  )

  ipcMain.handle(
    'sister-open-price-check',
    async (
      _event,
      ref: {
        name: string
        baseType?: string
        category: 'base' | 'unique' | 'divination' | 'gem' | 'beast'
        unidentified?: boolean
      },
    ): Promise<void> => {
      const isUnique = ref.category === 'unique' || ref.category === 'beast'
      // For uniques, resolve the base type if the ref didn't carry one. Non-uniques use
      // name == baseType (currency, fragments, div cards, gems).
      const baseType = isUnique && !ref.baseType ? resolveUniqueBase(ref.name) : (ref.baseType ?? ref.name)

      // Every PoE2 related 'base' ref is a stackable currency-like (orbs, shards,
      // fragments, omens, splinters, catalysts, reliquary keys) -- the in-game clipboard
      // prints these as "Rarity: Currency". Building them as Rarity: Normal made the price
      // panel treat them as craftable gear and stamp a synthetic ilvl:83 filter that no
      // currency listing can match, so the search returned nothing (#418).
      const isCurrency = !isUnique && ref.category === 'base' && getPoeVersion() === 2

      // Currency's class is supplied by the clipboard for real items; here we have only a
      // name. The loaded filter can list a currency base under an unrelated class (e.g. a
      // block that lumps it into "Incubators"), and any class in the bulk router's
      // regular-trade set silently forces a gear-style search. So leave currency classless:
      // items with an exchange slug bulk-search by name, the rest fall through to a regular
      // search by exact base type. Non-currency synthetics keep the filter class.
      const itemClass = isCurrency ? '' : findItemClassInFilter(baseType)

      const rarity: PoeItem['rarity'] = isUnique
        ? 'Unique'
        : ref.category === 'gem'
          ? 'Gem'
          : isCurrency
            ? 'Currency'
            : 'Normal'
      // Gems default to 20/20 (the standard trade baseline). Item-level is nulled for all
      // paths so the stat-matcher omits the ilvl chip (we don't know the actual ilvl here).
      const gemDefaults =
        rarity === 'Gem' ? { gemLevel: 20, quality: 20, transfigured: baseType in TRANSFIGURED_GEM_DISC } : {}
      const synthetic = defaultPoeItem(
        {
          itemClass,
          rarity,
          name: isUnique ? ref.name : baseType,
          baseType,
          itemLevel: 0,
          // A reward-drop unique arrives unidentified, and unid copies sell at their own
          // price, so the search opens with the Unidentified chip on (#693). The name
          // stays the real unique, which trade searches by name.
          ...(isUnique && ref.unidentified ? { identified: false } : {}),
          ...gemDefaults,
        },
        getPoeVersion(),
      )
      await runPriceCheck(synthetic, store)
    },
  )

  ipcMain.handle(
    'batch-lookup-div-card-prices',
    async (
      _event,
      cardNames: string[],
      league: string,
    ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> => {
      await refreshPrices(league)
      const result: Record<string, { chaosValue: number; divineValue?: number } | null> = {}
      for (const name of cardNames) {
        result[name] = lookupDivCardPrice(name) ?? null
      }
      return result
    },
  )

  // Div Card Explorer: poe.ninja's Scrying Orb price per map area, keyed by the
  // bare area name the renderer sent ("Dunes"). Same refresh-then-read shape as
  // the div card batch above, so both read one price snapshot.
  ipcMain.handle(
    IPC_CHANNELS.PRICES.BATCH_LOOKUP_SCRYING_ORB,
    async (
      _event,
      areas: string[],
      league: string,
    ): Promise<Record<string, { chaosValue: number; divineValue?: number } | null>> => {
      await refreshPrices(league)
      const result: Record<string, { chaosValue: number; divineValue?: number } | null> = {}
      for (const area of areas) {
        result[area] = lookupScryingOrbPrice(area) ?? null
      }
      return result
    },
  )

  // Bestiary regex tab. Lazy: only fires when that tab mounts or the user hits
  // Refresh, so sessions that never open it never pay the request. League is
  // read from the store here rather than passed by the renderer, matching
  // buildSearchableItems.
  ipcMain.handle('get-beast-prices', (_event, force?: boolean) =>
    getBeastPrices(getProfileBackedSetting(store, 'league'), fetchJson, force === true),
  )

  ipcMain.handle('exchange-details', async (_event, name: string): Promise<ExchangeDetails | null> => {
    const league = getProfileBackedSetting(store, 'league')
    // The type index is derived from the price snapshot, so make sure one exists
    // before looking the item up -- on a cold start the first price check would
    // otherwise always miss.
    await refreshPrices(league)
    return resolveExchangeDetails(name, getPoeVersion(), league, {
      getNinjaType,
      fetchDetails: (version, lg, type, slug) => fetchExchangeDetails(version, lg, type, slug, fetchJson),
    })
  })

  // Price Tracker panel for PoE1 uniques >= 1 divine. PoE2's ninja has no
  // stash history endpoint, so the panel is PoE1-only.
  ipcMain.handle('unique-tracker', async (_event, query: UniqueTrackerQuery): Promise<UniqueTrackerDetails | null> => {
    if (getPoeVersion() !== 1) return null
    const league = getProfileBackedSetting(store, 'league')
    await refreshPrices(league)
    return fetchUniqueTracker(league, query, {
      fetchJson,
      getNinjaType,
      detailsUrl: uniqueDetailsUrl(league),
      chaosPerDivine: lookupPrice('Divine Orb', 'Divine Orb')?.chaosValue,
      divineHistory: async () => {
        const d = await fetchExchangeDetails(1, league, 'Currency', ninjaSlug('Divine Orb'), fetchJson)
        return d?.pairs.find((p) => p.currency === 'chaos')?.history ?? []
      },
    })
  })

  // Exact poe.ninja page for a PoE1 unique, from ninja's own detailsId. The
  // renderer falls back to its derived slug when this resolves null.
  ipcMain.handle('ninja-unique-url', async (_event, query: UniqueTrackerQuery): Promise<string | null> => {
    if (getPoeVersion() !== 1) return null
    const league = getProfileBackedSetting(store, 'league')
    await refreshPrices(league)
    return resolveUniqueNinjaUrl(league, query, { fetchJson, getNinjaType, detailsUrl: uniqueDetailsUrl(league) })
  })

  ipcMain.handle('get-searchable-items', async (): Promise<SearchableItem[]> => {
    const filter = getCurrentFilter()
    if (!filter) return []
    if (
      !searchableCache ||
      searchableCache.filter !== filter ||
      Date.now() - searchableCache.computedAt >= SEARCHABLE_CACHE_TTL
    ) {
      const items = await buildSearchableItems(store, filter)
      searchableCache = { filter, items, computedAt: Date.now() }
    }
    return searchableCache.items
  })

  // Prime the cache when the filter changes (initial load, user swap, edit reload) and
  // every 6 hours thereafter. Debounce so rapid reloads from tier-move / block-edit
  // flows coalesce into one rebuild instead of blocking the main process on every save,
  // and so the rebuild waits until the current IPC batch is done processing.
  let primeTimer: ReturnType<typeof setTimeout> | null = null
  const prime = (): void => {
    primeSearchableItemsCache(store).catch((e) => console.error('[searchable-items] prime failed:', e))
  }
  const schedulePrime = (): void => {
    if (primeTimer) clearTimeout(primeTimer)
    primeTimer = setTimeout(() => {
      primeTimer = null
      prime()
    }, 500)
  }
  onFilterLoaded(schedulePrime)
  setInterval(prime, 6 * 60 * 60 * 1000)

  ipcMain.handle(
    'get-div-card-tiers',
    (): {
      tierStyles: Record<string, { border: string; bg: string; text: string }>
      cardTiers: Record<string, string>
      hiddenCards: Record<string, boolean>
    } => {
      const currentFilter = getCurrentFilter()
      if (!currentFilter) return { tierStyles: {}, cardTiers: {}, hiddenCards: {} }
      const tierStyles: Record<string, { border: string; bg: string; text: string }> = {}
      const cardTiers: Record<string, string> = {}
      const hiddenCards: Record<string, boolean> = {}
      for (const block of currentFilter.blocks) {
        if (!block.tierTag || block.tierTag.typePath !== 'divination') continue
        const tier = block.tierTag.tier
        const isHidden = block.visibility === 'Hide'
        const toRgba = (a: { values: string[] }): string => {
          const [r, g, b, alpha] = a.values.map(Number)
          return `rgba(${r ?? 0},${g ?? 0},${b ?? 0},${(alpha ?? 255) / 255})`
        }
        const border = block.actions.find((a) => a.type === 'SetBorderColor')
        const bg = block.actions.find((a) => a.type === 'SetBackgroundColor')
        const text = block.actions.find((a) => a.type === 'SetTextColor')
        tierStyles[tier] = {
          border: border ? toRgba(border) : 'transparent',
          bg: bg ? toRgba(bg) : 'transparent',
          text: text ? toRgba(text) : '#fff',
        }
        for (const cond of block.conditions) {
          if (cond.type === 'BaseType') {
            for (const v of cond.values) {
              cardTiers[v] = tier
              if (isHidden) hiddenCards[v] = true
            }
          }
        }
      }
      return { tierStyles, cardTiers, hiddenCards }
    },
  )
}
