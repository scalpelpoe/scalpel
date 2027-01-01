import { desktop } from './desktop'
import { toGameCursor } from './screen-capture/cursor'
import { platform } from '@scalpel/platform'
import type Store from 'electron-store'
import { isTownOrHideout } from '@shared/is-town-or-hideout'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { AppSettings, ItemView, OverlayData, PoeItem, PriceHover } from '@shared/types'
import { maxStackOf } from './filter/max-stack'
import { listStackLooks } from './filter/stack-tiers'
import { buildTierGroup } from './filter/tier-group'
import { getCurrentZone } from './client-log'
import { snapshotClipboard } from './clipboard-preserve'
import { emitAppEvent } from './plugins/app-events'
import { getProfileBackedSetting } from './profiles/profile-settings'
import {
  findMatchingBlocks,
  findQualityBreakpoints,
  findStackSizeBreakpoints,
  findStrandBreakpoints,
} from './filter/matcher'
import { getCurrentFilter } from './filter-state'
import { getPoeVersion } from './game-state'
import { sendCtrlCToPoE } from './hotkeys'
import { focusGameWindow, getOverlayWindow, showOverlay } from './overlay'
import { advancedCopyTracker } from './trade/advanced-copy'
import { parseItemText } from './trade/clipboard'
import { defensesFromPoeItem, itemInfoFromPoeItem } from './trade/item-info'
import { buildUnidCandidates, lookupItemPrice, lookupPrice, lookupPriceForItem, refreshPrices } from './trade/prices'
import { ensureStatsLoaded, matchItemMods } from './trade/trade'
import { applyTimelessSearch } from './trade/stat-matcher/producers/timeless'
import { beginSession, decisionsForSession } from './learning'

// ---- Shared evaluation helper ----------------------------------------------

// Snapshot before clipboard polling or focus restoration can move the pointer.
// Compositors without a reliable pointer should still be able to price check.
function readHover(): PriceHover | undefined {
  try {
    const bounds = desktop.getGameBounds()
    const cursor = desktop.getCursorScreenPoint()
    if (!bounds || !cursor) return
    const point = toGameCursor(cursor, bounds, bounds)
    const { width, height } = bounds
    if (point && point.x < width && point.y < height) return { ...point, width, height }
  } catch {
    return
  }
}

function sendSide(hover?: PriceHover): void {
  const side = openSide === 'both' ? (hover && hover.x < hover.width / 2 ? 'left' : 'right') : openSide
  getOverlayWindow()?.webContents.send('cursor-side', side)
}

let openSide: AppSettings['openSide'] = 'both'

export function setOpenSide(side: AppSettings['openSide']): void {
  openSide = side
}

let lastEvaluatedItem: PoeItem | null = null
let storeRef: Store<AppSettings> | null = null

/** Lets the IPC layer pass the Store handle into this module so the
 *  override helper can read the `useCurrentZoneAreaLevel` flag without
 *  importing the store directly. Called once at boot. */
export function setEvaluationStore(s: Store<AppSettings>): void {
  storeRef = s
}

export function applyZoneAreaLevel(item: PoeItem): PoeItem {
  if (!storeRef?.get('useCurrentZoneAreaLevel')) return item
  const zone = getCurrentZone()
  if (!zone) return item
  if (isTownOrHideout(zone.areaCode, getPoeVersion())) return item
  return { ...item, areaLevel: zone.areaLevel }
}

/** Re-run evaluation on the most recently displayed item. Called when the
 *  user toggles the zone-level override so the panel updates without a
 *  fresh hotkey press. No-op when no item has been evaluated yet. */
export function reEvaluateLastItem(): void {
  if (lastEvaluatedItem) evaluateAndSend(lastEvaluatedItem)
}

/** Forget the last displayed item so a subsequent reEvaluateLastItem() is a
 *  no-op. A relaunch-based game switch dropped this naturally (fresh process);
 *  the experimental in-process switch must clear it explicitly, otherwise the
 *  filter reload that fires on profile activation would re-evaluate the previous
 *  game's item and pop the (closed) overlay back open on the new game. */
export function clearLastEvaluatedItem(): void {
  lastEvaluatedItem = null
}

/** Evaluate `item` and send it to the overlay. `view` is the tab the user asked for
 *  and travels with the item, so a request can't outlive the press that made it.
 *  Leave it out for a refresh (an edit, a filter reload): the panel updates in place,
 *  and a closed one stays closed. */
