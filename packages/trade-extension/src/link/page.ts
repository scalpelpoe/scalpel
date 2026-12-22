/// <reference types="chrome" />
import { type Handoff, parseHandoff } from '@shared/trade-link/protocol'
import { parseTradeLocation } from '../site/location'
import type { PagePort } from './client'
import type { PageLiveMessage } from './live'

// Runs on every trade page, with or without Scalpel: keep it tiny. The link itself lives in the background.

export const LINK_PORT_NAME = 'scalpel-link'

/** Page -> background, over the port. */
export interface WakeMessage {
  type: 'wake'
  url: string
  /** The address the page loaded at, in case the site rewrote it since. */
  firstUrl: string
  /** The page already had a card. Kept here, as a new port forgets it (back/forward cache, a new worker). */
  served: boolean
}

/** The search at this address, or null when it names none. */
export function searchAt(url: string): { game: Handoff['game']; slug: string } | null {
  const loc = parseTradeLocation(url)
  return loc?.slug ? { game: loc.game, slug: loc.slug } : null
}

/** The search a page shows. The site may rewrite the address, so the URL it first loaded at stands in. */
export function searchOf(page: Pick<WakeMessage, 'url' | 'firstUrl'>): { game: Handoff['game']; slug: string } | null {
  return searchAt(page.url) ?? searchAt(page.firstUrl)
}

function navigationUrl(win: Window): string | null {
  try {
    return win.performance.getEntriesByType('navigation')[0]?.name || null
  } catch {
    return null
  }
}

export function toPagePort(port: chrome.runtime.Port): PagePort {
  return {
    postMessage: (m) => port.postMessage(m),
    onMessage: (cb) => port.onMessage.addListener((m: unknown) => cb(m)),
    onDisconnect: (cb) =>
      port.onDisconnect.addListener(() => {
        // Background side: Chrome logs an error unless this is read. It is set when a page goes into the
        // back/forward cache.
        void chrome.runtime?.lastError
        cb()
      }),
    disconnect: () => port.disconnect(),
  }
}

/**
 * Under /trade or /trade2: the pages that link to Scalpel. pathofexile2.com runs the content script everywhere,
 * and only the page knows its route: Chrome reports a port's URL as the one the page first loaded at.
 */
export function isTradePath(url: string): boolean {
  try {
    return /^\/trade2?(\/|$)/.test(new URL(url).pathname)
  } catch {
    return false
  }
}

/**
 * Tells the background a trade page is here, and nudges it whenever the user comes back to the page.
 * The browser cuts the port when the background goes idle, so those moments also open a new one.
 * The background answers with the price check Scalpel sent for this page's search, if there is one.
 */
export function startPageLink(deps: {
  win: Window
  connect(): PagePort
  getUrl(): string
  /** The card to show, or null to take it down. */
  onHandoff(h: Handoff | null): void
}): {
  routeChanged(): void
  /** Passes new live results on. Opens a port when there is none: a live tab may never get focus again. */
  sendLive(m: PageLiveMessage): void
  stop(): void
} {
  const { win } = deps
  const firstUrl = navigationUrl(win) ?? deps.getUrl()
  let port: PagePort | null = null
  /** The handoff on show: the page keeps one card at most. */
  let card: Handoff | null = null
  /** Had a card, even one since dismissed: a later handoff for the same search goes to a newer tab. */
  let served = false
  let stopped = false

  const here = () => searchOf({ url: deps.getUrl(), firstUrl })
  const isHere = (h: Handoff) => {
    const s = here()
    return s !== null && s.game === h.game && s.slug === h.slug
  }
  /** The card's search is gone: another slug, or none after the page moved off its first address ("Clear"). */
  const leftSearch = (h: Handoff) => {
    const url = deps.getUrl()
    const s = searchAt(url)
    return s ? s.game !== h.game || s.slug !== h.slug : url !== firstUrl
  }
  const show = (h: Handoff | null) => {
    card = h
    if (h) served = true
    deps.onHandoff(h)
  }
  const receive = (m: unknown) => {
    if (typeof m !== 'object' || m === null || (m as { type?: unknown }).type !== 'handoff') return
    const h = parseHandoff((m as { handoff?: unknown }).handoff)
    // The page may have moved on since the background last heard from it.
    if (h && isHere(h)) show(h)
  }

  /** False when there is no working port. */
  const send = (m: WakeMessage | PageLiveMessage): boolean => {
    if (!port) return false
    try {
      port.postMessage(m)
      return true
    } catch {
      port = null
      return false
    }
  }
  const post = () => send({ type: 'wake', url: deps.getUrl(), firstUrl, served })
  const wake = () => {
    if (!port) {
      try {
        const opened = deps.connect()
        opened.onDisconnect(() => {
          if (port === opened) port = null
        })
        opened.onMessage((m) => {
          if (port === opened) receive(m)
        })
        port = opened
      } catch {
        // "Extension context invalidated": the extension was updated, and this script can't reach the new one.
        stop()
        return
      }
    }
    post()
  }
  // Chrome cuts the port of a page going into the back/forward cache without telling the page, and posts on it
  // go nowhere. So forget it here, and the restore's pageshow opens a new one.
  const onHide = () => {
    port = null
  }
  const onVisibility = () => {
    if (win.document.visibilityState === 'visible') wake()
  }
  const stop = () => {
    stopped = true
    // Closing it tells the background this page is gone.
    try {
      port?.disconnect()
    } catch {}
    port = null
    if (card) show(null)
    win.removeEventListener('focus', wake)
    win.removeEventListener('pageshow', wake)
    win.removeEventListener('pagehide', onHide)
    win.document.removeEventListener('visibilitychange', onVisibility)
  }

  win.addEventListener('focus', wake)
  win.addEventListener('pageshow', wake)
  win.addEventListener('pagehide', onHide)
  win.document.addEventListener('visibilitychange', onVisibility)
  wake()

  return {
    routeChanged() {
      post()
      // The card belongs to one search: it goes when the page shows another.
      if (card && leftSearch(card)) show(null)
    },
    sendLive(m) {
      if (stopped || send(m)) return
      wake()
      send(m)
    },
    stop,
  }
}
