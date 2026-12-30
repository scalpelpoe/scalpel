import { desktop } from './desktop'
import { join } from 'node:path'
import { BrowserWindow, ipcMain, screen, webContents } from 'electron'
import { startClientLogWatcher } from './client-log'
import { guardNativeListener, recordMainBreadcrumb, registerDiagnosticProvider } from './diagnostics'
import { setGameAttached } from './game-presence'
import { getPoeVersion, setPoeVersion } from './game-state'
import { createOverlayCloseWatch, type OverlayCloseStage } from './overlay-close-watch'
import { onOverlayFailure } from './windowing/overlay-failure'
import { loadTierData, refreshTierData } from './tier-data'
import { loadPremiumMods, refreshPremiumMods } from './premium-mods'
import { loadEndgameFilterSupport, refreshEndgameFilterSupport } from './trade/endgame-filter-support'
import {
  closeAllOverlaysOnPoeExit,
  hideOverlaysOnGameClick,
  isAnyScalpelBrowserWindowFocused,
  isAnyScalpelWindowFocused,
  isInsideAnySecondaryOverlay,
} from './windowing'
import { getWhiteboardOverlay } from './whiteboard'
import { POE_SIDEBAR_RATIO } from '@shared/poe-geometry'
import { GAME_TITLES } from '@shared/contracts/game-variant'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import { platform } from '@scalpel/platform'
import {
  IDLE_OVERLAY_VIEWPORT,
  type OverlayViewport,
  nextOverlayViewport,
  parseOverlayViewport,
} from './overlay-viewport'

const { cursor, input, traits, windowTracker } = platform()

let overlayWindow: BrowserWindow | null = null
let unmapMainOverlay: (() => void) | null = null
/** Sub-rectangle of the game the overlay window covers, in DIP relative to the
 *  game's top-left. Null off the Hyprland path, where the native X11 tracker
 *  owns the window geometry and always matches the game. */
let overlayViewport: OverlayViewport | null = null
let overlayVisible = false
let rendererFailed = false
let mouseOverPanel = false
let closeOnClickOutside = false
let interactiveLocked = false
let lastShowTime = 0
let lastAttachAt = 0
let lastDetachAt = 0
let lastMoveResizeAt = 0
let lastOverlayError: string | null = null
let onGameFocus: (() => void) | null = null
let onGameBlur: (() => void) | null = null
let overlayAttachedVersion: 1 | 2 = 1
let retargeting = false
let retargetWatchdog: ReturnType<typeof setTimeout> | null = null
// Grace period for a retarget's detach+attach cycle to land. If the target game
// isn't running the attach never fires, so we clear `retargeting` after this so
// a later real PoE-quit detach still runs its cleanup. Generous enough to cover
// a slow native re-attach; a late attach past it is harmless (it re-infers the
// same version retargetForGame already set).
const RETARGET_WATCHDOG_MS = 2000
let multiTitleMode = false

let overlayVisibilityListener: ((visible: boolean) => void) | null = null

const closeWatch = createOverlayCloseWatch((line) => recordMainBreadcrumb(line))
ipcMain.on(IPC_CHANNELS.OVERLAY.OVERLAY_HIDE_PROGRESS, (_event, stage: OverlayCloseStage) => closeWatch.report(stage))

/** Notified with the current `overlayVisible` state on every showOverlay/hideOverlay
 *  call, so other modules (hotkeys.ts's Escape globalShortcut sync) can react without
 *  polling. Single slot - only one consumer today (hotkeys.ts). */
export function setOverlayVisibilityListener(cb: ((visible: boolean) => void) | null): void {
  overlayVisibilityListener = cb
}

export function setCloseOnClickOutside(enabled: boolean): void {
  closeOnClickOutside = enabled
}

// Panel bounds in physical screen coordinates (for input hook mouse hit testing).
// Updated by the renderer reporting its actual CSS bounding rects, which we convert
// to physical pixels. Keyed by sender webContents ID so multiple windows (main overlay,
// whiteboard toolbar, etc.) can each report their own rects without overwriting each other.
interface PhysRect {
  left: number
  top: number
  right: number
  bottom: number
}

interface PanelEntry {
  win: BrowserWindow
  rects: PhysRect[]
}
const panelRectsBySender = new Map<number, PanelEntry>()

function flatPanelRects(): PhysRect[] {
  const out: PhysRect[] = []
  for (const [id, entry] of panelRectsBySender) {
    // A crashed secondary renderer can't send clear-panel-rect on unmount.
    if (entry.win.isDestroyed()) panelRectsBySender.delete(id)
    else out.push(...entry.rects)
  }
  return out
}

/** Return the window that owns the topmost rect containing (x, y), or null. */
function windowAtPoint(x: number, y: number): BrowserWindow | null {
  for (const entry of panelRectsBySender.values()) {
    // A hidden window keeps its last reported rects until its renderer clears
    // them, and must not be made interactive on the strength of stale geometry.
    if (entry.win.isDestroyed() || !entry.win.isVisible()) continue
    if (traits.compositorFocus && entry.win === overlayWindow && !overlayVisible) continue
    for (const r of entry.rects) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return entry.win
      }
    }
  }
  return null
}

/** Native wheel events arrive even while the game still owns keyboard focus. */
export function isOverOverlayPanel(x: number, y: number): boolean {
  return overlayVisible && !!overlayWindow && windowAtPoint(x, y) === overlayWindow
}

