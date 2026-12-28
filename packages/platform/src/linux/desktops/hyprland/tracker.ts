import { mapPointBetweenRects } from '@platform/common/coordinates'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { app, type BrowserWindow, screen } from 'electron'
import { OverlayController } from 'electron-overlay-window'
import {
  type HyprClient,
  type OverlayViewport,
  hyprlandOverlayBounds,
  hyprlandViewportTarget,
  isHyprlandGameContext,
} from './policy'
import { hyprlandFocusScript } from './focus'
import { hyprlandGeometryScript } from './geometry'

const exec = promisify(execFile)
let game: HyprClient | null = null
let gameDipBounds: Electron.Rectangle | null = null

export function getHyprlandGame(): HyprClient | null {
  return game
}

export function getHyprlandGameBounds(): Electron.Rectangle | null {
  return gameDipBounds
}

/** uiohook's XWayland coordinates need not be physical monitor pixels. Match
 * pointer hit testing to the same compositor geometry used for annotations. */
export function getHyprlandPointerPhysical(): Electron.Point | null {
  const bounds = OverlayController.targetBounds
  if (!game || !bounds?.width || game.size[0] <= 0 || game.size[1] <= 0) return null
  try {
    const point = JSON.parse(execFileSync('hyprctl', ['-j', 'cursorpos'], { encoding: 'utf8', timeout: 500 }))
    return {
      x: bounds.x + ((point.x - game.at[0]) * bounds.width) / game.size[0],
      y: bounds.y + ((point.y - game.at[1]) * bounds.height) / game.size[1],
    }
  } catch {
    return null
  }
}

let tracking = false
let requestWindowFocus: ((win: BrowserWindow) => void) | null = null
// Set while attached, so a renderer viewport report can reconfigure the window
// without waiting out the 2 s idle poll.
let requestGeometryRecheck: (() => void) | null = null

// Native X11 focus can remain stale when focus moves to a Wayland client.
// Recheck with the compositor at the point of input/focus dispatch; fail closed.
// Off the Hyprland path `tracking` is never set, so this stays a no-op.
export function hyprlandInputAllowed(): boolean {
  if (!tracking) return true
  try {
    const active = JSON.parse(execFileSync('hyprctl', ['-j', 'activewindow'], { encoding: 'utf8', timeout: 500 }))
    return isHyprlandGameContext(active, game, process.pid)
  } catch {
    return false
  }
}

export function nameHyprlandOverlay(win: BrowserWindow): void {
  // Several plugin windows load the same HTML title. Keep the BrowserWindow
  // identity in every title so compositor focus lookup selects this window.
  const titlePrefix = `Scalpel Overlay ${win.id}`
  win.setTitle(titlePrefix)
  win.on('page-title-updated', (event, title) => {
    event.preventDefault()
    win.setTitle(`${titlePrefix}: ${title}`)
  })
}

/** All interactive overlays share the mapping-aware focus retry loop. */
export function focusHyprlandPanel(win: BrowserWindow): void {
  requestWindowFocus?.(win)
}

/** Ask the poll loop to reconcile overlay geometry now. Called when the
 *  renderer reports a viewport that differs from the one in force. */
export function refreshHyprlandGeometry(): void {
  requestGeometryRecheck?.()
}

/** The cursor and game bounds use the same Electron-DIP coordinate space. */
export function getHyprlandCursorDip(): Electron.Point | null {
  const physical = getHyprlandPointerPhysical()
  const bounds = OverlayController.targetBounds
  return physical && bounds && gameDipBounds ? mapPointBetweenRects(physical, bounds, gameDipBounds) : null
}

