import { app, type BrowserWindow, clipboard as electronClipboard, type WebPreferences } from 'electron'
import {
  adoptLayerWindow,
  getLayerPointer,
  getLayerWindow,
  LAYER_SHELL_WEB_PREFERENCES,
  layerShellUsable,
  OVERLAY_WINDOW_OPTS,
  OverlayController,
  probeWaylandHost,
  setLayerShortcutHandler,
  waylandClipboard,
  waylandNative,
} from 'electron-overlay-window'
import { controllerTracker } from '../controller'
import type { Backend, Clipboard, PlatformEnv } from '../types'
import { createWaylandCapture } from './capture'
import { createWaylandInput, evdevToUiohook } from './input'
import { kwinKeyboardAvailable, kwinWaylandSession, sendKWinKey } from './kwin-input'
import { KWinTracker } from './kwin-tracker'
import { WaylandShortcuts } from './shortcuts'

const LAYER_SELECT_ARG = '--scalpel-layer-select'

/** Whether Scalpel should run as a native Wayland client. Needs wlr-layer-shell
 *  v4 to keep overlays above a fullscreen game and a way to type into the
 *  game: a virtual keyboard, or on KDE, whose KWin has none, ydotoold plus
 *  data-control for the clipboard. Otherwise Scalpel falls back to XWayland. */
export function waylandLayerShellSupported(env?: PlatformEnv): boolean {
  const features = probeWaylandHost()
  if (!layerShellUsable(features)) return false
  const kde = env
    ? env.platform === 'linux' &&
      !!env.env.WAYLAND_DISPLAY &&
      (env.env.XDG_CURRENT_DESKTOP ?? '').split(':').includes('KDE')
    : kwinWaylandSession()
  if (kde) return features?.dataControl === true && kwinKeyboardAvailable()
  return features?.virtualKeyboard === true
}

export function createWaylandBackend(): Backend {
  const kde = kwinWaylandSession()
  let tracker: KWinTracker | undefined
  let currentTitles: string[] = []

  const createTracker = kde
    ? (titles: string[], emit: ConstructorParameters<typeof KWinTracker>[1]) => {
        currentTitles = [...titles]
        tracker = new KWinTracker(titles, emit)
        return tracker
      }
    : undefined

  if (!OverlayController.useLayerShell(createTracker)) {
    console.warn('[layer-shell] Wayland host unavailable; overlays will not be shown')
  }
  if (kde) app.once('will-quit', () => tracker?.stop())

  const native = kde
    ? {
        ...waylandNative,
        key: (code: number, pressed: boolean) => {
          if (pressed && tracker?.gameHasKeyboardFocus() !== true) return false
          sendKWinKey(code, pressed)
          return true
        },
        probePointer: async () => tracker?.pointer() ?? null,
      }
    : waylandNative

  const { input, lastPointer, refreshPointer } = createWaylandInput({
    native,
    overlayPointer: getLayerPointer,
  })
  const shortcuts = new WaylandShortcuts(input)
  setLayerShortcutHandler((key) =>
    shortcuts.dispatch(evdevToUiohook(key.code), {
      ctrlKey: key.mods.ctrl,
      shiftKey: key.mods.shift,
      altKey: key.mods.alt,
    }),
  )

  const clipboard: Clipboard = {
    readText: () => waylandClipboard.readText(),
    readHTML: () => waylandClipboard.readHTML(),
    writeText: (text) => waylandClipboard.writeText(text),
    write: (data) => waylandClipboard.write(data),
    clear: () => waylandClipboard.clear(),
    read: (format) => electronClipboard.read(format),
    readBuffer: (format) => electronClipboard.readBuffer(format),
    readImage: () => electronClipboard.readImage(),
  }

  return {
    traits: { compositorFocus: false, dipCoordinates: true, commandKey: false, awaitFocusBeforeCopy: kde },
    input,
    shortcuts,
    clipboard,
    capture: createWaylandCapture(native, kde, () => currentTitles),
    cursor: {
      screenPoint: () => lastPointer(),
      refreshPoint: () => refreshPointer(),
      trackerPoint: () => null,
      warpTo: (point) => waylandNative.warpPointer(point),
    },
    windowTracker: {
      ...controllerTracker({
        gameBounds: () => {
          const tb = OverlayController.targetBounds
          if (!tb || tb.width <= 0 || tb.height <= 0) return null
          return { x: tb.x, y: tb.y, width: tb.width, height: tb.height }
        },
        attach: (win, titles) => {
          currentTitles = [...titles]
          OverlayController.attachByTitles(win, titles)
        },
        focusOverlay: (win) => win.focus(),
        inputAllowed: () => true,
        overlayWindowOptions: () => ({ ...OVERLAY_WINDOW_OPTS }),
        adoptOverlay: (win) => adoptLayerWindow(win),
        beforeOverlayShow: () => {},
      }),
      ...(kde ? { hasKeyboardFocus: () => tracker?.gameHasKeyboardFocus() ?? false } : {}),
      overlayWebPreferences: (prefs: WebPreferences): WebPreferences => ({
        ...prefs,
        ...LAYER_SHELL_WEB_PREFERENCES,
        additionalArguments: [...(prefs.additionalArguments ?? []), LAYER_SELECT_ARG],
      }),
      setOverlayInputRects: (
        win: BrowserWindow,
        rects: ReadonlyArray<{ left: number; top: number; width: number; height: number }>,
      ) => {
        if (win.isDestroyed()) return
        const zoom = win.webContents.getZoomFactor() || 1
        getLayerWindow(win)?.setInteractiveRects(
          rects.map((r) => ({ x: r.left * zoom, y: r.top * zoom, width: r.width * zoom, height: r.height * zoom })),
        )
      },
    },
  }
}
