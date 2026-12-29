import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { LiveCardEvent, LiveHitsState } from '@shared/contracts/trade-link'
import { getTradeUrls } from '@shared/endpoints'
import { linkGame, parseHandoff } from '@shared/trade-link/protocol'
import type { AppSettings } from '@shared/types'
import { app, ipcMain, shell } from 'electron'
import type Store from 'electron-store'
import { getAppWindow } from '../app-window'
import { getPoeVersion } from '../game-state'
import { getOverlayWindow, isGameActive } from '../overlay'
import { emitAppEvent } from '../plugins/app-events'
import { askAboutFirefox } from '../trade-link/ask-firefox'
import { allowForeground } from '../trade-link/foreground'
import { createLiveHits } from '../trade-link/live-hits'
import { createOriginGate, type OriginGate } from '../trade-link/origin-gate'
import { createLinkServer } from '../trade-link/server'
import { createTradeLinkService, type TradeLinkService } from '../trade-link/service'
import { hasTradeLogin, setOnTradeLoginChange } from '../trade/trade'
import { createLiveHitAction } from './live-hit-action'
import { checkLoginOnce } from './trade'

const CH = IPC_CHANNELS.TRADE_LINK
const LIVE = IPC_CHANNELS.LIVE_HITS

let service: TradeLinkService | null = null
let gate: OriginGate | null = null
/** Set by startTradeLink. Until then the settings toggle does nothing. */
let started = false

/** Where the live notification window gets its cards and the hits' state. */
export interface LiveCardsSink {
  /** Results may come soon: load the window now, so the first card doesn't have to wait for it. */
  prepare(): void
  cards(e: LiveCardEvent): void
  state(s: LiveHitsState): void
}
let liveCardsSink: LiveCardsSink | null = null

export function setLiveCardsSink(sink: LiveCardsSink | null): void {
  liveCardsSink = sink
}

/** The overlay view and the settings panel render in different windows. */
function sendToWindows(channel: string, ...args: unknown[]): void {
  for (const win of [getAppWindow(), getOverlayWindow()]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

export function registerTradeLinkHandlers(store: Store<AppSettings>): void {
  // On unless it is false, like the link itself.
  const notifyOn = (): boolean => store.get('liveNotifyEnabled') !== false
  const live = createLiveHits({
    gameActive: isGameActive,
    currentGame: () => linkGame(getPoeVersion()),
    loggedIn: hasTradeLogin,
    onState: (s) => {
      sendToWindows(LIVE.STATE_EVENT, s)
      liveCardsSink?.state(s)
    },
    onCards: (e) => liveCardsSink?.cards(e),
  })
  const originGate = createOriginGate({
    allowed: () => originList(store.get('tradeLinkFirefoxOrigins')),
    remember: (origin) => {
      const next = [...originList(store.get('tradeLinkFirefoxOrigins')), origin]
      store.set('tradeLinkFirefoxOrigins', next)
      // The settings tab lists them, and it may be open.
      sendToWindows('setting-updated', 'tradeLinkFirefoxOrigins', next)
    },
    ask: askAboutFirefox,
  })
  gate = originGate
  const svc = createTradeLinkService({
    createServer: (handlers) =>
      createLinkServer({ appVersion: app.getVersion(), allowOrigin: originGate.check, ...handlers }),
    onOff: () => live.clear(),
    openExternal: (url) => shell.openExternal(url),
    allowForeground,
    onLinked: () => {
      if (notifyOn()) liveCardsSink?.prepare()
    },
    onLive: (b) => {
      if (!notifyOn()) return
      // After a fresh start nothing may have checked the login yet, and the hit's button depends on it.
      if (!live.add(b)) return
      checkLoginOnce()
      emitAppEvent({ type: 'live-search-hit' })
    },
  })
  service = svc
  setOnTradeLoginChange(() => live.refreshLogin())
  // From the renderer, so it is parsed like anything off the link. A search for the other game goes nowhere.
  ipcMain.on(CH.HANDOFF, (_event, raw: unknown) => {
    const h = parseHandoff(raw)
    if (h && h.game === linkGame(getPoeVersion())) svc.handoff(h)
  })

  const act = createLiveHitAction(live.get)
  ipcMain.handle(LIVE.GET_STATE, () => live.state())
  ipcMain.handle(LIVE.ACT, (_event, key: unknown) => act(key))
  // The renderer only names a hit: the URL is built here, for the hit's own game.
  ipcMain.handle(LIVE.OPEN, (_event, key: unknown) => {
    const hit = typeof key === 'string' ? live.get(key) : undefined
    if (!hit?.league) return false
    return svc.openSearch(getTradeUrls(hit.game === 'poe2' ? 2 : 1).webSearch(hit.league, hit.slug))
  })
  ipcMain.on(LIVE.MARK_SEEN, () => live.markSeen())
}

/** Called from startLiveServices: second instances and E2E runs never get there, so they never listen. */
export function startTradeLink(store: Store<AppSettings>): void {
  started = true
  setTradeLinkEnabled(store.get('tradeLinkEnabled'))
}

/** Takes the setting's raw value: on unless it is false, so a settings file from before the toggle counts as on. */
export function setTradeLinkEnabled(value: unknown): void {
  if (!started) return
  // Off and on again is how the user takes back a Deny.
  if (value === false) gate?.reset()
  void service?.setEnabled(value !== false)
}

/** The setting comes from a file the user can edit. */
const originList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((o) => typeof o === 'string') : [])

/** Cuts off the Firefox installs the user just removed. They aren't asked about again until the link restarts. */
export function syncFirefoxOrigins(before: unknown, after: unknown): void {
  const kept = originList(after)
  for (const origin of originList(before)) {
    if (kept.includes(origin)) continue
    gate?.deny(origin)
    service?.disconnect(origin)
  }
}

export function stopTradeLink(): Promise<void> {
  return service?.stop() ?? Promise.resolve()
}