export function evaluateAndSend(item: PoeItem, view?: ItemView): void {
  lastEvaluatedItem = item
  const effective = applyZoneAreaLevel(item)
  const currentFilter = getCurrentFilter()
  if (!currentFilter) return
  const matches = findMatchingBlocks(currentFilter, effective)
  const isStackable =
    effective.stackSize > 0 && currentFilter.blocks.some((b) => b.conditions.some((c) => c.type === 'StackSize'))
  const stackBreakpoints = isStackable ? findStackSizeBreakpoints(currentFilter, effective) : undefined
  if (stackBreakpoints) {
    for (const bp of stackBreakpoints) {
      if (bp.activeMatch) {
        bp.tierGroup = buildTierGroup(currentFilter, bp.activeMatch, effective)
      }
    }
  }
  // Strand breakpoints (computed first so quality can check if strands are shown)
  const hasStrandConditions = currentFilter.blocks.some((b) => b.conditions.some((c) => c.type === 'MemoryStrands'))
  const strandBreakpoints =
    hasStrandConditions && effective.memoryStrands != null ? findStrandBreakpoints(currentFilter, effective) : undefined
  const effectiveStrandBps = strandBreakpoints && strandBreakpoints.length > 1 ? strandBreakpoints : undefined
  if (effectiveStrandBps) {
    for (const bp of effectiveStrandBps) {
      if (bp.activeMatch) {
        bp.tierGroup = buildTierGroup(currentFilter, bp.activeMatch, effective)
      }
    }
  }

  // Quality breakpoints - skip if strand breakpoints are already shown
  const hasQualityConditions = currentFilter.blocks.some((b) => b.conditions.some((c) => c.type === 'Quality'))
  const qualityBreakpoints =
    hasQualityConditions && !effectiveStrandBps ? findQualityBreakpoints(currentFilter, effective) : undefined
  const effectiveQualityBps = qualityBreakpoints && qualityBreakpoints.length > 1 ? qualityBreakpoints : undefined
  if (effectiveQualityBps) {
    for (const bp of effectiveQualityBps) {
      if (bp.activeMatch) {
        bp.tierGroup = buildTierGroup(currentFilter, bp.activeMatch, effective)
      }
    }
  }
  const activeMatch = matches.find((m) => m.isFirstMatch)
  const tierGroup = activeMatch ? buildTierGroup(currentFilter, activeMatch, effective) : undefined
  const stackMax = getPoeVersion() === 2 ? maxStackOf(effective) : undefined
  const canAddStacks = getPoeVersion() === 2 && effective.itemClass === 'Stackable Currency' && stackMax !== 1
  const stackLooks = canAddStacks ? listStackLooks(currentFilter).map(({ tier, block }) => ({ tier, block })) : []
  const priceInfo = lookupPriceForItem(effective)
  const divinePrice = lookupPrice('Divine Orb', 'Divine Orb')
  const payload: OverlayData = {
    item,
    matches,
    stackBreakpoints,
    qualityBreakpoints: effectiveQualityBps,
    strandBreakpoints: effectiveStrandBps,
    ...(stackLooks.length > 0 && { stackLooks, stackMax }),
    tierGroup,
    priceInfo,
    chaosPerDivine: divinePrice?.chaosValue,
    divineGraph: divinePrice?.graph,
  }
  getOverlayWindow()?.webContents.send('overlay-data', payload, view)
}

// ---- Preload price check ---------------------------------------------------