function getScaleFactor(): number {
  if (traits.dipCoordinates) return 1
  // Use the display the game is actually on, not the primary display.
  // Multi-monitor setups with different DPIs need the correct scale factor.
  const tb = windowTracker.targetBounds
  if (tb?.width) {
    if (traits.compositorFocus) {
      const dip = desktop.getGameBounds()
      if (dip?.width) return tb.width / dip.width
    }
    return screen.getDisplayNearestPoint({ x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 }).scaleFactor
  }
  return screen.getPrimaryDisplay().scaleFactor
}

ipcMain.on('report-panel-rect', (event, payload: unknown) => {
  // Accept either a single rect (legacy) or an array of rects (main + sister etc.).
  const rects = Array.isArray(payload)
    ? (payload as Array<{ left: number; top: number; width: number; height: number }>)
    : [payload as { left: number; top: number; width: number; height: number }]
  const tb = windowTracker.targetBounds
  if (!tb?.width) return
  const sf = getScaleFactor()
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return
  // Client coordinates are window-relative. Only the main overlay is shrunk to
  // a sub-rectangle of the game; secondary windows still start at its origin.
  const origin = win === overlayWindow && overlayViewport ? overlayViewport : { x: 0, y: 0 }
  const phys = rects
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({
      left: tb.x + (origin.x + r.left) * sf,
      top: tb.y + (origin.y + r.top) * sf,
      right: tb.x + (origin.x + r.left + r.width) * sf,
      bottom: tb.y + (origin.y + r.top + r.height) * sf,
    }))
  panelRectsBySender.set(event.sender.id, { win, rects: phys })
  if (phys.length === 0 && currentInteractiveWindow === win) setInteractiveWindow(null)
})

/** The renderer measures where the panel, sisters and portalled menus actually
 *  landed; it is the only side that can size the window to them. Reports arrive
 *  every 100 ms, so nextOverlayViewport absorbs the ones not worth acting on. */
ipcMain.on('report-overlay-viewport', (event, payload: unknown) => {
  if (!traits.compositorFocus) return
  if (!overlayWindow || overlayWindow.isDestroyed() || event.sender !== overlayWindow.webContents) return
  // A null payload is the renderer saying it draws nothing right now.
  const requested = parseOverlayViewport(payload) ?? IDLE_OVERLAY_VIEWPORT
  const next = nextOverlayViewport(overlayViewport, requested)
  if (next === overlayViewport) return
  const from = overlayViewport
  overlayViewport = next
  recordMainBreadcrumb(
    `overlay viewport ${from ? `${from.width}x${from.height}+${from.x}+${from.y}` : 'game'} -> ` +
      `${next.width}x${next.height}+${next.x}+${next.y}`,
  )
  // Tell the renderer where its window now sits before the compositor moves it,
  // so the frame it paints next is already drawn at the new offset.
  sendGameBoundsFromTarget()
  windowTracker.refreshOverlayGeometry?.()
})

ipcMain.on('clear-panel-rect', (event) => {
  const entry = panelRectsBySender.get(event.sender.id)
  panelRectsBySender.delete(event.sender.id)
  // Restore click-through on the window we just dropped rects for, in case
  // it was the currently-interactive one (cursor sat over its toolbar at
  // unmount time).
  if (entry && !entry.win.isDestroyed()) {
    try {
      entry.win.setIgnoreMouseEvents(!(traits.compositorFocus && overlayVisible && entry.win === overlayWindow))
    } catch {}
  }
  if (currentInteractiveWindow === entry?.win) currentInteractiveWindow = null
})

// Allow renderer to pull initial state on mount (attach events may fire before renderer loads)
ipcMain.handle('get-overlay-state', (event) => {
  // The React root has mounted and is installing its event handlers again.
  if (event.sender === overlayWindow?.webContents) rendererFailed = false
  const tb = windowTracker.targetBounds
  const sf = getScaleFactor()
  return {
    poeVersion: getPoeVersion(),
    gameBounds: tb?.width
      ? {
          gameWidth: Math.round(tb.width / sf),
          gameHeight: Math.round(tb.height / sf),
          sidebarWidth: Math.round((tb.height / sf) * POE_SIDEBAR_RATIO),
          // Where this window starts inside the game, so the renderer can undo
          // the offset and keep laying out in game coordinates.
          ...overlayOrigin(),
        }
      : null,
  }
})

// Lock interactive mode while native select dropdowns are open
ipcMain.on('lock-interactive', () => {
  interactiveLocked = true
  setInteractive(true)
  windowTracker.activateOverlay()
})
ipcMain.on('unlock-interactive', () => {
  interactiveLocked = false
  if (traits.compositorFocus && overlayVisible) return
  // Re-evaluate based on current mouse position
  if (!mouseOverPanel) setInteractive(false)
})

function isInsidePanel(x: number, y: number): boolean {
  for (const r of flatPanelRects()) {
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true
  }
  return false
}

/** Window currently flipped to interactive by the cursor-over-rect handler.
 *  null when the cursor is in click-through territory. */
let currentInteractiveWindow: BrowserWindow | null = null

/** Make `win` interactive (or all windows click-through if `win` is null).
 *  Setting a different window to interactive automatically reverts the prior
 *  one to click-through, so we never end up with two windows competing. */
