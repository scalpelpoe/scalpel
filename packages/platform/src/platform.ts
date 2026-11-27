import { execFileSync } from 'node:child_process'
import { type ControllerState, controllerTracker } from './common/controller'
import { reportBreadcrumb } from './common/diagnostics'
import { electronClipboard, electronShortcuts } from './common/electron'
import { uiohookInput } from './input'
import { isElevated } from './ms-windows/elevation'
import { createHyprlandBackend } from './linux/desktops/hyprland/backend'
import { createOverlayWindowBackend } from './overlay-window-backend'
import { currentEnv, selectBackend } from './select'
import type {
  Backend,
  BackendId,
  BackendServices,
  Clipboard,
  GlobalShortcuts,
  InputHook,
  Platform,
  WindowTracker,
} from './types'

let selected: { id: BackendId; backend: Backend } | null = null

/** Selects the backend on first use. The Hyprland check runs a subprocess and
 *  the compositor cannot change underneath a running process. */
function active(): { id: BackendId; backend: Backend } {
  if (selected) return selected
  const id = selectBackend(currentEnv(), () =>
    execFileSync('hyprctl', ['-j', 'version'], { encoding: 'utf8', timeout: 1000 }),
  )
  selected = { id, backend: id === 'hyprland' ? createHyprlandBackend() : createOverlayWindowBackend(id) }
  reportBreadcrumb(`platform backend selected id=${selected.id}`, 'debug')
  return selected
}

const backend = (): Backend => active().backend

const sharedServices: BackendServices = {
  input: uiohookInput,
  shortcuts: electronShortcuts,
  clipboard: electronClipboard,
}

/** Resolves on use, so a backend can replace a service without forcing the
 *  facade's service objects to be getters that select a backend on access. */
const service = <K extends keyof BackendServices>(key: K): BackendServices[K] =>
  backend().services?.[key] ?? sharedServices[key]

/** Stable delegates. Destructuring them at import time, as the app does, does
 *  not select a backend; the first method call resolves it. */
const input: InputHook = {
  on: (event, listener) => service('input').on(event, listener),
  start: () => service('input').start(),
  stop: () => service('input').stop(),
  keyTap: (key, modifiers) => service('input').keyTap(key, modifiers),
  keyToggle: (key, state) => service('input').keyToggle(key, state),
  injectCombo: (keys) => service('input').injectCombo(keys),
  get holdsKeys() {
    return service('input').holdsKeys
  },
  get seesInjectedKeys() {
    return service('input').seesInjectedKeys
  },
  physicallyHeld: (key) => service('input').physicallyHeld(key),
  mousePolled: () => service('input').mousePolled(),
  layoutKeycode: (positionKeycode) => service('input').layoutKeycode(positionKeycode),
}

const shortcuts: GlobalShortcuts = {
  register: (accelerator, callback) => service('shortcuts').register(accelerator, callback),
  unregister: (accelerator) => service('shortcuts').unregister(accelerator),
  unregisterAll: () => service('shortcuts').unregisterAll(),
  isRegistered: (accelerator) => service('shortcuts').isRegistered(accelerator),
}

const clipboard: Clipboard = {
  readText: () => service('clipboard').readText(),
  readHTML: () => service('clipboard').readHTML(),
  writeText: (text) => service('clipboard').writeText(text),
  write: (data) => service('clipboard').write(data),
  clear: () => service('clipboard').clear(),
  read: (format) => service('clipboard').read(format),
  readBuffer: (format) => service('clipboard').readBuffer(format),
  readImage: () => service('clipboard').readImage(),
}

/** Every tracker method routes through the selected backend. The controller's
 *  X11 defaults for focus, activation and titles dereference a null xcb
 *  connection on native Wayland and crash the process. Typed without the
 *  controller defaults, so a method missing here is a compile error. */
const trackerMethods: Omit<WindowTracker, ControllerState> = {
  gameBounds: (win) => backend().windowTracker.gameBounds(win),
  attach: (win, titles) => backend().windowTracker.attach(win, titles),
  setTargetTitles: (titles) => backend().windowTracker.setTargetTitles(titles),
  focusTarget: () => backend().windowTracker.focusTarget(),
  activateOverlay: () => backend().windowTracker.activateOverlay(),
  takePointer: (win) => backend().windowTracker.takePointer(win),
  releasePointer: () => backend().windowTracker.releasePointer(),
  overlayActive: () => backend().windowTracker.overlayActive(),
  captureKeyboard: (wanted) => backend().windowTracker.captureKeyboard(wanted),
  focusOverlay: (win) => backend().windowTracker.focusOverlay(win),
  inputAllowed: () => backend().windowTracker.inputAllowed(),
  overlayWindowOptions: () => backend().windowTracker.overlayWindowOptions(),
  adoptOverlay: (win) => backend().windowTracker.adoptOverlay(win),
  setInputRects: (win, rects) => backend().windowTracker.setInputRects(win, rects),
  beforeOverlayShow: (win, gameTitle, pointerOnly) =>
    backend().windowTracker.beforeOverlayShow(win, gameTitle, pointerOnly),
}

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
    // Forwarded so host code can stay backend-id agnostic: a window-local
    // backend manages its own focus, click-through and visibility instead of
    // relying on the native tracker.
    get windowLocal() {
      return backend().traits.windowLocal === true
    },
  },
  input,
  shortcuts,
  clipboard,
  capture: {
    captureGame: (opts) => backend().capture.captureGame(opts),
    gameWindowSource: (title) => backend().capture.gameWindowSource(title),
  },
  cursor: {
    screenPoint: () => backend().cursor.screenPoint(),
    trackerPoint: () => backend().cursor.trackerPoint(),
    warpTo: (point) => backend().cursor.warpTo(point),
  },
  // Every backend reports the game window through electron-overlay-window's
  // controller, so its events and target state never select a backend.
  windowTracker: controllerTracker(trackerMethods),
  isElevated,
}

/** The platform integration for this process. */
export function platform(): Platform {
  return facade
}
