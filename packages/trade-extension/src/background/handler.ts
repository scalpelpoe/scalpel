import { listingCopyText } from '@shared/listing-copy-text'
import { TRADE_ORIGINS } from '../config'
import { LINK_PORT_NAME } from '../link/page'
import { type HistoryReply, isHistoryChange } from '../history/types'
import { isDropFinds, isLiveFound, isShowFind } from '../live-finds/types'
import { type Fixes, type ItemModsReply, resolveItemMods } from '../mod-pools/resolve'
import type { ModPools } from '../mod-pools/types'
import { resolveAffixes } from '../mod-tiers/affixes'
import { resolveStatTiers, type StatTiersReply } from '../mod-tiers/resolve'
import { resolveSearchedTiers } from '../mod-tiers/searched'
import type { ModTiers } from '../mod-tiers/types'
import { resolveUniqueRolls, type UniqueRollsReply } from '../unique-rolls/resolve'
import type { UniqueRolls } from '../unique-rolls/types'
import { type ExecuteScript, injectSidebar, isLoadSidebar } from '../sidebar/loader'
import type { Game } from '../site/location'
import { loadSelectorsShared, type SelectorDeps } from '../site/selectors'
import { isGetSelectors } from '../site/selectors-client'
import { isRebuildQuery } from '../site/rebuild-client'
import { isSearchIcons } from '../site/search-icons-client'
import { type Corrections, isLearnRequest } from './corrections'
import type { HistoryLog } from './history-log'
import type { LiveFinds } from './live-finds'
import { isItemModsRequest } from './mod-pools'
import { isAffixesRequest, isSearchedTiersRequest, isStatTiersRequest } from './mod-tiers'
import { getRates, type PriceDeps } from './prices'
import { queryFromTitle } from './rebuild-query'
import type { RemoteJson } from './remote-json'
import { resolveSearchIcons, type SearchIconDeps } from './search-icons'
import { getTierData, isTierContextRequest, resolveTierContext, type TierDeps } from './tiers'
import { isUniqueRollsRequest } from './unique-rolls'

interface GetRatesMessage {
  type: 'getRates'
  game: Game
  league: string
}

const isGetRates = (m: unknown): m is GetRatesMessage => {
  if (typeof m !== 'object' || m === null) return false
  const r = m as Record<string, unknown>
  return r.type === 'getRates' && (r.game === 'poe1' || r.game === 'poe2') && typeof r.league === 'string'
}

/** Trade page -> background: "what does the game copy for this item?" Here because it needs the big list of bases. */
export interface CopyTextRequest {
  type: 'copyText'
  item: object
}

const isCopyText = (m: unknown): m is CopyTextRequest => {
  if (typeof m !== 'object' || m === null) return false
  const r = m as Record<string, unknown>
  return r.type === 'copyText' && typeof r.item === 'object' && r.item !== null
}

/** Popup or trade page -> background: "is Scalpel there?" */
const isLinkStatus = (m: unknown): boolean =>
  typeof m === 'object' && m !== null && (m as { type?: unknown }).type === 'linkStatus'

/** The parts of `chrome.runtime.MessageSender` the checks read. */
export interface SenderLike {
  id?: string
  url?: string
  tab?: { id?: number }
  frameId?: number
}

export interface HandlerDeps {
  /** `chrome.runtime.id`: only our own contexts may talk to the background. */
  runtimeId: string
  /** `chrome.runtime.getURL('')`: where our own pages live. */
  extensionUrl: string
  scripting: ExecuteScript
  tiers: TierDeps
  modPools: RemoteJson<ModPools>
  modTiers: RemoteJson<ModTiers>
  uniqueRolls: RemoteJson<UniqueRolls>
  corrections: Corrections
  prices: PriceDeps
  selectors: SelectorDeps
  icons: SearchIconDeps
  history: HistoryLog
  liveFinds: LiveFinds
  /** True when Scalpel is connected, or could be just now. */
  checkLink(): Promise<boolean>
  /** True when Scalpel is connected. Never tries to connect. */
  isLinked(): Promise<boolean>
}

/** Reading the storage takes a few milliseconds. When it hangs, the filter must not. */
const FIXES_TIMEOUT_MS = 2000

/** The filter works without its corrections, only less exactly. */
function readFixes(corrections: Corrections, game: Game): Promise<Fixes> {
  const none = new Promise<Fixes>((resolve) => setTimeout(() => resolve({}), FIXES_TIMEOUT_MS))
  return Promise.race([corrections.get(game).catch(() => ({})), none])
}

/** True when the sender is a frame on one of the trade sites (by its own URL, not the tab's). */
export function fromTradePage(sender: SenderLike): boolean {
  if (typeof sender.url !== 'string') return false
  try {
    return TRADE_ORIGINS.includes(new URL(sender.url).origin)
  } catch {
    return false
  }
}

/**
 * True for the link port of our own content script on a trade-site page. Origin only: Chrome reports the URL the page
 * first loaded at, so a page that routed from the home page to /trade still says "/". The page checks its own route.
 */
export function isLinkPort(port: { name: string; sender?: SenderLike }, runtimeId: string): boolean {
  return port.name === LINK_PORT_NAME && port.sender?.id === runtimeId && fromTradePage(port.sender)
}

/** Hands a link port over, or closes one it refuses, so the page's onDisconnect clears it and it stops posting. */
export function acceptLinkPort<P extends { name: string; sender?: SenderLike; disconnect(): void }>(
  port: P,
  runtimeId: string,
  add: (port: P) => void,
): void {
  if (port.name !== LINK_PORT_NAME) return
  if (isLinkPort(port, runtimeId)) add(port)
  else port.disconnect()
}