function setInteractiveWindow(win: BrowserWindow | null): void {
  if (traits.compositorFocus && desktop.hasInteractiveDialog() && win !== overlayWindow) {
    // A pending hover-exit timer or stale annotation region must not steal
    // focus from a newly opened radial menu or whiteboard editor.
    const prev = currentInteractiveWindow
    currentInteractiveWindow = null
    if (prev && !prev.isDestroyed()) prev.setIgnoreMouseEvents(true)
    return
  }
  if (traits.compositorFocus && overlayVisible && win !== overlayWindow) return
  if (!windowTracker.inputAllowed()) return
  if (currentInteractiveWindow === win) return
  // Revert prior window to click-through.
  const prev = currentInteractiveWindow
  if (!win && prev && traits.compositorFocus) windowTracker.focusTarget()
  if (prev && !prev.isDestroyed()) {
    try {
      prev.setIgnoreMouseEvents(true)
    } catch {}
  }
  currentInteractiveWindow = win
  if (win && !win.isDestroyed()) {
    try {
      win.setIgnoreMouseEvents(false)
    } catch {}
    // X11: toggling the input shape (setIgnoreMouseEvents) is enough on Windows,
    // but an unfocused always-on-top overlay on X11 still won't receive pointer
    // button events -- it has to take native input focus. electron-overlay-window
    // exposes activateOverlay() for exactly this (it runs the native lib.activateOverlay()
    // on Linux). Only the attached main overlay can be activated this way, so secondary
    // windows (whiteboard, cheat sheets) fall outside this path. See issue #30.
    if (traits.compositorFocus && win !== overlayWindow) {
      desktop.focusOverlay(win)
    } else if (process.platform === 'linux' && win === overlayWindow) {
      try {
        windowTracker.activateOverlay()
      } catch {}
    }
  } else if (process.platform === 'linux' && !traits.compositorFocus && prev === overlayWindow) {
    // Cursor left the main overlay: hand native input focus back to PoE so the
    // game keeps receiving input (mirrors the focusTarget() handoff hideOverlay uses).
    try {
      windowTracker.focusTarget()
    } catch {}
  }
}

/** Compatibility shim used by the lock-interactive IPC and other paths that
 *  only care about the main overlay window. */
function setInteractive(interactive: boolean, releaseFocus = true): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  try {
    overlayWindow.setIgnoreMouseEvents(!interactive)
  } catch {
    // Window may be in a transitional state
  }
  if (interactive) {
    currentInteractiveWindow = overlayWindow
    return
  }
  if (currentInteractiveWindow !== overlayWindow) return
  currentInteractiveWindow = null
  // Same handoff back to PoE as the cursor leaving the panel in setInteractiveWindow,
  // unless another application has taken focus from the overlay since.
  if (
    !releaseFocus ||
    process.platform !== 'linux' ||
    traits.compositorFocus ||
    (!overlayWindow.isFocused() && !windowTracker.overlayActive())
  )
    return
  try {
    windowTracker.focusTarget()
  } catch {}
}

// Track mouse position via the input hook to toggle click-through
// Debounce exit to prevent flickering at DPI-scaled boundaries
let exitTimer: ReturnType<typeof setTimeout> | null = null
let lastTrackerPointerCheck = 0
let trackerPointerTimer: ReturnType<typeof setTimeout> | null = null
/** The last mouse move was on the main overlay's panel. */
let pointerOnPanel = false

input.on(
  'mousemove',
  guardNativeListener('mousemove', function trackPointer(e) {
    // A dialog owns input until explicitly dismissed. Hit-test updates can lag
    // behind dragging; neither leaving a rect nor stale geometry may release it.
    if (traits.compositorFocus && overlayVisible) return
    if (traits.compositorFocus && desktop.hasInteractiveDialog()) {
      setInteractiveWindow(null)
      return
    }
    // No rects reported yet -- skip hit testing. (Whiteboard registers its own
    // rects independently of the main overlay's `overlayVisible` flag.)
    if (panelRectsBySender.size === 0) return
    let point = e
    if (traits.compositorFocus) {
      // Limit compositor queries for high polling-rate gaming mice.
      const elapsed = Date.now() - lastTrackerPointerCheck
      if (elapsed < 32) {
        // Sample once more after the last motion event, even if the pointer
        // stops immediately upon entering a button or drag grip.
        if (!trackerPointerTimer)
          trackerPointerTimer = setTimeout(() => {
            trackerPointerTimer = null
            trackPointer(e)
          }, 32 - elapsed)
        return
      }
      lastTrackerPointerCheck = Date.now()
      const trackerPoint = cursor.trackerPoint()
      if (!trackerPoint) return
      point = { ...e, ...trackerPoint }
    }
    const winUnder = windowAtPoint(point.x, point.y)
    const onPanel = winUnder !== null && winUnder === overlayWindow
    if (pointerOnPanel && !onPanel && overlayWindow && !overlayWindow.isDestroyed()) {
      // The window turns click-through now, so the page may get no leave event of its own.
      overlayWindow.webContents.send(IPC_CHANNELS.OVERLAY.POINTER_LEFT_EVENT)
    }
    pointerOnPanel = onPanel
    if (winUnder) {
      if (exitTimer) {
        clearTimeout(exitTimer)
        exitTimer = null
      }
      if (currentInteractiveWindow !== winUnder) {
        mouseOverPanel = true
        setInteractiveWindow(winUnder)
      }
    } else if (currentInteractiveWindow && !exitTimer) {
      exitTimer = setTimeout(() => {
        exitTimer = null
        mouseOverPanel = false
        if (!interactiveLocked) setInteractiveWindow(null)
      }, 50)
    }
  }),
)

