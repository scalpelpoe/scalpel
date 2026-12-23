/**
 * App lifecycle hooks and live services.
 *
 * Live services require network, native access, and window handles, so they
 * start after app.whenReady(). This module wires run-time background tasks:
 * game-focus handlers, price refreshers, the updater, online filter sync, and
 * dev-tool setup. It also registers the quit-sequence hooks.
 */

import { type BrowserWindow, powerMonitor } from 'electron'
import type Store from 'electron-store'
import type { AppSettings } from '@shared/types'
import { refreshPrices, invalidatePriceCache } from '../trade/prices'
import { onRateLimitUpdate } from '../trade/trade'
import { startOnlineSync } from '../online-sync'
import { initUpdater } from '../update/updater'
import { getOverlayWindow, showOverlay, setGameFocusHandlers } from '../overlay'
import { getAppWindow } from '../app-window'
import { resumeHotkeysForFocusReturn, suspendHotkeysForFocusAway } from '../hotkeys'
import { hideAllOnPoeBlur, restoreAllOnPoeFocus, isAnyScalpelWindowFocused } from '../windowing'
import { refreshManifest } from '../manifest'
import { getProfileBackedSetting } from '../profiles/profile-settings'
import { startTradeLink } from '../handlers/trade-link'
import { showLiveNotifyCards } from '../live-notify'

export interface LiveServicesDeps {
  store: Store<AppSettings>
  installDir: string
}

export function startLiveServices(deps: LiveServicesDeps): void {
  const { store } = deps

  // The overlay that opens takes the focus from the game, and the game takes
  // it straight back: the window manager hands a newly mapped window the focus
  // and the game claims it again a moment later. The tracker sees that as a
  // blur followed by a focus, and hiding on the blur would close the overlay
  // that had just opened - the menu would only appear on the second press.
  //
  // So the hide waits for the focus to settle: if the game comes back,
  // nothing happened and the overlays stay. A real focus loss (alt-tab)
  // never comes back, so it still hides - just a beat later.
  const BLUR_SETTLE_MS = 150
  let pendingHide: ReturnType<typeof setTimeout> | null = null

  setGameFocusHandlers(
    () => {
      if (pendingHide) {
        clearTimeout(pendingHide)
        pendingHide = null
      }
      resumeHotkeysForFocusReturn()
      restoreAllOnPoeFocus()
      showLiveNotifyCards()
    },
    () => {
      if (isAnyScalpelWindowFocused()) return
      if (pendingHide) clearTimeout(pendingHide)
      pendingHide = setTimeout(() => {
        pendingHide = null
        suspendHotkeysForFocusAway()
        hideAllOnPoeBlur()
      }, BLUR_SETTLE_MS)
    },
  )

  // Boot disarmed until PoE actually gains focus. Uses the idempotent focus
  // gate (not the recorder refcount) so it pairs with resumeHotkeysForFocusReturn.
  suspendHotkeysForFocusAway()

  refreshManifest().catch(() => {})

  refreshPrices(getProfileBackedSetting(store, 'league'))
  setInterval(() => refreshPrices(getProfileBackedSetting(store, 'league')), 10 * 60 * 1000)

  powerMonitor.on('resume', () => {
    invalidatePriceCache()
    refreshPrices(getProfileBackedSetting(store, 'league'))
  })

  const overlayWin = getOverlayWindow()
  if (overlayWin)
    initUpdater([getOverlayWindow, getAppWindow], deps.installDir, store.get('updateChannel'), () => showOverlay())

  if (process.env.NODE_ENV === 'development') {
    const ow = getOverlayWindow()
    ow?.webContents.openDevTools({ mode: 'detach' })
    ow?.webContents.on('context-menu', (_e, params) => {
      ow.webContents.inspectElement(params.x, params.y)
    })
  }

  const filterDir = getProfileBackedSetting(store, 'filterDir') as string
  startOnlineSync(filterDir, () => {
    const wins: BrowserWindow[] = []
    const ow = getOverlayWindow()
    const aw = getAppWindow()
    if (ow) wins.push(ow)
    if (aw) wins.push(aw)
    return wins
  })

  // Here, not in the handler: second instances register handlers too but never get this far.
  startTradeLink(store)

  // Broadcast rate limit state to overlay
  onRateLimitUpdate((state) => {
    getOverlayWindow()?.webContents.send('rate-limit', state)
  })
}

// App lifecycle hooks (window-all-closed, etc.) remain in index.ts as they are
// simple one-liners that serve as documentation of runtime intent.
