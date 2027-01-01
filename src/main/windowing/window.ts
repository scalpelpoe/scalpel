import { join } from 'node:path'
import { BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import type { Rect } from './snap-canvas'
import { desktop, type OverlayInteraction } from '../desktop'
import { OVERLAY_WINDOW_OPTS, platform } from '@scalpel/platform'
import { GAME_TITLES } from '@shared/contracts/game-variant'
import { getPoeVersion } from '../game-state'

interface CreateOptions {
  htmlEntry: string
  bounds: Rect
  interaction?: () => OverlayInteraction
  pointerOnly?: boolean
}

/** Create a display-only overlay (snap guides, previews) that never takes focus.
 *  macOS shows a window over a fullscreen game only if it is set up like the
 *  interactive overlays. */
export function createPassiveOverlayWindow(options: BrowserWindowConstructorOptions): BrowserWindow {
  if (process.platform !== 'darwin') return new BrowserWindow({ ...OVERLAY_WINDOW_OPTS, ...options })
  const { windowTracker } = platform()
  const win = new BrowserWindow({ ...windowTracker.overlayWindowOptions(), ...options })
  windowTracker.adoptOverlay(win)
  return win
}

/** Create a BrowserWindow shaped like the main overlay (transparent, frameless,
 *  screen-saver level) and install opacity-based hide/show overrides so toggle
 *  cycles never trigger Windows zoom animation. Returns the window with .show
 *  /.hide /.isVisible already overridden. */
export function createOverlayWindow({ htmlEntry, bounds, interaction, pointerOnly }: CreateOptions): BrowserWindow {
  const win = new BrowserWindow({
    ...platform().windowTracker.overlayWindowOptions(),
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  platform().windowTracker.adoptOverlay(win)
  // 'screen-saver' is the level the main overlay uses (set by electron-overlay-
  // window on attach). It sits above PoE, the taskbar, and other floating
  // windows, and lets the window's full bounds render including the taskbar
  // region (the default 'floating' level silently clips into the work area).
  win.setAlwaysOnTop(true, 'screen-saver')
  installOpacityHideShow(win, interaction, pointerOnly)
  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/${htmlEntry}`)
  } else {
    // htmlEntry may carry a query ('page.html?x=1'); loadFile takes it separately.
    const qi = htmlEntry.indexOf('?')
    const file = qi === -1 ? htmlEntry : htmlEntry.slice(0, qi)
    const query = qi === -1 ? '' : htmlEntry.slice(qi + 1)
    void win.loadFile(
      join(__dirname, `../renderer/${file}`),
      query ? { query: Object.fromEntries(new URLSearchParams(query)) } : undefined,
    )
  }
  return win
}

/** Replace .hide()/.show()/.isVisible() with platform-aware equivalents.
 *  Windows fires a zoom animation on every actual show/hide, so toggling via
 *  opacity gives us an instant, flicker-free cycle. The window stays
 *  registered with the OS the whole time - only the very first show triggers
 *  an animation. Linux must use native hide: Electron's setOpacity is a no-op
 *  there, leaving a visible but click-through window after focus loss.
 *
 *  Map without taking focus first. The declared interaction policy then claims
 *  input for dialogs, leaves panels available for normal interaction, or keeps
 *  annotations click-through. Compositor focus requests wait for the window to map. */
function installOpacityHideShow(
  win: BrowserWindow,
  interaction: () => OverlayInteraction = () => 'panel',
  pointerOnly = false,
): void {
  const origShowInactive = win.showInactive.bind(win)
  const origHide = win.hide.bind(win)
  const origIsVisible = win.isVisible.bind(win)
  const origIsFocused = win.isFocused.bind(win)
  let opacityHidden = false
  win.hide = (): void => {
    desktop.releaseOverlay(win)
    if (process.platform === 'linux' || platform().traits.compositorFocus) origHide()
    else win.setOpacity(0)
    win.setIgnoreMouseEvents(true)
    opacityHidden = true
  }
  win.show = (): void => {
    platform().windowTracker.beforeOverlayShow(win, GAME_TITLES[getPoeVersion()], pointerOnly)
    const bounds = process.platform === 'linux' ? win.getBounds() : null
    win.setOpacity(1)
    opacityHidden = false
    origShowInactive()
    // Reapply the current bounds after mapping so window-manager placement
    // cannot replace the user's position. Includes game moves while hidden.
    if (bounds) win.setBounds(bounds)
    // Restack after Linux remaps the native window. Fullscreen layering is
    // handled by the X11 transient relationship, not by raising alone.
    if (process.platform === 'linux') win.moveTop()
    desktop.applyInteraction(win, interaction())
  }
  // Mirror: showInactive matches show. Some callers (electron-overlay-window
  // native code) call this directly.
  win.showInactive = win.show
  win.isVisible = (): boolean => {
    if (opacityHidden) return false
    return origIsVisible()
  }
  // X11 can report the focus of a window that was hidden right after it opened, and Electron then keeps calling
  // it focused. On Windows a hidden window is only transparent and can really have the focus.
  win.isFocused = (): boolean => {
    if (opacityHidden && process.platform === 'linux') return false
    return origIsFocused()
  }
}