// Close overlay when clicking outside the panel
// Use mousedown (not click) so the overlay hides immediately on press,
// before PoE grabs focus and causes a flash.
input.on(
  'mousedown',
  guardNativeListener('mousedown-overlay', (e) => {
    if (!overlayVisible && !desktop.hasInteractiveDialog() && windowTracker.inputAllowed()) {
      const point = traits.compositorFocus ? cursor.trackerPoint() : e
      if (point && !windowAtPoint(point.x, point.y) && (windowTracker.targetHasFocus || traits.compositorFocus)) {
        if (hideOverlaysOnGameClick()) {
          setInteractiveWindow(null)
          desktop.focusGame()
        }
      }
    }
    if (!overlayVisible) return
    if (!windowTracker.inputAllowed()) return
    // Only process clicks if the overlay window is actually visible on screen
    if (!overlayWindow || overlayWindow.isDestroyed() || !overlayWindow.isVisible()) return
    // libuiohook's X11 coordinates are relative to the first CRTC, which XWayland
    // can move off the origin when a monitor is re-enabled (#639). Compositor
    // backends hit-test the compositor pointer instead, and leave the panel open
    // when it can't be read rather than trust shifted hook coordinates -- the same
    // fail-closed rule as the game-click check above.
    const point = traits.compositorFocus ? cursor.trackerPoint() : e
    if (!point) return
    if (!isInsidePanel(point.x, point.y)) {
      // A click on any visible Scalpel secondary overlay (cheat sheets etc.) is
      // an interaction with our app, not a "click outside" - don't hide.
      if (isInsideAnySecondaryOverlay(point.x, point.y)) return
      // A native <select> dropdown is open -- its option list lives outside our reported
      // panel rect, so every click on it looks like a click "outside". Bail so we don't
      // disable interactivity (click-through to PoE) or close the overlay.
      if (interactiveLocked) return
      if (traits.compositorFocus) {
        recordMainBreadcrumb(`overlay hidden by click outside panel at ${Math.round(point.x)},${Math.round(point.y)}`)
        hideOverlay()
        return
      }
      // Ensure click-through is enabled so the click reaches the game
      if (mouseOverPanel) {
        mouseOverPanel = false
        // hideOverlay hands focus back to PoE when the click closes the panel
        setInteractive(false, !closeOnClickOutside)
      }
      if (closeOnClickOutside) {
        hideOverlay()
      }
    }
  }),
)

/** The PoE version the overlay's native tracker bound to at createOverlayWindow
 *  time. In single-title (stable) mode electron-overlay-window attaches once per
 *  process, so this is fixed for the process lifetime; switching games must
 *  relaunch to rebind. In multi-title (experimental) mode retargetForGame can
 *  move it in-process. Onboarding reads this to decide whether finishing on the
 *  other game needs a relaunch. */
export function getOverlayAttachedVersion(): 1 | 2 {
  return overlayAttachedVersion
}

export interface CreateOverlayOptions {
  /** When true, attach to both PoE1 and PoE2 titles so the native tracker
   *  can detect either without a relaunch. Requires the overlay fork's
   *  attachByTitles / setTargetTitles API. Only use in experimental mode. */
  multiTitle?: boolean
  /** Called when the native tracker attaches to a different game variant in
   *  multi-title mode. The experimental coordinator wires full context switching
   *  here; stable mode leaves it unset (single-title never changes). */
  onAttachedGameVariant?: (variant: 1 | 2) => void
}

// A broken renderer cannot paint 'overlay-hide'. Bypass the normal hide
// override (which can ignore blur) and forget any hit targets it left behind.
function releaseFailedOverlay(win: BrowserWindow): void {
  if (win !== overlayWindow) return
  const wasVisible = overlayVisible
  rendererFailed = true
  overlayVisible = false
  closeWatch.cancel('renderer failed')
  panelRectsBySender.delete(win.webContents.id)
  setWindowInputFocused(win.webContents.id, false)
  setWindowRecordingHotkey(win.webContents.id, false)
  interactiveLocked = false
  mouseOverPanel = false
  if (exitTimer) clearTimeout(exitTimer)
  exitTimer = null
  try {
    if (wasVisible && win.isFocused()) windowTracker.focusTarget()
  } catch (error) {
    lastOverlayError = String(error)
  }
  setInteractive(false, false)
  unmapMainOverlay?.()
  if (wasVisible) {
    overlayVisibilityListener?.(false)
    // One background recovery per open. A crash on startup or during
    // recovery stays hidden instead of repeatedly reloading.
    win.webContents.reload()
  }
}

