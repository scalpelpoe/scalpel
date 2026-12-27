import { TRADE_ORIGINS } from '../config'
import { LINK_PORT_NAME } from '../link/page'
import { type ExecuteScript, injectSidebar, isLoadSidebar } from '../sidebar/loader'
import type { Game } from '../site/location'
import { loadSelectorsShared, type SelectorDeps } from '../site/selectors'
import { isGetSelectors } from '../site/selectors-client'
import { isRebuildQuery } from '../site/rebuild-client'
import { isSearchIcons } from '../site/search-icons-client'
import { getRates, type PriceDeps } from './prices'
import { queryFromTitle } from './rebuild-query'
import { resolveSearchIcons, type SearchIconDeps } from './search-icons'
import { getTierData, isTierContextRequest, resolveTierContext, type TierDeps } from './tiers'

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
  prices: PriceDeps
  selectors: SelectorDeps
  icons: SearchIconDeps
  /** True when Scalpel is connected, or could be just now. */
  checkLink(): Promise<boolean>
  /** True when Scalpel is connected. Never tries to connect. */
  isLinked(): Promise<boolean>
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
 * the page-work messages (inject the sidebar, resolve tier context) additionally only from a
 * trade-site frame. The link status is for the popup, which may also start a connection, and for trade
 * pages, which only hear how it is. Anything else gets no answer. Returns true when it will answer asynchronously.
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
    if (isGetSelectors(message)) {
      // One fetch and one cache for every tab (the content scripts validate the reply again).
      void loadSelectorsShared(deps.selectors).then(sendResponse, () => sendResponse(null))
      return true
    }
    if (isSearchIcons(message)) {
      void resolveSearchIcons(message.searches, deps.icons).then(sendResponse, () => sendResponse(null))
      return true
    }
    if (isRebuildQuery(message)) {
      sendResponse(queryFromTitle(message.game, message.title))
      return true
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