export async function preloadPriceCheck(item: PoeItem, store: Store<AppSettings>, hover?: PriceHover): Promise<void> {
  const league = getProfileBackedSetting(store, 'league')
  await refreshPrices(league)
  const priceInfo = lookupItemPrice(item)

  // For unidentified uniques, find all possible uniques for this base type
  const unidCandidates = item.rarity === 'Unique' && !item.identified ? buildUnidCandidates(item.baseType) : []

  await ensureStatsLoaded()
  const matched = matchItemMods(
    item.explicits,
    item.implicits,
    defensesFromPoeItem(item),
    itemInfoFromPoeItem(item),
    item.advancedMods,
    store.get('priceCheckDefaultPercent') ?? 90,
  )
  const statFilters = applyTimelessSearch(matched, store.get('tradeTimelessSearch') ?? 'seed')

  const sessionId = beginSession(item)
  const learnedDecisions = decisionsForSession(statFilters, item)

  const divinePrice = lookupPrice('Divine Orb', 'Divine Orb')
  const chaosPerDivine = divinePrice?.chaosValue ?? 0
  // PoE2's chaosValue counts exalted orbs, so its actual chaos rate comes off Chaos Orb.
  const chaosOrbInDivine = getPoeVersion() === 2 ? lookupPrice('Chaos Orb', 'Chaos Orb')?.divineValue : undefined
  getOverlayWindow()?.webContents.send(IPC_CHANNELS.OVERLAY.PRICE_CHECK_EVENT, {
    hover,
    item,
    priceInfo,
    statFilters,
    league,
    chaosPerDivine,
    poe2ChaosPerDivine: chaosOrbInDivine ? 1 / chaosOrbInDivine : undefined,
    divineGraph: divinePrice?.graph,
    sessionId,
    learnedDecisions,
    unidCandidates: unidCandidates.length > 0 ? unidCandidates : undefined,
  })
}

// ---- Hotkey handlers -------------------------------------------------------

let hotkeyProcessing = false
let consecutiveClipboardFailures = 0

/** Poll the clipboard for a parseable item, giving PoE `tries` x 50ms to land it. */
async function pollClipboardForItem(tries: number): Promise<PoeItem | null> {
  for (let i = 0; i < tries; i++) {
    const item = parseItemText(platform().clipboard.readText())
    if (item) return item
    await new Promise((r) => setTimeout(r, 50))
  }
  return null
}

/**
 * Capture an item from PoE's clipboard. Sends Ctrl+C, polls for content,
 * falls back to windowed mode if needed. Returns the parsed item or null.
 *
 * The user's prior clipboard contents are stashed on entry and restored on exit
 * so price-checking an item doesn't stomp whatever they had copied. Explicit
 * "Copy to clipboard" actions (trade whispers, regex copy buttons) bypass this.
 *
 * On a failed capture, shows the main overlay unless `opts.showOverlay` is
 * explicitly false - the `elevation-hint` and `no-item-in-clipboard` IPC
 * messages still fire regardless, so the renderer's state is correct the next
 * time the overlay opens.
 */
async function captureItemFromClipboard(
  isElevated: () => boolean,
  opts?: { showOverlay?: boolean; dispatch?: boolean },
): Promise<PoeItem | null> {
  const showOverlayFlag = opts?.showOverlay ?? true
  const restoreClip = snapshotClipboard()

  let item: PoeItem | null = null
  // Focusing the game and injecting keys are both native calls that can throw.
  // The clipboard is borrowed (and cleared) by then, so hand it back on the way
  // out no matter how we leave - a leaked borrow holds the user's content
  // hostage and blocks any overlapping flow's restore too (#562).
  try {
    // Hotkeys are also valid while a gameplay overlay owns focus. Hand input
    // back to PoE before copying so that path is as immediate as game focus.
    if (!platform().windowTracker.targetHasFocus) focusGameWindow()
    const withAlt = advancedCopyTracker.needsAlt()
    platform().clipboard.clear()
    await sendCtrlCToPoE({ withAlt })

    item = await pollClipboardForItem(3)

    // Fallback for windowed mode
    if (!item) {
      platform().clipboard.clear()
      focusGameWindow()
      await new Promise((r) => setTimeout(r, 50))
      await sendCtrlCToPoE({ withAlt })
      item = await pollClipboardForItem(10)
    }

    // A modded item that came back without advanced-mod headers means this client
    // still wants Alt held to emit the advanced description. Confirm with a second
    // copy before latching -- see advanced-copy.ts. Costs nothing once both games
    // honour a plain Ctrl+C (#560), since the probe never fires.
    if (item && advancedCopyTracker.shouldProbe(item)) {
      platform().clipboard.clear()
      await sendCtrlCToPoE({ withAlt: true })
      item = advancedCopyTracker.recordProbe(await pollClipboardForItem(3)) ?? item
    }
  } finally {
    restoreClip()
  }

  if (!item) {
    consecutiveClipboardFailures++
    if (consecutiveClipboardFailures >= 3 && !isElevated()) {
      getOverlayWindow()?.webContents.send('elevation-hint')
    }
    getOverlayWindow()?.webContents.send('no-item-in-clipboard')
    // Not for the wiki and stream hotkeys, or a plugin's private read.
    if (opts?.dispatch !== false) emitAppEvent({ type: 'no-item-found' })
    if (showOverlayFlag) showOverlay()
    return null
  }

  consecutiveClipboardFailures = 0
  return item
}