export function createOverlayWindow(version: 1 | 2 = 1, options?: CreateOverlayOptions): BrowserWindow {
  setPoeVersion(version)
  overlayAttachedVersion = version
  multiTitleMode = options?.multiTitle === true
  loadTierData(version)
    .then(() => refreshTierData(version))
    .catch(() => {})
  // Re-check for fresher tier data every 6 hours.
  setInterval(() => refreshTierData(version).catch(() => {}), 6 * 60 * 60 * 1000)
  loadPremiumMods()
    .then(() => refreshPremiumMods())
    .catch(() => {})
  setInterval(() => refreshPremiumMods().catch(() => {}), 24 * 60 * 60 * 1000)
  loadEndgameFilterSupport()
    .then(() => refreshEndgameFilterSupport())
    .catch(() => {})
  setInterval(() => refreshEndgameFilterSupport().catch(() => {}), 24 * 60 * 60 * 1000)
  overlayWindow = new BrowserWindow({
    ...windowTracker.overlayWindowOptions(),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
    },
  })
  windowTracker.adoptOverlay(overlayWindow)
  rendererFailed = false
  onOverlayFailure(overlayWindow, releaseFailedOverlay)
  // Seeded before the first map, so the overlay never exists at game size.
  // Off the Hyprland path the native tracker owns geometry -- leave it null.
  overlayViewport = traits.compositorFocus ? IDLE_OVERLAY_VIEWPORT : null

  if (process.env.ELECTRON_RENDERER_URL) {
    overlayWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    overlayWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // Click-through by default
  overlayWindow.setIgnoreMouseEvents(true)

  overlayWindow.on('closed', () => {
    overlayWindow = null
    unmapMainOverlay = null
    // A new window starts from the idle box again; a stale viewport would seed
    // it at the last panel's position on a game that may have changed size.
    overlayViewport = null
  })

  // Prevent Windows show/hide animation by using opacity instead of hide/show.
  // electron-overlay-window calls hide()/showInactive() on focus changes, which
  // triggers the OS zoom animation. We intercept to use opacity instead.
  const origShowInactive = overlayWindow.showInactive.bind(overlayWindow)
  const origHide = overlayWindow.hide.bind(overlayWindow)
  let opacityHidden = false
  unmapMainOverlay = () => {
    origHide()
    opacityHidden = true
  }

  overlayWindow.hide = () => {
    if (!traits.compositorFocus && Date.now() - lastShowTime < 100) return

    // electron-overlay-window's native code calls .hide() on PoE blur. Skip
    // the hide when focus actually moved to another Scalpel window (cheat
    // sheets etc.) - that's an in-app interaction, not "user left the app".
    if (traits.compositorFocus ? windowTracker.inputAllowed() : isAnyScalpelWindowFocused()) return

    // Linux setOpacity is a no-op; unmap so a hidden, click-through overlay
    // cannot remain painted over another application. Windows avoids animation.
    if (process.platform === 'linux' || traits.compositorFocus) {
      origHide()
      closeWatch.cancel('window unmapped')
    } else overlayWindow?.setOpacity(0)
    overlayWindow?.setIgnoreMouseEvents(true)
    currentInteractiveWindow = null
    interactiveLocked = false
    mouseOverPanel = false
    if (exitTimer) clearTimeout(exitTimer)
    exitTimer = null

    opacityHidden = true
    reportOnScreen()
    if (onGameBlur) setImmediate(onGameBlur)
  }

  overlayWindow.showInactive = () => {
    if (rendererFailed) return
    // Only show the overlay if POE actually has focus (alt-tab fix)
    if (
      traits.compositorFocus
        ? !windowTracker.inputAllowed()
        : !windowTracker.targetHasFocus && !windowTracker.overlayActive()
    )
      return

    // Restore opacity before showing so it's visible immediately
    overlayWindow?.setOpacity(1)
    opacityHidden = false

    overlayWindow?.setSkipTaskbar(true)
    origShowInactive()
    reportOnScreen()

    if (onGameFocus) setImmediate(onGameFocus)
  }

  const origIsVisible = overlayWindow.isVisible.bind(overlayWindow)
  overlayWindow.isVisible = () => {
    if (opacityHidden) return false
    return origIsVisible()
  }

  // Attach to the PoE game window - syncs overlay bounds automatically.
  // In multi-title mode (experimental), pass both titles so the native tracker
  // can find either PoE1 or PoE2 without a restart. In single-title mode
  // (stable), attach to the specific game version only.
  windowTracker.attach(
    overlayWindow,
    multiTitleMode ? [GAME_TITLES[1], GAME_TITLES[2]] : [GAME_TITLES[version]],
    // Only the Hyprland backend uses it; others keep the window at game size.
    () => overlayViewport,
  )

  windowTracker.events.on('attach', (ev) => {
    lastAttachAt = Date.now()
    setGameAttached(true)
    try {
      // During a retarget, poeVersion was already set by retargetForGame()
      // so we skip titleIndex inference.
      if (!retargeting) {
        if (multiTitleMode) {
          // Multi-title mode (experimental): use titleIndex to detect which
          // PoE actually has focus (0 = PoE1, 1 = PoE2).
          if (ev.titleIndex === 0 || ev.titleIndex === 1) {
            const detected: 1 | 2 = ev.titleIndex === 0 ? 1 : 2
            if (detected !== getPoeVersion()) {
              options?.onAttachedGameVariant?.(detected)
            }
            overlayAttachedVersion = detected
          }
        }
        // Single-title mode (stable): version was set at createOverlayWindow
        // time and the native tracker is bound to that specific title, so
        // nothing to infer from titleIndex.
      }
      retargeting = false
      if (retargetWatchdog) {
        clearTimeout(retargetWatchdog)
        retargetWatchdog = null
      }
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('poe-version', getPoeVersion())
        startClientLogWatcher(overlayWindow)
      }
      sendGameBounds(ev.width, ev.height)
      // A fresh game window means a new desktopCapturer source id; tell the
      // whiteboard to re-resolve and re-open its live-mirror stream.
      getWhiteboardOverlay()?.send(IPC_CHANNELS.SCREEN.SOURCE_INVALIDATED_EVENT)
      mouseOverPanel = false
      if (overlayVisible && overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.setIgnoreMouseEvents(!traits.compositorFocus)
        if (currentInteractiveWindow === overlayWindow) currentInteractiveWindow = null
        overlayWindow.webContents.send('skip-animation')
      }
    } catch (err) {
      lastOverlayError = String(err)
      console.error('[overlay] Error in attach handler:', err)
    }
  })
  windowTracker.events.on('detach', () => {
    lastDetachAt = Date.now()
    try {
      if (retargeting) {
        // Retarget detach - skip cleanup, keep retargeting flag
        // so the subsequent attach handler also skips version inference.
        return
      }
      // PoE window was destroyed (player quit / crashed). The library
      // already hides the main overlay's BrowserWindow; we still need to
      // clear our renderer-side overlay state and hide every secondary
      // overlay using the same paths the Esc handler uses.
      setGameAttached(false)
      hideOverlay()
      getWhiteboardOverlay()?.send(IPC_CHANNELS.SCREEN.SOURCE_INVALIDATED_EVENT)
      closeAllOverlaysOnPoeExit()
    } catch (err) {
      lastOverlayError = String(err)
      console.error('[overlay] Error in detach handler:', err)
    }
  })
  windowTracker.events.on(
    'focus',
    guardNativeListener('overlay-focus', () => {
      if (!overlayWindow || overlayWindow.isDestroyed()) return

      // Only show the overlay if POE actually has focus (not another window)
      // This prevents the overlay from appearing on top of other windows during rapid alt-tab
      if (!windowTracker.targetHasFocus) return

      // A refocused game may be a NEW window since the whiteboard's live-mirror
      // stream last opened (game restarted while the board sat hidden, so the
      // one-shot 'detach' invalidation never fired against it). Renderer-side
      // no-op when the stream is already healthy, so per-alt-tab cost is one IPC.
      getWhiteboardOverlay()?.send(IPC_CHANNELS.SCREEN.SOURCE_MAYBE_STALE_EVENT)

      const tb = windowTracker.targetBounds
      if (tb?.width) sendGameBounds(tb.width, tb.height)
      if (overlayVisible) {
        // Patched showInactive() fires onGameFocus internally, which resumes
        // hotkeys and restores any hidden secondary overlays.
        overlayWindow.showInactive()
        mouseOverPanel = false
        overlayWindow.setIgnoreMouseEvents(!traits.compositorFocus)
        if (currentInteractiveWindow === overlayWindow) currentInteractiveWindow = null
      } else if (onGameFocus) {
        // Main overlay is closed but PoE just refocused -- still need to resume
        // hotkeys and restore secondary overlays (cheat sheets, etc.) that were
        // hidden when the user clicked away. Without this branch, the path that
        // normally drives onGameFocus (showInactive above) doesn't fire when only
        // a secondary overlay was up, leaving it hidden and hotkeys suspended
        // until the user manually alt-tabs.
        setImmediate(onGameFocus)
      }
    }),
  )
  windowTracker.events.on('moveresize', (ev) => {
    lastMoveResizeAt = Date.now()
    try {
      sendGameBounds(ev.width, ev.height)
    } catch (err) {
      lastOverlayError = String(err)
      console.error('[overlay] Error in moveresize handler:', err)
    }
  })

  return overlayWindow
}