export function warpHyprlandCursor(point: Electron.Point): void {
  if (!game || !gameDipBounds || !hyprlandInputAllowed()) return
  const target = mapPointBetweenRects(point, gameDipBounds, {
    x: game.at[0],
    y: game.at[1],
    width: game.size[0],
    height: game.size[1],
  })
  if (!target || !/^0x[0-9a-f]+$/i.test(game.address)) return
  // Only a still-focused game may receive an item-targeting cursor warp.
  // Recheck inside the compositor to avoid pulling the pointer out of an app
  // the user switched to while a menu action was finishing.
  try {
    execFileSync(
      'hyprctl',
      [
        'eval',
        `
local active = hl.get_active_window()
if not active or active.address ~= "${game.address}" then return end
hl.dispatch(hl.dsp.cursor.move({ x = ${Math.round(target.x)}, y = ${Math.round(target.y)} }))
`,
      ],
      { timeout: 1000 },
    )
  } catch (error) {
    console.warn('[hyprland] cursor restore failed:', String(error))
  }
}

/** Hyprland owns workspace, focus and logical geometry. Avoid the native X11
 * override-redirect window and direct xcb_set_input_focus entirely here. */
export function attachHyprlandOverlay(
  win: BrowserWindow,
  initialTitles: string[],
  // Returns the sub-rectangle of the game the overlay currently draws into, or
  // null to cover the game entirely (the behaviour before viewports existed).
  getViewport: () => OverlayViewport | null = () => null,
): void {
  tracking = true
  let titles = initialTitles
  let lastAddress = ''
  let requestedWindow = win
  let overlayAddress = ''
  let focusRequestedUntil = 0
  let focusConfirmedSince = 0
  let lastGeometry = ''
  let lastSeed = ''
  let compositorGeometry = ''
  let geometryAttempts = 0
  let lastFocused = false
  let lastContextActive = false
  let stopped = false
  let busy = false
  let dirty = false
  let eventsConnected = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const dispatch = async (expression: string) => {
    const result = await exec('hyprctl', ['dispatch', expression], { timeout: 1000 })
    if (result.stdout.startsWith('error:')) throw new Error(result.stdout)
  }
  requestWindowFocus = (target) => {
    if (!hyprlandInputAllowed() || target.isDestroyed()) return
    requestedWindow = target
    focusRequestedUntil = Date.now() + 1500
    focusConfirmedSince = 0
    target.setIgnoreMouseEvents(false)
    if (timer) clearTimeout(timer)
    if (busy) dirty = true
    else timer = setTimeout(poll, 0)
  }
  requestGeometryRecheck = () => {
    if (stopped) return
    if (busy) dirty = true
    else {
      if (timer) clearTimeout(timer)
      timer = setTimeout(poll, 0)
    }
  }
  OverlayController.activateOverlay = () => requestWindowFocus?.(win)
  OverlayController.focusTarget = () => {
    focusRequestedUntil = 0
    focusConfirmedSince = 0
    if (!hyprlandInputAllowed() || !game) return
    if (!/^0x[0-9a-f]+$/i.test(game.address)) return
    try {
      execFileSync('hyprctl', ['eval', hyprlandFocusScript(game.address, game.address, process.pid)], {
        timeout: 1000,
      })
      win.setIgnoreMouseEvents(true)
    } catch (error) {
      console.warn('[hyprland] game focus handoff failed:', String(error))
    }
  }
  OverlayController.setTargetTitles = (next) => {
    titles = next
  }
  OverlayController.clearTarget = () => {
    titles = []
  }

  const poll = async () => {
    if (stopped || busy || win.isDestroyed()) return
    busy = true
    try {
      const [clientResult, activeResult, monitorResult] = await Promise.all([
        exec('hyprctl', ['-j', 'clients'], { timeout: 1000 }),
        exec('hyprctl', ['-j', 'activewindow'], { timeout: 1000 }),
        exec('hyprctl', ['-j', 'monitors'], { timeout: 1000 }),
      ])
      if (stopped || win.isDestroyed()) return
      const clients: HyprClient[] = JSON.parse(clientResult.stdout)
      overlayAddress = requestedWindow.isDestroyed()
        ? ''
        : (clients.find((c) => c.pid === process.pid && c.title === requestedWindow.getTitle())?.address ?? '')
      const active: HyprClient = JSON.parse(activeResult.stdout)
      game =
        clients.find((c) => c.address === active.address && titles.includes(c.title)) ??
        clients.find((c) => c.address === lastAddress && titles.includes(c.title)) ??
        clients.find((c) => titles.includes(c.title)) ??
        null
      if (!game) {
        gameDipBounds = null
        if (lastAddress) OverlayController.events.emit('detach')
        lastAddress = ''
        lastGeometry = ''
        lastSeed = ''
        compositorGeometry = ''
        geometryAttempts = 0
      } else {
        const monitors: Array<{ id: number; name: string; x: number; y: number; scale: number }> = JSON.parse(
          monitorResult.stdout,
        )
        const monitor = monitors.find((m) => m.id === game?.monitor)
        if (!monitor) throw new Error('Game monitor is unavailable')
        const display =
          screen.getAllDisplays().find((d) => d.label === monitor.name) ??
          screen.getDisplayNearestPoint({ x: monitor.x, y: monitor.y })
        const { dip: bounds, physical } = hyprlandOverlayBounds(game, monitor, display)
        gameDipBounds = bounds
        const geometry = JSON.stringify(bounds)
        if (game.address !== lastAddress) {
          OverlayController.events.emit('attach', { ...physical, titleIndex: titles.indexOf(game.title) })
        } else if (geometry !== lastGeometry) {
          OverlayController.events.emit('moveresize', physical)
        }
        lastAddress = game.address

        // Move only our gameplay overlays, never Scalpel's settings window or
        // the game itself. Silent moves must not switch the user's workspace.
        for (const overlay of clients.filter((c) => c.pid === process.pid && c.title.startsWith('Scalpel Overlay'))) {
          if (!/^0x[0-9a-f]+$/i.test(overlay.address)) continue
          if (!overlay.floating)
            await dispatch(`hl.dsp.window.float({ window = "address:${overlay.address}", action = "on" })`)
          if (overlay.workspace.id !== game.workspace.id) {
            if (!Number.isInteger(game.workspace.id)) continue
            await dispatch(
              `hl.dsp.window.move({ window = "address:${overlay.address}", workspace = "${game.workspace.id}", follow = false })`,
            )
          }
        }
        // The renderer only draws a panel column; cover that instead of the whole
        // game so PoE keeps every pixel the overlay has nothing to put on.
        // A viewport that cannot be resolved falls back to covering the game.
        const viewport = getViewport()
        const target = viewport ? hyprlandViewportTarget(game, monitor, display, viewport) : null
        const targetAt = target ? [target.x, target.y] : game.at
        const targetSize = target ? [target.width, target.height] : game.size
        const seedBounds =
          target && viewport
            ? { x: bounds.x + viewport.x, y: bounds.y + viewport.y, width: viewport.width, height: viewport.height }
            : bounds
        const mainOverlay = clients.find((c) => c.pid === process.pid && c.title === win.getTitle())
        if (!mainOverlay) {
          // Seed the hidden window before its first map. Once mapped, Chromium
          // would shrink an exact monitor-sized SetBounds request by one pixel.
          // Keyed on the seed itself, not the game rect: the viewport can change
          // while the window is still unmapped.
          const seed = JSON.stringify(seedBounds)
          if (!win.isDestroyed() && seed !== lastSeed) {
            win.setBounds(seedBounds)
            lastSeed = seed
          }
          compositorGeometry = ''
          geometryAttempts = 0
        } else if (mainOverlay.floating && mainOverlay.workspace.id === game.workspace.id) {
          const desired = JSON.stringify([mainOverlay.address, game.address, targetAt, targetSize, game.workspace.id])
          if (desired !== compositorGeometry) {
            compositorGeometry = desired
            geometryAttempts = 0
          }
          const matches =
            mainOverlay.at.every((value, i) => value === targetAt[i]) &&
            mainOverlay.size.every((value, i) => value === targetSize[i])
          if (matches) geometryAttempts = 0
          else if (geometryAttempts === 4) {
            geometryAttempts++
            // The platform package has no access to the app's breadcrumbs;
            // it reports like its other Hyprland warnings.
            console.warn(
              `[hyprland] overlay geometry gave up after 4 tries: want ${targetSize[0]}x${targetSize[1]}+${targetAt[0]}+${targetAt[1]}, ` +
                `have ${mainOverlay.size[0]}x${mainOverlay.size[1]}+${mainOverlay.at[0]}+${mainOverlay.at[1]}`,
            )
          } else if (geometryAttempts < 4) {
            // Fractional XWayland scaling can require more than one configure.
            // Recheck actual compositor bounds, but cap retries if user rules
            // or size constraints prevent this window from matching the target.
            geometryAttempts++
            await exec(
              'hyprctl',
              ['eval', hyprlandGeometryScript(mainOverlay.address, game.address, process.pid, target)],
              { timeout: 1000 },
            )
            dirty = true
          }
        }
        lastGeometry = geometry
      }
      const contextActive = isHyprlandGameContext(active, game, process.pid)
      const focused = !!game && active.address === game.address
      if (focused !== lastFocused || OverlayController.targetHasFocus !== focused) {
        OverlayController.events.emit(focused ? 'focus' : 'blur')
      } else if (lastContextActive && !contextActive) {
        // Leaving a focused overlay must hide it too, even though the game
        // had already lost focus when the pointer entered that overlay.
        OverlayController.events.emit('blur')
      }
      lastFocused = focused
      lastContextActive = contextActive
      if (!contextActive) focusRequestedUntil = 0
      if (active.address === overlayAddress && !requestedWindow.isDestroyed() && requestedWindow.isFocused()) {
        focusConfirmedSince ||= Date.now()
        if (Date.now() - focusConfirmedSince >= 100) focusRequestedUntil = 0
      } else focusConfirmedSince = 0
      if (
        focusRequestedUntil > Date.now() &&
        overlayAddress &&
        game &&
        !requestedWindow.isDestroyed() &&
        requestedWindow.isVisible()
      ) {
        // Never trust Electron's cached X11 focus. Resolve the compositor window
        // after mapping/workspace placement and check context again inside Lua.
        execFileSync('hyprctl', ['eval', hyprlandFocusScript(overlayAddress, game.address, process.pid)], {
          timeout: 1000,
        })
      }
    } catch (error) {
      game = null
      gameDipBounds = null
      if (lastContextActive || lastFocused || OverlayController.targetHasFocus) OverlayController.events.emit('blur')
      lastFocused = false
      lastContextActive = false
      console.warn('[hyprland] overlay tracking failed:', String(error))
    } finally {
      busy = false
      if (!stopped)
        timer = setTimeout(poll, dirty || focusRequestedUntil > Date.now() ? 25 : eventsConnected ? 2000 : 250)
      dirty = false
    }
  }
  const stop = () => {
    stopped = true
    requestWindowFocus = null
    requestGeometryRecheck = null
    if (timer) clearTimeout(timer)
    socket.destroy()
    game = null
    gameDipBounds = null
  }
  win.once('closed', stop)
  app.once('before-quit', stop)
  // React promptly to workspace/focus changes without spawning compositor
  // queries continuously during gameplay. Periodic refresh covers geometry
  // changes for which the event socket doesn't provide coordinates.
  const socket = createConnection(
    join(
      process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.()}`,
      'hypr',
      process.env.HYPRLAND_INSTANCE_SIGNATURE!,
      '.socket2.sock',
    ),
  )
  socket.on('connect', () => {
    eventsConnected = true
  })
  socket.on('error', () => {
    eventsConnected = false
  })
  socket.on('close', () => {
    eventsConnected = false
  })
  socket.on('data', (data) => {
    if (
      !/(activewindow|workspace|movewindow|openwindow|closewindow|monitor|fullscreen|windowtitle|changefloatingmode|configreloaded)/.test(
        data.toString(),
      )
    )
      return
    if (busy) {
      dirty = true
      return
    }
    if (timer) clearTimeout(timer)
    timer = setTimeout(poll, 25)
  })
  void poll()
}
