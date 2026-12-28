import { execFileSync } from 'node:child_process'
import { controllerTracker } from './controller'
import { electronClipboard, electronShortcuts } from './electron'
import { isElevated } from './elevation'
import { createHyprlandBackend } from './hyprland/backend'
import { uiohookInput } from './input'
import { createNativeBackend } from './native/backend'
import { currentEnv, selectBackend } from './select'
import type { Backend, BackendId, InputEvents, Platform } from './types'
import { createWaylandBackend } from './wayland/backend'

type PendingInputListener = { [K in keyof InputEvents]: { event: K; listener: InputEvents[K] } }[keyof InputEvents]

let selected: { id: BackendId; backend: Backend } | null = null
const pendingInputListeners: PendingInputListener[] = []

/** Selects the backend on first use. The Hyprland check runs a subprocess and
 *  the compositor cannot change underneath a running process. */
function active(): { id: BackendId; backend: Backend } {
  if (selected) return selected
  const id = selectBackend(currentEnv(), () =>
    execFileSync('hyprctl', ['-j', 'version'], { encoding: 'utf8', timeout: 1000 }),
  )
  const backend =
    id === 'hyprland' ? createHyprlandBackend() : id === 'wayland' ? createWaylandBackend() : createNativeBackend(id)
  selected = { id, backend }
  const input = backend.input ?? uiohookInput
  for (const { event, listener } of pendingInputListeners.splice(0)) {
    input.on(event, listener as never)
  }
  return selected
}

const backend = (): Backend => active().backend
const activeInput = () => backend().input ?? uiohookInput
const activeShortcuts = () => backend().shortcuts ?? electronShortcuts
const activeClipboard = () => backend().clipboard ?? electronClipboard

/** Stable views of the active backend. Holding or destructuring them does not
 *  select a backend; the first call through one does. */
const facade: Platform = {
  get id() {
    return active().id
  },
  traits: {
    get compositorFocus() {
      return backend().traits.compositorFocus
    },
    get dipCoordinates() {
      return backend().traits.dipCoordinates
    },
    get commandKey() {
      return backend().traits.commandKey
    },
    get awaitFocusBeforeCopy() {
      return backend().traits.awaitFocusBeforeCopy ?? false
    },
  },
  input: {
    on: (event, listener) => {
      if (selected) activeInput().on(event, listener)
      else pendingInputListeners.push({ event, listener } as PendingInputListener)
    },
    start: () => activeInput().start(),
    stop: () => activeInput().stop(),
    keyTap: (key, modifiers) => activeInput().keyTap(key, modifiers),
    keyToggle: (key, state) => activeInput().keyToggle(key, state),
    get seesInjectedKeys() {
      return activeInput().seesInjectedKeys
    },
    physicallyHeld: (key) => activeInput().physicallyHeld(key),
    mousePolled: () => activeInput().mousePolled(),
    layoutKeycode: (positionKeycode) => activeInput().layoutKeycode(positionKeycode),
  },
  shortcuts: {
    register: (accelerator, callback) => activeShortcuts().register(accelerator, callback),
    unregister: (accelerator) => activeShortcuts().unregister(accelerator),
    unregisterAll: () => activeShortcuts().unregisterAll(),
    isRegistered: (accelerator) => activeShortcuts().isRegistered(accelerator),
  },
  clipboard: {
    readText: () => activeClipboard().readText(),
    readHTML: () => activeClipboard().readHTML(),
    writeText: (text) => activeClipboard().writeText(text),
    write: (data) => activeClipboard().write(data),
    clear: () => activeClipboard().clear(),
    read: (format) => activeClipboard().read(format),
    readBuffer: (format) => activeClipboard().readBuffer(format),
    readImage: () => activeClipboard().readImage(),
  },
  capture: {
    captureGame: (opts) => backend().capture.captureGame(opts),
    gameWindowSource: (title) => backend().capture.gameWindowSource(title),
  },
  cursor: {
    screenPoint: () => backend().cursor.screenPoint(),
    refreshPoint: () => backend().cursor.refreshPoint?.() ?? Promise.resolve(backend().cursor.screenPoint()),
    trackerPoint: () => backend().cursor.trackerPoint(),
    warpTo: (point) => backend().cursor.warpTo(point),
  },
  // Every backend reports the game window through electron-overlay-window's
  // controller, so its events and target state never select a backend.
  windowTracker: controllerTracker({
    gameBounds: (win) => backend().windowTracker.gameBounds(win),
    attach: (win, titles) => backend().windowTracker.attach(win, titles),
    setTargetTitles: (titles) => backend().windowTracker.setTargetTitles(titles),
    focusTarget: () => backend().windowTracker.focusTarget(),
    activateOverlay: () => backend().windowTracker.activateOverlay(),
    overlayActive: () => backend().windowTracker.overlayActive(),
    focusOverlay: (win) => backend().windowTracker.focusOverlay(win),
    inputAllowed: () => backend().windowTracker.inputAllowed(),
    overlayWindowOptions: () => backend().windowTracker.overlayWindowOptions(),
    adoptOverlay: (win) => backend().windowTracker.adoptOverlay(win),
    beforeOverlayShow: (win, gameTitle) => backend().windowTracker.beforeOverlayShow(win, gameTitle),
    hasKeyboardFocus: () => backend().windowTracker.hasKeyboardFocus?.() ?? backend().windowTracker.targetHasFocus,
    overlayWebPreferences: (prefs) => backend().windowTracker.overlayWebPreferences?.(prefs) ?? prefs,
    setOverlayInputRects: (win, rects) => backend().windowTracker.setOverlayInputRects?.(win, rects),
  }),
  isElevated,
}

/** The platform integration for this process. */
export function platform(): Platform {
  return facade
}