/** Where the overlay window starts inside the game. Left out where the window
 *  always matches the game, so the renderer keeps its normal page layout. */
function overlayOrigin(): { originX?: number; originY?: number } {
  if (!traits.compositorFocus) return {}
  return { originX: overlayViewport?.x ?? 0, originY: overlayViewport?.y ?? 0 }
}

function sendGameBounds(physWidth: number, physHeight: number): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  const sf = getScaleFactor()
  const gameWidth = Math.round(physWidth / sf)
  const gameHeight = Math.round(physHeight / sf)
  const sidebarWidth = Math.round(gameHeight * POE_SIDEBAR_RATIO)
  overlayWindow.webContents.send('game-bounds', {
    gameWidth,
    gameHeight,
    sidebarWidth,
    ...overlayOrigin(),
  })
}

/** Re-send the current game bounds after a viewport change, which moves the
 *  origin without the game itself having moved or resized. */
function sendGameBoundsFromTarget(): void {
  const tb = windowTracker.targetBounds
  if (tb?.width) sendGameBounds(tb.width, tb.height)
}

/** Switch overlay attachment to a different PoE version in-process.
 *  Tells the native tracker to detach from the current game and look
 *  for the new title instead - no app relaunch needed.
 *  Only works in multi-title mode (experimental); no-op otherwise.
 *
 *  setTargetTitles() makes the native tracker emit a detach and then, once it
 *  finds the new title, an attach. The detach handler swallows its cleanup
 *  while `retargeting` is true and the attach handler clears the flag. But if
 *  the target game is not running, the attach never arrives, so we arm a
 *  watchdog to clear `retargeting` regardless - otherwise the flag would stick
 *  true and the next real PoE-quit detach would skip its cleanup. */