/**
 * Core copy-and-evaluate flow shared by the main hotkey and the plugin IPC handler.
 * Captures an item from the clipboard and dispatches it to the filter/price-check
 * pipeline, returning the parsed item (or null when nothing recognisable is on the
 * clipboard). Shows the main overlay unless `opts.showOverlay` is explicitly false -
 * a plugin with its own overlay passes that to avoid Scalpel's overlay popping open
 * on top of it. The suppression also covers a failed clipboard capture (no filter
 * loaded, nothing recognisable on the clipboard), not just the success path.
 * Callers that want a specific overlay view should send the appropriate IPC message
 * before or after calling this.
 *
 * `opts.dispatch` defaults to true. When explicitly false, this is a private read:
 * the item is captured and returned to the caller alone. `evaluateAndSend` (which
 * pushes `overlay-data` and moves the main overlay to `opts.view`, 'item' by default) and
 * `preloadPriceCheck` (which warms the price-check pipeline) are both skipped, and
 * since nothing is evaluated against a filter, the no-filter early return does not
 * apply either - no filter needs to be loaded, and `no-filter-loaded` is not sent.
 */
export async function runMainHotkeyFlow(
  store: Store<AppSettings>,
  isElevated: () => boolean,
  opts?: { showOverlay?: boolean; dispatch?: boolean; view?: ItemView },
): Promise<PoeItem | null> {
  const showOverlayFlag = opts?.showOverlay ?? true
  const dispatchFlag = opts?.dispatch ?? true

  if (dispatchFlag) {
    const currentFilter = getCurrentFilter()
    if (!currentFilter) {
      getOverlayWindow()?.webContents.send('no-filter-loaded')
      if (showOverlayFlag) showOverlay()
      return null
    }
  }

  const hover = showOverlayFlag && dispatchFlag ? readHover() : undefined
  const item = await captureItemFromClipboard(isElevated, { showOverlay: showOverlayFlag, dispatch: dispatchFlag })
  if (!item) return null

  if (dispatchFlag) {
    if (showOverlayFlag) sendSide(hover)
    // Without the overlay there is no view to pick: it must not appear on its own.
    evaluateAndSend(item, showOverlayFlag ? (opts?.view ?? 'item') : undefined)
    preloadPriceCheck(item, store, hover)
  }
  if (showOverlayFlag) showOverlay()
  return item
}

export function createHotkeyHandler(
  store: Store<AppSettings>,
  isElevated: () => boolean,
): (view?: ItemView) => Promise<void> {
  return async function onHotkeyFired(view = 'item'): Promise<void> {
    if (hotkeyProcessing) return
    hotkeyProcessing = true

    try {
      await runMainHotkeyFlow(store, isElevated, { view })
    } catch (err) {
      console.error('[hotkey] Error during hotkey processing:', err)
    } finally {
      hotkeyProcessing = false
    }
  }
}

/** Switch the overlay into price-check view and populate it with `item`. Shared by the
 *  clipboard hotkey path and UI-triggered lookups (e.g. clicking a sister overlay row). */
export async function runPriceCheck(item: PoeItem, store: Store<AppSettings>, hover?: PriceHover): Promise<void> {
  getOverlayWindow()?.webContents.send(IPC_CHANNELS.OVERLAY.PRICE_CHECK_OPEN_EVENT)
  await preloadPriceCheck(item, store, hover)
  showOverlay()
  // No view: the event above already switched, and the user may have moved on since.
  if (getCurrentFilter()) evaluateAndSend(item)
}

export function createPriceCheckHandler(store: Store<AppSettings>, isElevated: () => boolean): () => Promise<void> {
  return async function onPriceCheckFired(): Promise<void> {
    if (hotkeyProcessing) return
    hotkeyProcessing = true

    try {
      const hover = readHover()

      const item = await captureItemFromClipboard(isElevated)
      if (!item) return

      sendSide(hover)
      await runPriceCheck(item, store, hover)
    } catch (err) {
      console.error('[hotkey] Error during price check processing:', err)
    } finally {
      hotkeyProcessing = false
    }
  }
}