/**
 * The background's `runtime.onMessage` listener. Every message must come from this extension;
 * the page-work messages (inject the sidebar, resolve tier context, an item's mods, a stat's tiers, the tiers of a search, its prefixes and suffixes or a unique's rolls, learn from listings, an item's copy text, change the history)
 * additionally only from a trade-site frame, and so do those about the live finds, which get no answer. The link status is for the popup, which may also start a connection,
 * and for trade pages, which only hear how it is. Anything else gets no answer. Returns true when it will answer
 * asynchronously.
 */
export function createMessageHandler(deps: HandlerDeps) {
  return (message: unknown, sender: SenderLike, sendResponse: (r: unknown) => void): boolean => {
    if (sender.id !== deps.runtimeId) return false
    if (isLoadSidebar(message)) {
      if (!fromTradePage(sender)) return false
      void injectSidebar(deps.scripting, sender).then(sendResponse)
      return true
    }
    if (isTierContextRequest(message)) {
      if (!fromTradePage(sender)) return false
      void getTierData(message.game, deps.tiers).then(
        (data) => {
          try {
            sendResponse(data ? resolveTierContext(data, message) : null)
          } catch {
            sendResponse(null)
          }
        },
        () => sendResponse(null),
      )
      return true
    }
    if (isItemModsRequest(message)) {
      if (!fromTradePage(sender)) return false
      const unavailable: ItemModsReply = { status: 'unavailable' }
      void Promise.all([deps.modPools.get(message.game), readFixes(deps.corrections, message.game)])
        .then(([pools, fixes]) => (pools ? resolveItemMods(pools, message.item, fixes) : unavailable))
        // A file that passes the shape check can still be broken inside.
        .catch(() => unavailable)
        .then(sendResponse)
      return true
    }
    if (isStatTiersRequest(message)) {
      if (!fromTradePage(sender)) return false
      const unavailable: StatTiersReply = { status: 'unavailable' }
      void deps.modTiers
        .get(message.game)
        .then((tiers) => (tiers ? resolveStatTiers(tiers, message.statId, message.item) : unavailable))
        // A file that passes the shape check can still be broken inside.
        .catch(() => unavailable)
        .then(sendResponse)
      return true
    }
    if (isAffixesRequest(message)) {
      if (!fromTradePage(sender)) return false
      void deps.modTiers
        .get(message.game)
        .then((tiers) => (tiers ? resolveAffixes(tiers, message.item) : null))
        // A file that passes the shape check can still be broken inside.
        .catch(() => null)
        .then(sendResponse)
      return true
    }
    if (isSearchedTiersRequest(message)) {
      if (!fromTradePage(sender)) return false
      void deps.modTiers
        .get(message.game)
        .then((tiers) => (tiers ? resolveSearchedTiers(tiers, message.stats, message.bases) : null))
        // A file that passes the shape check can still be broken inside.
        .catch(() => null)
        .then(sendResponse)
      return true
    }
    if (isUniqueRollsRequest(message)) {
      if (!fromTradePage(sender)) return false
      const unavailable: UniqueRollsReply = { status: 'unavailable' }
      void deps.uniqueRolls
        .get(message.game)
        .then((rolls) => (rolls ? resolveUniqueRolls(rolls, message.name) : unavailable))
        // A file that passes the shape check can still be broken inside.
        .catch(() => unavailable)
        .then(sendResponse)
      return true
    }
    if (isLearnRequest(message)) {
      if (!fromTradePage(sender)) return false
      void deps.corrections.learn(message).then(sendResponse, () => sendResponse(null))
      return true
    }
    if (isGetSelectors(message)) {
      // One fetch and one cache for every tab (the content scripts validate the reply again).
      void loadSelectorsShared(deps.selectors).then(sendResponse, () => sendResponse(null))
      return true
    }
    if (isSearchIcons(message)) {
      void resolveSearchIcons(message.searches, deps.icons).then(sendResponse, () => sendResponse(null))
      return true
    }
    if (isCopyText(message)) {
      if (!fromTradePage(sender)) return false
      sendResponse(listingCopyText(message.item) ?? null)
      return true
    }
    if (isRebuildQuery(message)) {
      sendResponse(queryFromTitle(message.game, message.title))
      return true
    }
    if (isHistoryChange(message)) {
      if (!fromTradePage(sender)) return false
      void deps.history
        .apply(message)
        .then(
          () => null,
          (e: unknown) => (e instanceof Error ? e.message : String(e)),
        )
        .then((error) => sendResponse({ error } satisfies HistoryReply))
      return true
    }
    if (isLiveFound(message)) {
      const tabId = sender.tab?.id
      if (fromTradePage(sender) && tabId !== undefined) void deps.liveFinds.add(message, tabId)
      return false
    }
    if (isDropFinds(message)) {
      if (fromTradePage(sender)) void deps.liveFinds.drop(message.id)
      return false
    }
    if (isShowFind(message)) {
      if (fromTradePage(sender)) void deps.liveFinds.show(message.id)
      return false
    }
    if (isLinkStatus(message)) {
      const popup = sender.url?.startsWith(deps.extensionUrl)
      if (!popup && !fromTradePage(sender)) return false
      void (popup ? deps.checkLink() : deps.isLinked()).then(sendResponse, () => sendResponse(false))
      return true
    }
    if (isGetRates(message)) {
      void getRates(message.game, message.league, deps.prices).then(sendResponse, () => sendResponse(null))
      return true
    }
    return false
  }
}