export function retargetForGame(target: 1 | 2): void {
  if (!multiTitleMode) return
  // Clear any prior in-flight retarget so a second switch can't compound the
  // flag state if the previous attach never landed.
  if (retargetWatchdog) clearTimeout(retargetWatchdog)
  retargeting = true
  hideOverlay()
  setPoeVersion(target)
  overlayAttachedVersion = target
  windowTracker.setTargetTitles([GAME_TITLES[target]])
  retargetWatchdog = setTimeout(() => {
    retargeting = false
    retargetWatchdog = null
    // The retarget detach skipped its cleanup and no attach arrived: the target game isn't running.
    setGameAttached(false)
  }, RETARGET_WATCHDOG_MS)
}

/** The page can't see an alt-tab: its window only turns transparent, and the open view stays. */
function reportOnScreen(): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  overlayWindow.webContents.send(IPC_CHANNELS.OVERLAY.ON_SCREEN_EVENT, overlayVisible && overlayWindow.isVisible())
}

export function showOverlay(): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  if (rendererFailed) {
    if (!overlayWindow.webContents.isLoadingMainFrame()) overlayWindow.webContents.reload()
    return
  }
  // Mutual exclusion: hide the whiteboard before showing the main overlay -
  // UNLESS it's persisting (passthrough mode), where it stays as a click-
  // through annotation layer behind the eval.
  const wb = getWhiteboardOverlay()
  if (wb && !wb.getPersistOverOthers()) wb.hide()
  overlayVisible = true
  closeWatch.cancel('reopened')
  lastShowTime = Date.now()
  // Cover the game again before the window is mapped and focused. The renderer
  // shrinks it back on its first report, ~100 ms later. Showing and focusing a
  // window the size of the idle box would hand keyboard focus to something the
  // user cannot see, and the game would stop receiving the very keystrokes the
  // price check is about to send it.
  if (traits.compositorFocus && overlayViewport) {
    overlayViewport = null
    recordMainBreadcrumb('overlay viewport reset to game bounds for show')
    windowTracker.refreshOverlayGeometry?.()
  }
  // Call the overridden showInactive() to properly reset opacityHidden and restore visibility.
  // Direct setOpacity(1) alone doesn't reset the closure flag, so the next hide/show cycle
  // from electron-overlay-window can re-zero the opacity.
  try {
    if (traits.compositorFocus) setInteractive(true)
    overlayWindow.showInactive()
  } catch {}
  // If a persisting whiteboard is visible, raise the eval above it so the
  // popup is never buried under the annotations.
  if (wb && wb.getPersistOverOthers() && wb.isVisible()) {
    try {
      overlayWindow.moveTop()
    } catch {}
  }
  try {
    const tb = windowTracker.targetBounds
    if (tb?.width) sendGameBounds(tb.width, tb.height)
    overlayWindow.webContents.send('poe-version', getPoeVersion())
    overlayWindow.webContents.send('overlay-show')
    // showInactive says nothing when it finds the game unfocused.
    reportOnScreen()
  } catch (err) {
    lastOverlayError = String(err)
    console.error('[overlay] Error in showOverlay:', err)
  }
  overlayVisibilityListener?.(true)
  if (traits.compositorFocus) {
    if (exitTimer) clearTimeout(exitTimer)
    exitTimer = null
    setInteractive(true)
    windowTracker.activateOverlay()
  }
}

export function hideOverlay(): void {
  if (!overlayWindow || overlayWindow.isDestroyed() || !overlayVisible) return
  overlayVisible = false
  mouseOverPanel = false
  if (traits.compositorFocus) {
    interactiveLocked = false
    currentInteractiveWindow = null
    if (exitTimer) clearTimeout(exitTimer)
    exitTimer = null
    // Focus before removing the input region: otherwise pointer-follow-focus
    // can activate the game outside our no-warp handoff.
    windowTracker.focusTarget()
    // X11 input-shape click-through is not enough: the compositor can still
    // hit-test the mapped full-screen window on the next physical click.
    unmapMainOverlay?.()
  }
  try {
    overlayWindow.setIgnoreMouseEvents(true)
  } catch {}
  // Tell renderer to hide its content (don't call overlayWindow.hide() -
  // The window tracker manages window visibility and would re-show it, causing flicker)
  overlayWindow.webContents.send('overlay-hide')
  reportOnScreen()
  // Compositor-focus sessions unmapped the window above, so it won't paint again.
  if (!traits.compositorFocus) closeWatch.start()
  if (!traits.compositorFocus) windowTracker.focusTarget()
  overlayVisibilityListener?.(false)
}

/** Send reload command to PoE, then re-apply interactive state so overlay stays usable */
export function reloadFilterInGame(): void {
  import('./hotkeys').then(({ sendReloadFilterToPoE }) => {
    sendReloadFilterToPoE()
      .then(() => {
        if (overlayVisible && overlayWindow && mouseOverPanel) {
          overlayWindow.setIgnoreMouseEvents(false)
        }
      })
      .catch((e) => console.error('[FilterScalpel] reload filter failed:', e))
  })
}

