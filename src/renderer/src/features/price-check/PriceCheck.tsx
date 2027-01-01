import { useState, useEffect, useLayoutEffect, useRef, useMemo, Fragment, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { PriceCheckProps, StatFilter, Listing, BulkListing } from './types'
import { searchSignature } from './search-signature'
import { getTradeUrls } from '@shared/endpoints'
import { getGameFeatures } from '@shared/game-features'
import { TRADE_TOO_COMPLEX_ERROR } from '@shared/trade-errors'
import type { ExchangeDetails } from '@shared/contracts/exchange'
import type { UniqueTrackerDetails } from '@shared/contracts/unique-tracker'
import { isVendorExchangeItem } from '@shared/data/trade/bulk-exchange-eligibility'
import { RARITY_COLORS, iconMap, getItemIcon, formatPrice, getItemSize } from './constants'
import { FilterChip } from '../../components/primitives/FilterChip'
import { FaustusBanner } from './FaustusBanner'
import { AngeBanner } from './AngeBanner'
import { ExchangePanel } from './ExchangePanel'
import { PriceTrackerPanel } from './PriceTrackerPanel'
import { TradeLoginCard } from './TradeLoginCard'
import { TradeTimeoutBanner } from './TradeTimeoutBanner'
import { ItemHeader } from './ItemHeader'
import { craftOfExileUrl } from './craft-of-exile'
import { getDustInfo } from '../../shared/dust'
import { CurrencyIcon } from '../../shared/CurrencyIcon'
import { CategoryBar, type DockCategory, returnToFirstResult } from './CategoryBar'
import { ExactChip, ItemFilterChips, StatRangeButtons, overrideMarker } from './FilterControls'
import { isItemChip, isItemChipActive, loosenStatRange } from './stat-ranges'
import { StatFilterRow } from './StatFilterRow'
import { SectionLabel, type StatSection, groupBySection, statSection, uncheckSection } from './StatSections'
import { type TradeActionStatus, TradeListings } from '../../shared/trade-results/TradeListings'
import { buildModSearch, type ModSearch } from '../../shared/trade-results/listing-mods'
import { BulkListings } from './BulkListings'
import { ListingRowsSkeleton } from './PriceCheckSkeleton'
import { RateLimitBar } from '../../components/primitives/RateLimitBar'
import { DismissibleTip } from '../../shared/DismissibleTip'
import {
  BASE_DEFAULT_ITEM_CLASSES,
  CRAFTING_READY_EXCLUDED_CLASSES,
  applyBaseModeToFilters,
  applyCraftingReadyToFilters,
  isBaseState,
  isCraftingReadyState,
  shouldIncludeImplicitsInBase,
} from './base-mode'
import { pickMercenarySupportsToEnable } from './mercenary-tighten'
import { editBoundAt, toggleFilterAt } from './toggle-filter'
import { shouldAutoBulkSearch, shouldShowExchangePanel } from './exchange-view'
import { BuyoutCurrencyChip } from './BuyoutCurrencyChip'
import type { ListedTime, PriceOption, ResultsView, StatusOption } from './search-settings'
import {
  getListedTimeOptions,
  getPriceOptions,
  defaultPriceOption,
  normalizePriceOption,
  primaryCurrencySwap,
  getStatusOptions,
} from './search-settings'
import { m } from '@shared/paraglide/messages.js'
import { SearchSettingDropdown } from './SearchSettingDropdown'
import { zebraRowBg, stripIpcErrorWrapper } from '../../shared/utils'
import { useAuth } from '../../shared/use-auth'
import { ContextMenu, type ContextMenuEntry } from '../../components/primitives/ContextMenu'
import {
  applyChoice,
  followsFracturedChoice,
  isFracturedMod,
  openingState,
  prioritizesFractured,
  onByDefault,
  type OpeningOptions,
} from './opening-state'
import { type FilterContextMenu, openFilterMenu, overrideMenuEntries, scopeEntries } from './override-menu'
import { applyOverrides, learnableChips, targetKey } from './overrides'
import {
  BASE_CHOICE,
  CRAFTING_READY_CHOICE,
  EXACT_CHOICE,
  FRACTURED_MODS_CHOICE,
  isChoice,
  type ItemOverrides,
  NO_OVERRIDES,
  type OverrideScope,
  type OverrideScopeKind,
  type OverrideTarget,
  overrideTarget,
  winningOverride,
} from '@shared/price-check-overrides'
import {
  applyMemory,
  forgetItem,
  itemMemoryKey,
  recallCategoryCurrency,
  recallItem,
  rememberCategoryCurrency,
  rememberSession,
  remembersCategoryCurrency,
  snapshotSession,
  type SessionSettings,
} from './filter-memory'
import { buildHandoff } from './trade-handoff'
import { TimeoutSearchLabel } from './TimeoutSearchLabel'
import { NoListings } from './NoListings'

/** How long the pointer rests on Search before a hover search. Passing over it on the way to the listings is quicker. */
const HOVER_SEARCH_DELAY_MS = 180

/** Filters that had an override at any point in a check, which learning must not record. Keyed by the check's
 *  own filter list, so a trip to Settings (which rebuilds the panel) doesn't lose them. */
const touchedByCheck = new WeakMap<StatFilter[], Set<string>>()

function touchedIn(check: StatFilter[]): Set<string> {
  const touched = touchedByCheck.get(check) ?? new Set<string>()
  touchedByCheck.set(check, touched)
  return touched
}

export function PriceCheck({
  item,
  priceInfo,
  statFilters: initialFilters,
  hideBondedMods,
  modHighlight,
  showNudger,
  showSearchLabels = true,
  searchOnHover = true,
  league,
  poeVersion,
  chaosPerDivine,
  poe2ChaosPerDivine,
  divineGraph,
  unidCandidates,
  sessionId,
  learnedDecisions,
  onClose: _onClose,
  onOpenWiki,
  onOpenPoeDb,
  onOpenNinja,
}: PriceCheckProps): JSX.Element {
  const tradeUrls = getTradeUrls(poeVersion)
  const craftUrl = useMemo(() => craftOfExileUrl(item, poeVersion), [item, poeVersion])
  const features = getGameFeatures(poeVersion)
  const baselineKey = poeVersion === 2 ? 'exalted' : 'chaos'
  const isDivCard = item.itemClass === 'Divination Cards'
  const [selectedUnique, setSelectedUnique] = useState<string | null>(null)
  const color = selectedUnique ? RARITY_COLORS['Unique'] : (RARITY_COLORS[item.rarity] ?? '#c8c8c8')
  const heroIcon = selectedUnique ? (iconMap[selectedUnique] ?? getItemIcon(item)) : getItemIcon(item)
  const heroName = selectedUnique ?? item.name
  const { auth, loggedIn, login } = useAuth()
  const ownAccount = auth?.loggedIn ? auth.accountName : undefined
  // Ids of pseudos the last search dropped because the user is not logged in
  // (Weighted Sum, e.g. added elemental damage on PoE2). Each drives an in-row
  // login tip under the matching filter.
  const [loginRequiredPseudoIds, setLoginRequiredPseudoIds] = useState<string[]>([])
  // Ids of Mercenary Warrant support rows the last search had to send unscoped:
  // pinning a support to its skill needs a `mercenary` stat group, and an
  // anonymous query only fits one. They still filtered, just item-wide.
  const [loginRequiredMercenaryIds, setLoginRequiredMercenaryIds] = useState<string[]>([])
  // Rate-limit state comes from main already merged across all policies we've seen. The
  // RateLimitBar handles decay + blending; we just store the latest snapshot here.
  const [rateLimitTiers, setRateLimitTiers] = useState<
    Array<{ used: number; max: number; window: number; penalty: number; lastUpdate?: number }>
  >([])
  /** Absolute epoch ms when the current trade-API penalty ends, or null when
   *  we're not in a penalty window. Broadcast from main on each 429 with a
   *  retry-after long enough to warrant surfacing (see trade.ts). Lives at
   *  this level so the Greg banner can replace the search-results area. */
  const [penaltyUntil, setPenaltyUntil] = useState<number | null>(null)

  useEffect(() => {
    const unsubRate = window.api.onRateLimit((state) => setRateLimitTiers(state.tiers))
    const unsubPenalty = window.api.onTradePenalty((until) => setPenaltyUntil(until))
    return () => {
      unsubRate()
      unsubPenalty()
    }
  }, [])

  // Whether that penalty is still running. The trade site refuses every search until it ends.
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => {
    const wait = penaltyUntil == null ? 0 : penaltyUntil - Date.now()
    setTimedOut(wait > 0)
    if (wait <= 0) return
    const id = setTimeout(() => setTimedOut(false), wait)
    return () => clearTimeout(id)
  }, [penaltyUntil])

  const [filters, setFilters] = useState<StatFilter[]>(initialFilters)
  // Right-click override menu on a row or chip: viewport coords + the
  // ORIGINAL index into `filters` of the row that was clicked, or a preset chip's choice id.
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; scale: number; target: number | string } | null>(null)
  const [overrides, setOverrides] = useState<ItemOverrides>(NO_OVERRIDES)
  // The untouched producer list, which says what "On" means for a chip.
  const openingRef = useRef(initialFilters)
  // What decides the state this check opens in, besides overrides. Set once settings have loaded.
  const optionsRef = useRef<OpeningOptions | null>(null)
  // The opening state without learning, so the settings list can tell which preferences change anything.
  const plainRef = useRef<StatFilter[]>([])
  const touchedRef = useRef(touchedIn(initialFilters))
  const touch = (rows: StatFilter[]): void => {
    for (const f of rows) touchedRef.current.add(targetKey(overrideTarget(f)))
  }
  const touchOverridden = (rows: StatFilter[], saved: ItemOverrides): void => {
    touch(rows.filter((f) => f.override))
    if (!prioritizesFractured(saved)) touch(rows.filter(followsFracturedChoice))
  }

  const forgetLearnedPreference = (filterIdx: number): void => {
    const f = filters[filterIdx]
    if (!f) return
    window.api.forgetLearnedPreference(sessionId, f.id)
    if (optionsRef.current) {
      const { [f.id]: _, ...learned } = optionsRef.current.learned ?? {}
      optionsRef.current = { ...optionsRef.current, learned }
    }
    setFilters((fs) => fs.map((x, xi) => (xi === filterIdx ? { ...x, learned: false } : x)))
  }
  const filtersRef = useRef(filters)
  const sessionIdRef = useRef(sessionId)
  // Set true once the mount effect has applied base mode + learned defaults. The capture
  // below must not fire before this: React StrictMode (dev) simulates an unmount before the
  // async default-setup runs, and a fast overlay close can race it - either would record the
  // raw matchItemMods state instead of the settled defaults, poisoning the learning data.
  const defaultsApplied = useRef(false)
  // Exact-item filter memory (filter-memory.ts): the settled defaults this check
  // opened with, so the session can be diffed against them, and whether the
  // opening state came from memory rather than the defaults.
  const memoryKey = useMemo(() => itemMemoryKey(item), [item])
  const defaultFiltersRef = useRef<StatFilter[] | null>(null)
  const defaultSettingsRef = useRef<SessionSettings | null>(null)
  const [restored, setRestored] = useState(false)
  useEffect(() => {
    filtersRef.current = filters
  }, [filters])
  useEffect(() => {
    sessionIdRef.current = sessionId
  }, [sessionId])
  useEffect(
    () => () => {
      if (!defaultsApplied.current) return
      const chips = learnableChips(filtersRef.current, touchedRef.current, plainRef.current)
      window.api.recordPrefObservation(sessionIdRef.current, chips)
    },
    [],
  )
  const [filtersCollapsed, setFiltersCollapsed] = useState(false)
  const [collapsedVisibleIndices, setCollapsedVisibleIndices] = useState<Set<number> | null>(null)
  const [expandedListing, setExpandedListing] = useState<string | null>(null)
  const [actionStatus, setActionStatus] = useState<Record<string, TradeActionStatus>>({})
  const [listings, setListings] = useState<Listing[]>([])
  const [modSearch, setModSearch] = useState<ModSearch>()
  const priceChipMinWidth = useMemo(() => {
    const maxDigits = listings.reduce((max, l) => Math.max(max, l.price ? String(l.price.amount).length : 0), 0)
    return 44 + maxDigits * 9
  }, [listings])
  const [total, setTotal] = useState<number | null>(null)
  const [queryId, setQueryId] = useState<string | null>(null)
  // Mirror of queryId for stale-response detection in loadMore. Closures capture
  // queryId at fetch-start; we compare against the ref at response-landing time
  // so an in-flight load-more doesn't pollute the next search's listings if the
  // user re-searches mid-flight. Assigned synchronously at each setQueryId call
  // site rather than via a follow-on useEffect, so a re-search registers in the
  // ref before any in-flight loadMore resumes (a useEffect would commit one
  // render late and the bug would still slip through on tight races).
  const queryIdRef = useRef<string | null>(null)
  // What the search behind queryId ran with, for the trade-site extension. Set with the result, so a
  // filter toggled afterwards (not searched yet) doesn't reach the site as if it had been.
  const searchedWithRef = useRef<{
    queryId: string
    name: string
    filters: StatFilter[]
    sentIndexes: number[]
  } | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const [remainingIds, setRemainingIds] = useState<string[]>([])
  const [loadingMore, setLoadingMore] = useState(false)
  // Auto-prefetch listings 11-20 immediately after a fresh search lands. The
  // trade API's /fetch bucket resets fast enough that one extra call back-to-
  // back is well within bounds (see src/main/trade/rate-limiter.ts). Doubles
  // the default-visible listings without the user having to click "Load more".
  // Guarded by `autoPrefetchedFor` so we only fire once per queryId, not on
  // every change to `remainingIds` (e.g. after a manual Load more click).
  const autoPrefetchedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!queryId || remainingIds.length === 0) return
    if (autoPrefetchedFor.current === queryId) return
    // Defer if a previous loadMore is still in flight (e.g. a stale auto-prefetch
    // from a prior search). Don't claim the queryId in the ref yet - the effect
    // will re-fire once `loadingMore` clears, and we'll retry then.
    if (loadingMore) return
    autoPrefetchedFor.current = queryId
    void loadMore()
  }, [queryId, remainingIds.length, loadingMore])
  const autoSearched = useRef(false)
  const lastSearchedSig = useRef<string>('')
  // Mercenary Warrants get exactly one automatic narrowing pass per item.
  const mercenaryTightened = useRef(false)
  const [isBulk, setIsBulk] = useState<boolean | null>(null)
  const [bulkListings, setBulkListings] = useState<BulkListing[]>([])
  // undefined = request in flight, null = no exchange data for this item.
  const [exchange, setExchange] = useState<ExchangeDetails | null | undefined>(undefined)
  // Bulk listings are opt-in for exchange items: the request only fires on the
  // first expand, so a normal currency check costs zero trade-API budget.
  const [listingsOpen, setListingsOpen] = useState(false)

  // Per-search settings overrides (exposed via the Settings chip). Defaults come from the
  // user's global settings once they load; left blank for "listed" ("any time").
  const [showSettings, setShowSettings] = useState(false)
  const [listedTime, setListedTime] = useState<ListedTime>('')
  const [priceOption, setPriceOption] = useState<PriceOption>(() => defaultPriceOption(poeVersion))
  // Settings/cross-currency baseline: keeps non-common Settings defaults (e.g. mirror) in the chip cycle
  // and lets cycling back to the Settings default clear the per-category override.
  const defaultPriceOptionRef = useRef<PriceOption>(defaultPriceOption(poeVersion))
  const [statusOption, setStatusOption] = useState<StatusOption>('securable')
  const [resultsView, setResultsView] = useState<ResultsView>('default')

  const usesCategoryCurrency = remembersCategoryCurrency(item.itemClass)

  const handlePriceOptionChange = (next: PriceOption): void => {
    setPriceOption(next)
    // Wait for settings to load so defaultPriceOptionRef is settled.
    if (usesCategoryCurrency && defaultsApplied.current) {
      rememberCategoryCurrency(
        localStorage,
        poeVersion,
        item.itemClass,
        next === defaultPriceOptionRef.current ? null : next,
      )
    }
  }

  const includeImplicits = shouldIncludeImplicitsInBase(item.rarity, item.corrupted, item.vestigial)
  const applyBaseMode = (): void => {
    setFilters((prev) => applyBaseModeToFilters(prev, item.rarity, item.corrupted, { vestigial: item.vestigial }))
  }

  // Gear-only: maps/tablets/relics/flasks are isEquipment but their explicit "affixes" are
  // map/monster/sanctum mods, not craftable gear prefixes/suffixes. Mirrored and corrupted
  // items are excluded too -- they can't be crafted on, and the preset chip is hidden for
  // them, so applying it would leave no way to toggle off.
  const craftingReadyEligible =
    poeVersion === 2 &&
    (item.rarity === 'Normal' || item.rarity === 'Magic') &&
    !item.mirrored &&
    !item.corrupted &&
    !CRAFTING_READY_EXCLUDED_CLASSES.has(item.itemClass)
  const applyCraftingReady = (): void => {
    setFilters((prev) => applyCraftingReadyToFilters(prev, item.rarity, item.corrupted))
  }

  // Check if this is a bulk exchange item on mount
  useEffect(() => {
    window.api.checkBulkItem(item.name, item.baseType, item.itemClass, item.rarity, item.zanaMemory).then(setIsBulk)
  }, [item.name, item.baseType, item.itemClass, item.zanaMemory])

  // Currency Exchange details. Only worth asking for items the vendor actually
  // carries -- isVendorExchangeItem is the cheap local gate in front of the
  // network call. Anything else resolves straight to null so the auto-search
  // gate isn't left waiting on a request we never made.
  useEffect(() => {
    if (!isVendorExchangeItem(poeVersion, item.itemClass, item.baseType, item.rarity)) {
      setExchange(null)
      return
    }
    let cancelled = false
    setExchange(undefined)
    window.api
      .exchangeDetails(item.baseType)
      .then((d) => {
        if (!cancelled) setExchange(d)
      })
      .catch(() => {
        if (!cancelled) setExchange(null)
      })
    return () => {
      cancelled = true
    }
  }, [item.baseType, item.itemClass, item.rarity, poeVersion])

  // Price Tracker: league history of the unlinked ninja line for identified
  // PoE1 uniques worth a divine or more. Main returns null for anything else
  // (cheap uniques, unpriced ones, PoE2), so the panel simply doesn't render.
  const [tracker, setTracker] = useState<UniqueTrackerDetails | null>(null)
  useEffect(() => {
    setTracker(null)
    if (poeVersion !== 1 || !((item.rarity === 'Unique' && item.identified) || item.itemClass === 'Viscera')) return
    let cancelled = false
    window.api
      .uniqueTracker({ name: item.name, baseType: item.baseType, modText: [...item.implicits, ...item.explicits] })
      .then((d) => {
        if (!cancelled) setTracker(d)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [
    item.name,
    item.baseType,
    item.rarity,
    item.identified,
    item.itemClass,
    item.implicits,
    item.explicits,
    poeVersion,
  ])

  // Opening preset (see resolveDefaultPreset): PoE2 Crafting Ready wins where eligible,
  // then BASE_DEFAULT_ITEM_CLASSES force Base, then the "Affixes prechecked" setting --
  // 'default' Bases uniques only, 'base' Bases everything, 'all' ticks every affix.
  const baseModeApplied = useRef(false)
  const baseModeExpandedIndices = useRef<Set<number> | null>(null)
  const keepUncheckedVisible = useRef(false)
  const neverAutoSearch = useRef(false)
  const [noFadeUnchecked, setNoFadeUnchecked] = useState(false)
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  useEffect(() => {
    if (baseModeApplied.current) return
    Promise.all([
      window.api.getSettings(),
      window.api.getPriceCheckOverrides(sessionId).catch(() => NO_OVERRIDES),
    ]).then(([s, saved]) => {
      if (baseModeApplied.current) return
      keepUncheckedVisible.current = !!s.tradeKeepUncheckedVisible
      neverAutoSearch.current = !!s.tradeNeverAutoSearch
      setNoFadeUnchecked(!!s.tradeNoFadeUnchecked)
      // Seed the per-search dropdowns from the user's global preferences --
      // except for primary-currency items, where pricing in the same currency
      // is meaningless. Override to the OTHER primary currency so the user
      // sees a real exchange rate (PoE1: chaos<->divine, PoE2: exalted<->divine).
      const crossCurrency = primaryCurrencySwap(item.name, poeVersion)
      const settingsPrice = crossCurrency ?? normalizePriceOption(s.activeProfile?.tradePriceOption, poeVersion)
      defaultPriceOptionRef.current = settingsPrice
      const defaults: SessionSettings = { listedTime, priceOption: settingsPrice, statusOption }
      if (s.tradeStatus) defaults.statusOption = s.tradeStatus as StatusOption
      if (s.tradeDefaultListedTime !== undefined) defaults.listedTime = s.tradeDefaultListedTime as ListedTime
      defaultSettingsRef.current = defaults
      // Re-checking an item the user already adjusted reopens where they left it.
      const memory = recallItem(localStorage, poeVersion, memoryKey)
      const opening = memory?.settings ?? defaults
      setPriceOption(
        usesCategoryCurrency
          ? (recallCategoryCurrency(localStorage, poeVersion, item.itemClass) ?? settingsPrice)
          : opening.priceOption,
      )
      setStatusOption(opening.statusOption)
      setListedTime(opening.listedTime)
      if (memory) {
        setRestored(true)
        // The remembered selection is the user's; don't auto-tighten on top of it.
        mercenaryTightened.current = true
      }
      if (s.tradeResultsView) setResultsView(s.tradeResultsView)
      setOverrides(saved)
      setSettingsLoaded(true)
      const options: OpeningOptions = {
        rarity: item.rarity,
        corrupted: item.corrupted,
        vestigial: item.vestigial,
        mode: s.tradeAffixesPrechecked ?? 'default',
        craftingReadyEligible,
        craftingReadySetting: s.tradePoe2CraftingReadyDefault ?? true,
        isClassDefault: BASE_DEFAULT_ITEM_CLASSES.has(item.itemClass),
        learned: learnedDecisions,
        opening: openingRef.current,
      }
      optionsRef.current = options
      plainRef.current = openingState(filters, saved, { ...options, learned: undefined }).filters
      baseModeExpandedIndices.current = openingState(filters, saved, options).keepVisible
      setFilters((prev) => {
        const settled = openingState(prev, saved, options).filters
        touchOverridden(settled, saved)
        defaultFiltersRef.current = settled
        return (memory && applyMemory(settled, memory)) ?? settled
      })
      baseModeApplied.current = true
      defaultsApplied.current = true
    })
  }, [])

  const searchName = selectedUnique ?? item.name

  const currentSig = useMemo(
    () => searchSignature(filters, { listedTime, priceOption, statusOption }),
    [filters, listedTime, priceOption, statusOption],
  )
  // Only dirty after a search has run, not while one is in progress, and never for bulk.
  const searchDirty = searched && !searching && !isBulk && currentSig !== lastSearchedSig.current

  // Persist on every change once the defaults have settled (not just on unmount,
  // so an app quit mid-check still keeps it). Back at the defaults = forget.
  useEffect(() => {
    if (!defaultsApplied.current || !defaultFiltersRef.current || !defaultSettingsRef.current) return
    const sessionPriceOption = usesCategoryCurrency ? defaultSettingsRef.current.priceOption : priceOption
    const snap = snapshotSession(
      filters,
      { listedTime, priceOption: sessionPriceOption, statusOption },
      defaultFiltersRef.current,
      defaultSettingsRef.current,
    )
    if (snap) rememberSession(localStorage, poeVersion, memoryKey, snap)
    else forgetItem(localStorage, poeVersion, memoryKey)
  }, [filters, listedTime, priceOption, statusOption, memoryKey, poeVersion, usesCategoryCurrency])

  // Filters or search settings differ from what Scalpel would open with. The
  // picked unid candidate is not part of this: Reset keeps it.
  const differsFromDefaults =
    defaultsApplied.current &&
    defaultFiltersRef.current !== null &&
    defaultSettingsRef.current !== null &&
    snapshotSession(
      filters,
      {
        listedTime,
        priceOption: usesCategoryCurrency ? defaultSettingsRef.current.priceOption : priceOption,
        statusOption,
      },
      defaultFiltersRef.current,
      defaultSettingsRef.current,
    ) !== null

  /** Rows that stay above the "more filters" fold for a given filter state. */
  const rowsAboveFold = (active: StatFilter[]): Set<number> => {
    // Enabled filters stay visible when collapsed.
    // Also keep rows that were originally on before auto-Base disabled them, so the user
    // can still see the "turned off" rows above the fold rather than hidden behind "more filters".
    const visible = new Set(active.map((f, i) => (f.enabled ? i : -1)).filter((i) => i >= 0))
    if (baseModeExpandedIndices.current) {
      for (const i of baseModeExpandedIndices.current) visible.add(i)
    }
    // A Forbidden Shako's randomized supports stay above the fold even when unchecked.
    // When both slots roll the SAME support only the higher one can be searched (two filters on one indexable id
    // match nothing), so the twin arrives disabled -- but it is still a mod printed on
    // the item, and hiding it reads as the price checker having lost it (#564).
    active.forEach((f, i) => {
      if (f.randomSupport) visible.add(i)
    })
    return visible
  }

  const resetToDefaults = (): void => {
    const df = defaultFiltersRef.current
    const ds = defaultSettingsRef.current
    if (!df || !ds) return
    setFilters(df)
    // Bring back rows a search or "hide unused" folded away while they were unticked.
    setCollapsedVisibleIndices((prev) => prev && new Set([...prev, ...rowsAboveFold(df)]))
    setListedTime(ds.listedTime)
    if (!usesCategoryCurrency) setPriceOption(ds.priceOption)
    setStatusOption(ds.statusOption)
    setRestored(false)
  }
  // The Currency Exchange dashboard is up and has taken over the results area.
  const showExchangePanel = shouldShowExchangePanel({ isBulk, details: exchange })

  // Retire the previous query before requesting a new one, so its trade handoff and any
  // late page of prefetched results are gone. Its listings stay on screen, marked as old,
  // until the new ones land or the search fails.
  const beginSearch = (): void => {
    queryIdRef.current = null
    searchedWithRef.current = null
    autoPrefetchedFor.current = null
    setQueryId(null)
    setRemainingIds([])
    setLoginRequiredPseudoIds([])
    setLoginRequiredMercenaryIds([])
    setSearching(true)
    setError(null)
    // Keep a countdown that is still running, whatever started this search.
    setPenaltyUntil((until) => (until != null && until > Date.now() ? until : null))
    setSearched(true)
  }

  const dropResults = (): void => {
    setListings([])
    setBulkListings([])
    setTotal(null)
    setExpandedListing(null)
  }

  const doBulkSearch = async (): Promise<void> => {
    beginSearch()
    dropResults()
    try {
      // PriceInfo.chaosValue keeps its PoE1 name but semantically means
      // "baseline currency count" -- chaos in PoE1, exalted in PoE2 -- so the
      // currency we offer to pay with follows the active game's baseline. For
      // primary-currency items we override to the OTHER primary so we're not
      // pricing divines in divines (the rate would always be 1:1).
      const swap = primaryCurrencySwap(item.name, poeVersion)
      const payWith =
        swap ??
        (priceInfo?.divineValue != null && priceInfo.divineValue >= 1 ? 'divine' : features.bulkBaselineCurrency)
      const result = await window.api.bulkExchange(item.name, item.baseType, payWith, item.zanaMemory)
      setBulkListings(result.listings)
      setTotal(result.total)
      setQueryId(result.queryId)
      queryIdRef.current = result.queryId
    } catch (e) {
      setError(stripIpcErrorWrapper(e instanceof Error ? e.message : m.price_check_search_failed()))
    }
    setSearching(false)
  }

  // `overrideFilters` is the tightening pass re-searching with rows it has just
  // switched on: setFilters won't have landed by the time we need them, so the
  // array travels by argument rather than through state. `changes` is the same for
  // the suggestions under an empty result, which start a normal new search. `keepRows`
  // leaves unticked rows where they are: a hover search must not move what is under the pointer.
  const doSearch = async (
    overrideFilters?: StatFilter[],
    changes: { filters?: StatFilter[]; statusOption?: StatusOption; keepRows?: boolean } = {},
  ): Promise<void> => {
    const active = overrideFilters ?? changes.filters ?? filters
    const status = changes.statusOption ?? statusOption
    // The tightening pass follows a search that just succeeded. Keep those results until
    // it lands, so a failure (a rate limit, usually) leaves them on screen.
    if (overrideFilters) setSearching(true)
    else beginSearch()
    // With "don't hide unchecked" on, still collapse on the first auto-search, then skip
    // re-collapse on subsequent manual searches. If "don't auto-search initially" is also on, there
    // is no auto-search -- the user is actively unchecking from the start, so skip even the
    // first manual search.
    const skipCollapse = changes.keepRows || (keepUncheckedVisible.current && (searched || neverAutoSearch.current))
    if (!skipCollapse) {
      setFiltersCollapsed(true)
      setCollapsedVisibleIndices(rowsAboveFold(active))
    }
    lastSearchedSig.current = searchSignature(active, { listedTime, priceOption, statusOption: status })
    try {
      const result = await window.api.tradeSearch(
        {
          name: searchName,
          baseType: item.baseType,
          itemClass: item.itemClass,
          rarity: item.rarity,
          armour: item.armour,
          evasion: item.evasion,
          energyShield: item.energyShield,
          ward: item.ward,
          block: item.block,
          vaalGem: item.vaalGem,
        },
        active,
        { listedTime, priceOption, statusOption: status },
      )
      setListings(result.listings)
      if (!overrideFilters) setExpandedListing(null)
      setModSearch(buildModSearch(active, result.loginRequiredPseudoIds))
      setTotal(result.total)
      setQueryId(result.queryId)
      queryIdRef.current = result.queryId
      // The rows main's query builder actually sent, as indexes into `active`; none if it didn't say.
      searchedWithRef.current = {
        queryId: result.queryId,
        name: searchName,
        filters: active,
        sentIndexes: result.sentFilterIndexes ?? [],
      }
      setRemainingIds(result.remainingIds ?? [])
      setLoginRequiredPseudoIds(result.loginRequiredPseudoIds ?? [])
      setLoginRequiredMercenaryIds(result.loginRequiredMercenaryIds ?? [])

      // Mercenary Warrants open on skills alone, which prices the build rather
      // than the warrant. The comps that just came back are the cheapest ones
      // matching those skills, so they say which of this warrant's supports are
      // unusual -- tick those and search again. Once per item: after this the
      // user owns the selection, including if they clear it.
      if (!mercenaryTightened.current) {
        // An override saved while the search was running decides its row here too.
        const now = filtersRef.current
        const candidates = active.map((f, i) =>
          now[i]?.override ? { ...f, enabled: now[i].enabled, override: now[i].override } : f,
        )
        const picks = pickMercenarySupportsToEnable(candidates, result.listings, result.total)
        if (picks.length > 0) {
          mercenaryTightened.current = true
          const tightened = candidates.map((f, i) => (picks.includes(i) ? { ...f, enabled: true } : f))
          // Scalpel picked these, not the user: they are part of the defaults the
          // filter memory diffs against.
          if (defaultFiltersRef.current) {
            defaultFiltersRef.current = defaultFiltersRef.current.map((f, i) =>
              picks.includes(i) ? { ...f, enabled: true } : f,
            )
          }
          // Positional, not a wholesale replace: a chip the user clicked while the
          // search was in flight would otherwise be reverted. Toggling only flips
          // `enabled`, so the indices still line up. If they did click, the query
          // we are about to send no longer matches state and the panel says so.
          setFilters((prev) => prev.map((f, i) => (picks.includes(i) ? { ...f, enabled: true } : f)))
          await doSearch(tightened, changes)
        }
      }
    } catch (e) {
      if (!overrideFilters) dropResults()
      setError(stripIpcErrorWrapper(e instanceof Error ? e.message : m.price_check_search_failed()))
    }
    setSearching(false)
  }

  // Closing the login window without logging in would only get the same answer, so don't search.
  const loginAndSearch = async (): Promise<void> => {
    await login()
    if ((await window.api.poeCheckAuth()).loggedIn) void doSearch()
  }

  // Read when the wait is over, so it searches with the filters as they are then.
  const hoverSearch = useRef(() => {})
  hoverSearch.current = () => {
    if (searchOnHover && searchDirty && !timedOut) void doSearch(undefined, { keepRows: true })
  }
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>()
  // Search stays put while the listings scroll, so scrolling can bring it under a pointer that
  // never moved. That is not hovering: wait for the pointer itself to move.
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const pointerMoved = (e: MouseEvent): boolean => pointer.current?.x !== e.clientX || pointer.current.y !== e.clientY
  const scrolledUnder = useRef(false)
  const startHoverSearch = (): void => {
    clearTimeout(hoverTimer.current)
    hoverTimer.current = setTimeout(() => hoverSearch.current(), HOVER_SEARCH_DELAY_MS)
  }
  const cancelHoverSearch = (): void => {
    clearTimeout(hoverTimer.current)
    scrolledUnder.current = false
  }
  useEffect(() => cancelHoverSearch, [])

  // New results start at the first listing. The filters stay as they were, open or collapsed.
  const workspace = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = workspace.current?.querySelector('[data-dock-list]')
    if (queryId && list) returnToFirstResult(list)
  }, [queryId])
  const searchLocked = searching || timedOut
  // Gold only when there is something to search for: the first search, a change, or a failed one to retry.
  const searchCalls = !searchLocked && (!searched || searchDirty || error != null)

  const loadMore = async (): Promise<void> => {
    if (!queryId || remainingIds.length === 0 || loadingMore) return
    const fetchQueryId = queryId
    setLoadingMore(true)
    try {
      const result = await window.api.fetchMoreListings(fetchQueryId, remainingIds)
      // Stale-response guard: drop the response if the user has re-searched
      // (queryId changed) while this fetch was in flight. Without this, the
      // prior search's listings would append onto the new search's results.
      if (queryIdRef.current !== fetchQueryId) return
      setListings((prev) => [...prev, ...result.listings])
      setRemainingIds(result.remainingIds)
    } catch {
      // silently fail
    } finally {
      setLoadingMore(false)
    }
  }

  // Auto-search on first mount (wait for bulk check AND settings load first).
  // Gated by the "Don't auto-search initially" setting -- user must click Search manually in that case.
  useEffect(() => {
    if (isBulk === null) return // still checking
    if (!settingsLoaded) return
    if (neverAutoSearch.current) return
    // Exchange items are still resolving their details; searching now would burn
    // a trade request whose results the dashboard is about to hide.
    if (isBulk && exchange === undefined) return
    if (!autoSearched.current && (!unidCandidates || selectedUnique)) {
      autoSearched.current = true
      if (isBulk) {
        if (shouldAutoBulkSearch({ isBulk, details: exchange })) doBulkSearch()
      } else {
        doSearch()
      }
    }
  }, [selectedUnique, isBulk, settingsLoaded, exchange])

  const showFilterMenu: FilterContextMenu<number | string> = (target, x, y, scale) => {
    // Overrides arrive with the defaults. Before that there is nothing to change.
    if (defaultsApplied.current) setRowMenu({ target, x, y, scale })
  }

  // Answers come back in the order they were asked for, and each holds every earlier change.
  const changeOverride = (target: OverrideTarget, request: Promise<ItemOverrides>): void => {
    request.then(
      (next) => {
        const defaults = defaultFiltersRef.current
        const options = optionsRef.current
        if (!defaults || !options) return
        const settled = openingState(openingRef.current, next, options).filters
        const apply = (rows: StatFilter[]): StatFilter[] =>
          isChoice(target.id)
            ? applyChoice(rows, target.id, next, settled)
            : applyOverrides(rows, next, openingRef.current, target)
        touchOverridden(filtersRef.current, next)
        if (target.id === FRACTURED_MODS_CHOICE) touch(filtersRef.current.filter(followsFracturedChoice))
        else if (!isChoice(target.id)) touchedRef.current.add(targetKey(target))
        setOverrides(next)
        // Defaults first, so neither Reset nor the exact-item memory sees an override as an edit.
        const nextDefaults = apply(defaults)
        defaultFiltersRef.current = nextDefaults
        setFilters(apply)
        // A choice can tick rows that a search folded away.
        if (isChoice(target.id)) {
          setCollapsedVisibleIndices((prev) => prev && new Set([...prev, ...rowsAboveFold(nextDefaults)]))
        }
      },
      () => {},
    )
  }

  const scopeActions = (target: OverrideTarget, text: string) => ({
    set: (scope: OverrideScopeKind, enabled: boolean) =>
      changeOverride(target, window.api.setPriceCheckOverride(sessionId, scope, target, enabled, text)),
    clear: (scope: OverrideScopeKind) =>
      changeOverride(target, window.api.clearPriceCheckOverride(sessionId, scope, target)),
  })

  const menuEntries = (target: number | string): ContextMenuEntry[] => {
    const options = optionsRef.current
    if (!options) return []
    if (typeof target === 'string') {
      const byDefault = onByDefault({ id: target }, undefined, overrides, options)
      return scopeEntries({ id: target }, overrides, byDefault, scopeActions({ id: target }, ''))
    }
    const f = filters[target]
    if (!f) return []
    const byDefault = onByDefault(overrideTarget(f), target, overrides, options)
    const fractured = scopeActions({ id: FRACTURED_MODS_CHOICE }, '')
    return overrideMenuEntries(f, overrides, filters.some(isFracturedMod), byDefault, {
      ...scopeActions(overrideTarget(f), f.text),
      forget: () => forgetLearnedPreference(target),
      prioritizeFractured: (next) => (next ? fractured.clear('all') : fractured.set('all', false)),
    })
  }

  /** The scope of the player's own default for a preset chip, if there is one. */
  const choiceScope = (id: string): OverrideScope | undefined => {
    const won = winningOverride(overrides, { id })
    return won && { kind: won.scope, value: won.value }
  }

  const toggleFilter = (idx: number): void => {
    setFilters((prev) => toggleFilterAt(prev, idx))
  }

  const updateFilterMin = (idx: number, val: string): void => {
    setFilters((prev) => editBoundAt(prev, idx, 'min', val === '' ? null : parseFloat(val)))
  }

  const updateFilterMax = (idx: number, val: string): void => {
    setFilters((prev) => editBoundAt(prev, idx, 'max', val === '' ? null : parseFloat(val)))
  }

  const loosen = (percent: number): StatFilter[] => filters.map((f) => loosenStatRange(f, percent))

  // The seller type an empty search left out. Both and Any already include it.
  const widenSellers =
    statusOption === 'securable' || statusOption === 'online'
      ? {
          label:
            statusOption === 'securable' ? m.price_check_suggest_in_person() : m.price_check_suggest_instant_buyout(),
          onClick: () => {
            setStatusOption('available')
            void doSearch(undefined, { statusOption: 'available' })
          },
        }
      : undefined

  const allIcons = iconMap as Record<string, string>

  return (
    <div
      ref={workspace}
      onMouseMove={(e) => {
        pointer.current = { x: e.clientX, y: e.clientY }
      }}
      className="price-workspace flex flex-col flex-1 min-h-0 bg-bg"
    >
      {/* Item header */}
      <ItemHeader
        heroIcon={heroIcon}
        heroName={heroName}
        baseType={item.baseType}
        color={color}
        isDivCard={isDivCard}
        priceInfo={priceInfo}
        chaosPerDivine={chaosPerDivine}
        poe2ChaosPerDivine={poe2ChaosPerDivine}
        divineGraph={divineGraph}
        stackSize={item.stackSize > 1 ? item.stackSize : undefined}
        maxStackSize={item.maxStackSize}
        dustInfo={getDustInfo(item)}
        areaLevel={item.monsterLevel}
        heistJobs={item.heistJobs}
        craftUrl={craftUrl}
        onOpenWiki={onOpenWiki}
        onOpenPoeDb={onOpenPoeDb}
        onOpenNinja={onOpenNinja}
      />

      {/* The empty first item gives the top its gap. As padding, it would also hold the pinned rows
          that far from the edge. Isolated so the pinned rows' z-indexes stay below the header's rate table. */}
      <div
        data-dock-list
        className="price-list isolate flex-1 overflow-y-auto px-[14px] pb-[10px] flex flex-col gap-[10px] before:content-[''] before:shrink-0"
      >
        {/* Unidentified unique: show candidate selection */}
        {unidCandidates && (
          <div
            className="flex gap-[6px] flex-wrap overflow-x-hidden shrink-0"
            style={{
              maxHeight: selectedUnique ? 0 : 200,
              overflowY: selectedUnique ? 'hidden' : 'auto',
              opacity: selectedUnique ? 0 : 1,
              transition: 'max-height 0.3s ease-out, opacity 0.2s ease-out',
              marginBottom: selectedUnique ? -10 : 0,
            }}
          >
            {unidCandidates.map((c) => {
              const iconUrl = allIcons[c.name]
              // Scale based on inventory size, normalize to ~50px tall
              const size = getItemSize(item.itemClass, c.name)
              const h = size[1]
              const w = size[0]
              const imgH = Math.min(60, Math.max(44, h * 20))
              const imgW = Math.max(36, Math.round(imgH * (w / h)))
              return (
                <div
                  key={c.name}
                  onClick={() => {
                    setSelectedUnique(c.name)
                    autoSearched.current = false
                  }}
                  className="flex flex-col items-center gap-1 px-[10px] py-2 bg-black/20 border border-border rounded-[6px] cursor-pointer overflow-hidden relative"
                  style={{ minWidth: 70 }}
                >
                  {/* Glow */}
                  {iconUrl && (
                    <img
                      src={iconUrl}
                      alt=""
                      className="absolute pointer-events-none"
                      style={{
                        top: '30%',
                        left: '50%',
                        transform: 'translate(-50%, -50%)',
                        width: imgW * 2.5,
                        height: imgH * 2.5,
                        objectFit: 'contain',
                        filter: 'blur(16px) saturate(2)',
                        opacity: 0.3,
                      }}
                    />
                  )}
                  {iconUrl ? (
                    <img
                      src={iconUrl}
                      alt=""
                      className="relative object-contain"
                      style={{
                        width: imgW,
                        height: imgH,
                      }}
                    />
                  ) : (
                    <div
                      className="rounded-[3px]"
                      style={{ width: 30, height: 40, background: 'rgba(255,255,255,0.05)' }}
                    />
                  )}
                  <span className="relative text-[9px] font-semibold text-center leading-tight text-[#af6025]">
                    {c.name}
                  </span>
                  {c.chaosValue > 0 &&
                    (() => {
                      // Roll high-baseline candidates (e.g. Headhunter at 11.9k exalted)
                      // up to divines once they clear one divine, matching PriceChip.
                      const useDivine = chaosPerDivine != null && chaosPerDivine > 0 && c.chaosValue >= chaosPerDivine
                      return (
                        <span className="relative flex items-center gap-[2px] text-[9px] font-[inherit] text-text-dim">
                          {formatPrice(useDivine ? c.chaosValue / chaosPerDivine : c.chaosValue)}
                          <CurrencyIcon name={useDivine ? 'divine' : baselineKey} size={12} />
                        </span>
                      )
                    })()}
                </div>
              )
            })}
          </div>
        )}

        {!isBulk && filters.some((f) => isItemChip(f) || f.value != null || f.min != null || f.max != null) && (
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {!showNudger && (
                <span
                  className="flex empty:hidden"
                  onContextMenu={(e) => openFilterMenu(e, EXACT_CHOICE, showFilterMenu)}
                >
                  <ExactChip filters={filters} setFilters={setFilters} override={choiceScope(EXACT_CHOICE)} />
                </span>
              )}
              {/* Base chip -- hidden for mirrored items, which can't be crafted on.
                  Keyed off the item property, not the mirrored search chip's state,
                  so toggling that filter on a non-mirrored item doesn't drop the chip. */}
              {(() => {
                if (item.mirrored) return null

                const isBaseMode = isBaseState(filters, { rarity: item.rarity, includeImplicits })

                return (
                  <span className="flex" onContextMenu={(e) => openFilterMenu(e, BASE_CHOICE, showFilterMenu)}>
                    <FilterChip
                      compact
                      label={m.price_check_base()}
                      active={isBaseMode}
                      {...overrideMarker(choiceScope(BASE_CHOICE))}
                      onClick={() => {
                        applyBaseMode()
                        // Promote implicit/enchant filters into the visible set when we're enabling them
                        if (includeImplicits && collapsedVisibleIndices) {
                          const promoted = new Set(collapsedVisibleIndices)
                          filters.forEach((f, i) => {
                            if (f.type === 'implicit' || f.type === 'enchant') promoted.add(i)
                          })
                          setCollapsedVisibleIndices(promoted)
                        }
                      }}
                    />
                  </span>
                )
              })()}
              {/* Crafting Ready chip -- PoE2 white/magic gear only. Base + ilvl + explicit affixes. */}
              {craftingReadyEligible &&
                (() => {
                  const active = isCraftingReadyState(filters, includeImplicits)
                  return (
                    <span
                      className="flex"
                      onContextMenu={(e) => openFilterMenu(e, CRAFTING_READY_CHOICE, showFilterMenu)}
                    >
                      <FilterChip
                        compact
                        label={m.price_check_crafting_ready()}
                        active={active}
                        {...overrideMarker(choiceScope(CRAFTING_READY_CHOICE))}
                        onClick={() => {
                          applyCraftingReady()
                          // Promote implicit/enchant and explicit rows into the visible set so
                          // the affixes we just enabled aren't hidden behind "more filters".
                          if (collapsedVisibleIndices) {
                            const promoted = new Set(collapsedVisibleIndices)
                            filters.forEach((f, i) => {
                              if (
                                f.type === 'explicit' ||
                                (includeImplicits && (f.type === 'implicit' || f.type === 'enchant'))
                              )
                                promoted.add(i)
                            })
                            setCollapsedVisibleIndices(promoted)
                          }
                        }}
                      />
                    </span>
                  )
                })()}
              <BuyoutCurrencyChip
                version={poeVersion}
                value={priceOption}
                defaultValue={defaultPriceOptionRef.current}
                onChange={handlePriceOptionChange}
              />
              <FilterChip
                compact
                label={m.price_check_settings()}
                active={showSettings}
                onClick={() => setShowSettings((v) => !v)}
              />
              {differsFromDefaults && (
                <FilterChip
                  compact
                  label={m.price_check_reset()}
                  solidInactive
                  onClick={resetToDefaults}
                  title={restored ? m.price_check_reset_restored_title() : m.price_check_reset_default_title()}
                />
              )}
            </div>
            <ItemFilterChips
              filters={filters}
              setFilters={setFilters}
              onContextMenu={showFilterMenu}
              menuIndex={typeof rowMenu?.target === 'number' ? rowMenu.target : undefined}
            />
          </div>
        )}

        {/* Stat filters (defence, pseudo, explicit, implicit, crafted) -- hide for bulk items */}
        {!isBulk &&
          (() => {
            const statFilters = filters.map((f, i) => ({ f, i })).filter(({ f }) => !isItemChip(f))

            // When collapsed, show filters that were enabled at time of search (snapshot)
            // Toggling a filter after search doesn't move it -- it stays in place
            const shownStats =
              filtersCollapsed && collapsedVisibleIndices
                ? statFilters.filter(({ i }) => collapsedVisibleIndices.has(i))
                : statFilters
            const visibleStats = showSearchLabels ? groupBySection(shownStats) : shownStats
            const hiddenCount = filtersCollapsed
              ? statFilters.length - visibleStats.length
              : statFilters.filter(({ f }) => !f.enabled).length

            const activeCounts = new Map<StatSection, number>()
            // Sections in the order they appear, then any whose rows are all hidden.
            for (const { f } of visibleStats) activeCounts.set(statSection(f.type), 0)
            for (const { f } of statFilters) {
              const section = statSection(f.type)
              if (f.enabled) activeCounts.set(section, (activeCounts.get(section) ?? 0) + 1)
            }
            const itemCount = filters.filter((f) => isItemChip(f) && isItemChipActive(f)).length
            const categories: DockCategory[] = [
              ...(itemCount > 0 ? [{ key: 'item' as const, count: itemCount }] : []),
              ...[...activeCounts].filter(([, count]) => count > 0).map(([key, count]) => ({ key, count })),
            ]
            const sectionHeading = (section: StatSection, rowIdx: number): JSX.Element => (
              <SectionLabel
                section={section}
                rowIdx={rowIdx}
                count={activeCounts.get(section) ?? 0}
                onClear={() => setFilters((prev) => uncheckSection(prev, section))}
              />
            )
            const firstSection = visibleStats.length > 0 ? statSection(visibleStats[0].f.type) : null
            const marked = new Set<StatSection>()

            return (
              <>
                <CategoryBar
                  categories={categories}
                  heading={showSearchLabels && firstSection ? sectionHeading(firstSection, 0) : undefined}
                />
                {statFilters.length > 0 && (
                  <div className="flex flex-col rounded-none mx-[-14px] p-0 bg-black/20">
                    {/* Visible filters */}
                    {visibleStats.map(({ f, i }, rowIdx) => {
                      const section = statSection(f.type)
                      const startsSection = rowIdx === 0 || section !== statSection(visibleStats[rowIdx - 1].f.type)
                      const startsUnlabeled = !showSearchLabels && !marked.has(section)
                      marked.add(section)
                      return (
                        <Fragment key={i}>
                          {/* The first heading is in the bar above. */}
                          {showSearchLabels && startsSection && rowIdx > 0 && sectionHeading(section, rowIdx)}
                          {startsUnlabeled && <div data-dock={section} />}
                          <StatFilterRow
                            fadeUnchecked={!noFadeUnchecked}
                            f={f}
                            i={i}
                            rowIdx={rowIdx}
                            toggleFilter={toggleFilter}
                            updateFilterMin={updateFilterMin}
                            updateFilterMax={updateFilterMax}
                            itemRarity={item.rarity}
                            onRowContextMenu={showFilterMenu}
                          />
                          {/* This pseudo needs a Weighted Sum search, which the trade API
                        only allows for logged-in users; it was dropped this search. */}
                          {loginRequiredPseudoIds.includes(f.id) && (
                            <div
                              className="px-3 pt-2 pb-2"
                              // Match the StatFilterRow alternating background (same rowIdx)
                              // so the tip reads as part of its pseudo's row, not a gap.
                              style={{ background: zebraRowBg(rowIdx) }}
                            >
                              <DismissibleTip id={`pseudo-login-${f.id}`} dismissible={false}>
                                <span
                                  className="font-bold underline cursor-pointer text-accent"
                                  onClick={() => {
                                    login().then(() => doSearch())
                                  }}
                                >
                                  {m.price_check_login()}
                                </span>{' '}
                                {m.price_check_pseudo_login_suffix()}
                              </DismissibleTip>
                            </div>
                          )}
                          {/* This support searched item-wide instead of on its own skill:
                        the scoped form is a `mercenary` stat group, and anonymous
                        queries only fit one. Shown once, on the first such row. */}
                          {loginRequiredMercenaryIds[0] === f.id && (
                            <div className="px-3 pt-2 pb-2" style={{ background: zebraRowBg(rowIdx) }}>
                              <TradeLoginCard onLogin={loginAndSearch} />
                            </div>
                          )}
                        </Fragment>
                      )
                    })}

                    {/* Footer: collapse toggle on the left, range steps on the right */}
                    <div className="flex items-center gap-2 px-3 min-h-7 empty:hidden">
                      {searched && hiddenCount > 0 && (
                        <button
                          type="button"
                          aria-expanded={!filtersCollapsed}
                          onClick={() => {
                            if (filtersCollapsed) {
                              setFiltersCollapsed(false)
                              setCollapsedVisibleIndices(null)
                            } else {
                              setFiltersCollapsed(true)
                              const visible = new Set(filters.map((f, i) => (f.enabled ? i : -1)).filter((i) => i >= 0))
                              setCollapsedVisibleIndices(visible)
                            }
                          }}
                          className="flex flex-1 items-center gap-[6px] p-0 py-[6px] text-left text-[12px] text-text bg-transparent"
                        >
                          <span aria-hidden="true" className="text-[10px]">
                            {filtersCollapsed ? '▶' : '▲'}
                          </span>
                          <span>
                            {!filtersCollapsed
                              ? m.price_check_hide_unused_filters()
                              : hiddenCount === 1
                                ? m.price_check_more_filters_one({ count: hiddenCount })
                                : m.price_check_more_filters_many({ count: hiddenCount })}
                          </span>
                        </button>
                      )}
                      {showNudger && (
                        <StatRangeButtons
                          filters={filters}
                          setFilters={setFilters}
                          override={choiceScope(EXACT_CHOICE)}
                          onExactContextMenu={(e) => openFilterMenu(e, EXACT_CHOICE, showFilterMenu)}
                        />
                      )}
                    </div>
                  </div>
                )}
              </>
            )
          })()}

        {/* Per-search settings row (Listed / Buyout currency / Trade listings) */}
        {showSettings && !isBulk && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9em,1fr))] gap-[6px]">
            <SearchSettingDropdown value={listedTime} options={getListedTimeOptions()} onChange={setListedTime} />
            <SearchSettingDropdown
              value={priceOption}
              options={getPriceOptions(poeVersion)}
              onChange={handlePriceOptionChange}
            />
            <SearchSettingDropdown value={statusOption} options={getStatusOptions()} onChange={setStatusOption} />
          </div>
        )}

        {/* Search buttons. With the dashboard up this whole row is gone: there is
            nothing to search from here, and "Open in Trade" moves down next to
            the listings it belongs with. An empty row would still count as a
            flex child of the parent's gap-[10px] stack and leave dead space. */}
        {!showExchangePanel && (
          <div
            data-dock-search
            className={`flex flex-wrap gap-[6px] ${
              isBulk
                ? ''
                : 'price-pinned sticky top-[calc(var(--dock-bar,0px)-1px)] z-20 mx-[-14px] px-[14px] -my-[6px] py-[6px] data-[stuck]:bg-bg-solid'
            }`}
          >
            <button
              onClick={() => {
                cancelHoverSearch()
                void (isBulk ? doBulkSearch() : doSearch())
              }}
              onMouseEnter={(e) => {
                cancelHoverSearch()
                // Entering comes before the move that caused it, so the same spot means no move.
                if (pointerMoved(e)) startHoverSearch()
                else scrolledUnder.current = true
              }}
              onMouseMove={(e) => {
                if (!scrolledUnder.current || !pointerMoved(e)) return
                scrolledUnder.current = false
                startHoverSearch()
              }}
              onMouseLeave={cancelHoverSearch}
              disabled={searchLocked}
              className="flex-1 px-4 py-2 text-xs font-semibold border-none rounded"
              style={{
                background: searchCalls ? 'var(--accent)' : 'rgba(255,255,255,0.1)',
                color: searchCalls ? 'var(--bg-solid)' : searchLocked ? 'var(--text-dim)' : 'var(--text)',
                cursor: searchLocked ? 'default' : 'pointer',
              }}
            >
              {searching ? (
                m.price_check_searching()
              ) : timedOut && penaltyUntil != null ? (
                <TimeoutSearchLabel until={penaltyUntil} />
              ) : searchDirty ? (
                m.price_check_search_changes()
              ) : searched ? (
                m.price_check_search_again()
              ) : (
                m.price_check_search_trade()
              )}
            </button>
            {searched && !searching && queryId !== null && (
              <button
                onClick={() => {
                  const searchedWith = searchedWithRef.current
                  if (isBulk !== true && searchedWith?.queryId === queryId) {
                    // For the extension, if one is linked. The search opens either way.
                    try {
                      window.api.tradeLinkHandoff?.(
                        buildHandoff(
                          poeVersion,
                          queryId,
                          { name: searchedWith.name, baseType: item.baseType, rarity: item.rarity },
                          searchedWith.filters,
                          searchedWith.sentIndexes,
                        ),
                      )
                    } catch {}
                  }
                  window.api.openExternal(
                    isBulk === true ? tradeUrls.webExchange(league, queryId) : tradeUrls.webSearch(league, queryId),
                  )
                }}
                className="px-3 py-2 text-[11px] font-semibold bg-white/[0.08] text-text border-none rounded cursor-pointer whitespace-nowrap"
              >
                {m.price_check_open_in_trade()}
              </button>
            )}
          </div>
        )}

        {tracker && (
          <PriceTrackerPanel
            key={`${item.name}|${item.baseType}`}
            details={tracker}
            onOpenNinja={tracker.ninjaUrl ? () => window.api.openExternal(tracker.ninjaUrl!) : onOpenNinja}
          />
        )}

        {showExchangePanel ? (
          <ExchangePanel
            key={item.baseType}
            details={exchange!}
            vendor={features.bulkExchangeBanner === 'ange' ? 'Ange' : 'Faustus'}
            poeVersion={poeVersion}
            stackSize={item.stackSize}
            onOpenNinja={onOpenNinja}
          />
        ) : features.bulkExchangeBanner === 'ange' ? (
          <AngeBanner item={item} priceInfo={priceInfo} chaosPerDivine={chaosPerDivine} divineGraph={divineGraph} />
        ) : (
          <FaustusBanner item={item} priceInfo={priceInfo} chaosPerDivine={chaosPerDivine} divineGraph={divineGraph} />
        )}

        {/* Trade-API penalty wins over the raw error text: same information,
         *  but with Greg's face on it and a real countdown the user can plan
         *  around. The raw error still shows for non-rate-limit failures. */}
        {penaltyUntil != null ? (
          <TradeTimeoutBanner
            key={penaltyUntil}
            until={penaltyUntil}
            showLogin={auth?.loggedIn === false}
            // A logged-in session has its own limits, so let it try right away. Closing the
            // login window without logging in leaves the countdown running.
            onLogin={async () => {
              await login()
              if ((await window.api.poeCheckAuth()).loggedIn) setPenaltyUntil(null)
            }}
          />
        ) : (
          error && (
            <div role="alert" className="text-[13px] text-danger px-1 break-words">
              {error === TRADE_TOO_COMPLEX_ERROR ? <TradeLoginCard onLogin={loginAndSearch} /> : error}
            </div>
          )
        )}

        {/* Searching placeholder rows so the results area isn't empty while the trade
            API is in flight (can take several seconds under rate limit). */}
        {searching && listings.length === 0 && <ListingRowsSkeleton />}

        {/* Bulk Exchange Results. With the dashboard up these are opt-in: the
            search only runs on the first expand. If the expand search failed
            (rate limit is the common case), no listings ever appear and the
            button stays hidden -- re-show it as a retry affordance so the user
            isn't stuck re-checking the item to try again. */}
        {(() => {
          if (!isBulk || !showExchangePanel) return null
          const showToggle = !listingsOpen || (error != null && bulkListings.length === 0)
          // "Open in Trade" lives here rather than in the top button row: with the
          // dashboard up it is only meaningful once listings are open, so it
          // belongs in the same slot the expand button occupied.
          const showOpenInTrade = listingsOpen && searched && !searching && queryId !== null
          if (!showToggle && !showOpenInTrade) return null
          return (
            <div className="flex gap-[6px] items-center">
              {showToggle && (
                <button
                  onClick={() => {
                    if (!listingsOpen) setListingsOpen(true)
                    void doBulkSearch()
                  }}
                  className="px-3 py-[6px] text-[11px] text-text-dim bg-white/[0.04] border-none rounded cursor-pointer whitespace-nowrap"
                >
                  {listingsOpen ? (
                    <>&#8635; {m.price_check_retry_trade_listings()}</>
                  ) : (
                    <>&#9660; {m.price_check_trade_listings()}</>
                  )}
                </button>
              )}
              {showOpenInTrade && (
                <button
                  onClick={() => window.api.openExternal(tradeUrls.webExchange(league, queryId))}
                  className="px-3 py-[6px] text-[11px] font-semibold bg-white/[0.08] text-text border-none rounded cursor-pointer whitespace-nowrap"
                >
                  {m.price_check_open_in_trade()}
                </button>
              )}
            </div>
          )
        })()}

        {isBulk && searched && !searching && bulkListings.length > 0 && (
          <BulkListings bulkListings={bulkListings} total={total} ownAccount={ownAccount} />
        )}

        {isBulk && searched && !searching && bulkListings.length === 0 && !error && (
          <div role="status" className="text-[13px] text-text text-center p-2">
            {m.price_check_no_sellers()}
          </div>
        )}

        {/* Regular Trade Results */}
        {!isBulk && searched && listings.length > 0 && (
          <TradeListings
            inline
            stale={searchDirty}
            loading={searching}
            listings={listings}
            modSearch={modSearch}
            hideBondedMods={hideBondedMods}
            modHighlight={modHighlight}
            total={total}
            itemClass={item.itemClass}
            itemName={item.name}
            itemRarity={item.rarity}
            expandedListing={expandedListing}
            setExpandedListing={setExpandedListing}
            priceChipMinWidth={priceChipMinWidth}
            loggedIn={loggedIn}
            ownAccount={ownAccount}
            actionStatus={actionStatus}
            setActionStatus={setActionStatus}
            queryId={queryId}
            league={league}
            onLoadMore={remainingIds.length > 0 ? loadMore : undefined}
            loadingMore={loadingMore}
            resultsView={resultsView}
            chaosRates={
              poeVersion === 2 ? { exaltedPerDivine: chaosPerDivine, chaosPerDivine: poe2ChaosPerDivine } : undefined
            }
          />
        )}

        {!isBulk && searched && !searching && listings.length === 0 && !error && (
          <NoListings
            statCount={searchedWithRef.current?.filters.filter((f) => f.enabled && !isItemChip(f)).length ?? 0}
            canLoosen={(percent) => loosen(percent).some((f, i) => f !== filters[i])}
            onLoosen={(percent) => {
              const loosened = loosen(percent)
              setFilters(loosened)
              void doSearch(undefined, { filters: loosened })
            }}
            widen={widenSellers}
            disabled={timedOut}
          />
        )}
      </div>
      {searched && !searching && <RateLimitBar rateLimitTiers={rateLimitTiers} />}
      {rowMenu &&
        (() => {
          const items = menuEntries(rowMenu.target)
          if (items.length === 0) return null
          // The panel wrapper always carries a CSS transform, which would hijack
          // position:fixed - portal to body escapes it (same reason as HoverTooltip).
          return createPortal(
            <ContextMenu
              positioning="fixed"
              x={rowMenu.x}
              y={rowMenu.y}
              scale={rowMenu.scale}
              items={items}
              onClose={() => setRowMenu(null)}
            />,
            document.body,
          )
        })()}
    </div>
  )
}