/** Send /itemfilter command to PoE, then re-apply interactive state */
export async function switchFilterInGame(filterName: string, currentFilter?: string): Promise<void> {
  const { sendItemFilterCommand } = await import('./hotkeys')
  await sendItemFilterCommand(filterName, currentFilter)
  if (overlayVisible && overlayWindow) {
    overlayWindow.setIgnoreMouseEvents(false)
    mouseOverPanel = true
  }
}

export function toggleOverlay(): void {
  if (!overlayWindow) return
  if (overlayVisible) {
    hideOverlay()
  } else {
    showOverlay()
  }
}

export function getOverlayWindow(): BrowserWindow | null {
  return overlayWindow
}

/** Make PoE the OS foreground window so SendInput reaches it, not the overlay. */
export function setGameFocusHandlers(onFocus: () => void, onBlur: () => void): void {
  onGameFocus = onFocus
  onGameBlur = onBlur
}

export function focusGameWindow(): void {
  windowTracker.focusTarget()
}

/** The user is in the game: it has the focus, or a window of ours over it does. An open overlay alone says
 *  nothing, because an alt-tab hides it without closing it. */
export function isGameActive(): boolean {
  // Always true on Windows. A compositor knows before the tracker does that the game lost the focus.
  if (!windowTracker.inputAllowed()) return false
  // Electron can miss that the overlay has the focus there, so the compositor's word is enough.
  return windowTracker.targetHasFocus || isAnyScalpelBrowserWindowFocused() || traits.compositorFocus
}

// Tracks which Scalpel windows currently have an editable element
// (input/textarea/contenteditable) focused. Pushed from each renderer on
// focusin/focusout (keyed by sender webContents id) so the hotkey gate can
// avoid firing when the user is typing in any of our surfaces -- main overlay,
// whiteboard text editor, etc. Otherwise single-key hotkeys would be unusable
// in any text field.
const inputFocusedWebContents = new Set<number>()
// WC ids we've already attached a `destroyed` cleanup listener to. Without
// this guard, every focus/blur/focus cycle on the same renderer would attach
// a new `once('destroyed')` listener (since `once` only auto-removes when the
// event actually fires), tripping Node's MaxListenersExceededWarning after
// roughly 11 cycles.
const hookedWcIds = new Set<number>()
/** Renderers with an open hotkey recorder, which reads keys without a text field. */
const recordingWebContents = new Set<number>()

/** The main overlay never gets input focus on wlroots, so the tracker has to know when its page wants keys. */
function syncOverlayKeyboard(): void {
  const id = overlayWindow?.webContents.id
  windowTracker.captureKeyboard(id !== undefined && (inputFocusedWebContents.has(id) || recordingWebContents.has(id)))
}

export function setWindowRecordingHotkey(webContentsId: number, recording: boolean): void {
  if (recording) recordingWebContents.add(webContentsId)
  else recordingWebContents.delete(webContentsId)
  syncOverlayKeyboard()
}

export function setWindowInputFocused(webContentsId: number, focused: boolean): void {
  if (focused) {
    if (!inputFocusedWebContents.has(webContentsId)) {
      inputFocusedWebContents.add(webContentsId)
      // If the renderer dies mid-focus (window force-closed during text edit),
      // its `focusout` never fires - drain the id when the webContents goes
      // away so the Set doesn't accumulate ghost entries.
      if (!hookedWcIds.has(webContentsId)) {
        const wc = webContents.fromId(webContentsId)
        if (wc) {
          hookedWcIds.add(webContentsId)
          wc.once('destroyed', () => {
            inputFocusedWebContents.delete(webContentsId)
            hookedWcIds.delete(webContentsId)
          })
        }
      }
    }
  } else {
    inputFocusedWebContents.delete(webContentsId)
  }
  syncOverlayKeyboard()
}

/** True when a Scalpel window has OS focus AND its renderer has reported an
 *  editable element as the active element. Hotkey handlers use this to swallow
 *  presses that would otherwise stomp the user's typing. */
export function isTypingInOverlay(): boolean {
  const focused = BrowserWindow.getFocusedWindow()
  if (!focused || focused.isDestroyed()) return false
  return inputFocusedWebContents.has(focused.webContents.id)
}

function getOverlayDiagnostics(): Record<string, unknown> {
  const tb = windowTracker.targetBounds
  const sf = ((): number => {
    try {
      if (tb?.width) {
        return screen.getDisplayNearestPoint({ x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 }).scaleFactor
      }
      return screen.getPrimaryDisplay().scaleFactor
    } catch {
      return 1
    }
  })()
  return {
    overlayWindowCreated: overlayWindow !== null,
    overlayVisible,
    targetHasFocus: windowTracker.targetHasFocus,
    targetBounds: tb?.width ? { width: tb.width, height: tb.height } : null,
    targetDisplayScaleFactor: sf,
    attachedPoeVersion: getPoeVersion(),
    lastAttachAt: lastAttachAt || null,
    lastDetachAt: lastDetachAt || null,
    lastMoveResizeAt: lastMoveResizeAt || null,
    lastOverlayError,
    panelRectCount: panelRectsBySender.size,
    currentInteractiveWindowPresent: currentInteractiveWindow !== null,
  }
}

registerDiagnosticProvider('overlayDiagnostics', getOverlayDiagnostics)
