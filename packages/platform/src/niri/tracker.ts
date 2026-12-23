import { app, screen, type BrowserWindow } from 'electron'
import { OverlayController } from 'electron-overlay-window'
import { overlayWindowTitle } from '../overlay-identity'
import { locateTracked, toLogical, toPhysical, type Rect, type TrackerSpace } from './geometry'
import { niriOutputs, niriWindows } from './ipc'
import { centeredOn, moveFloatingWindow } from './placement'
import { isNiriGameContext, matchNiriWindow, type NiriOutput, type NiriWindow } from './policy'

/** How often the compositor is asked who holds the focus. niri publishes no
 *  focus event stream, so the answer comes from a poll. */
const POLL_INTERVAL_MS = 400
/** Without a game window there is nothing to watch. */
const IDLE_POLL_INTERVAL_MS = 2000
/** While a placement is waiting for its window, look again soon. */
const PENDING_POLL_INTERVAL_MS = 50
/** Backoff after the compositor stopped answering, so a broken session does
 *  not spawn a process on every tick. */
const FAILED_POLL_INTERVAL_MS = 5000
/** How long the output and workspace lists stay good for. They change only
 *  when the user moves a monitor or a workspace, and they are only needed to
 *  work out where niri put one of our windows. */
const LAYOUT_CACHE_MS = 5000

let titles: string[] = []
let game: NiriWindow | null = null
/** The game window itself holds the focus. */
let gameFocused = false
/** The game is the active context: it holds the focus, or one of our own
 *  windows does while the game stays the context. */
let gameContext = false
/** The last query reached the compositor. */
let reachable = false
/** The `niri` binary is not on PATH, so niri's own answers are unavailable. */
let cliMissing = false
let polling = false
let busy = false
let timer: ReturnType<typeof setTimeout> | undefined
/** The last window list, so a window can be found by the title it carries. */
let lastWindows: NiriWindow[] = []
/** Where niri put each of our windows, in niri's logical pixels. niri reports
 *  no position for a floating window, so this is what the next move is
 *  measured from. A window that was unmapped and mapped again gets a new id
 *  and is placed from scratch. */
const positions = new Map<number, { x: number; y: number }>()
/** Placement requests by window title, waiting for the compositor's window
 *  to show up in a poll. A window is only in the compositor's list once it is
 *  mapped, and the app asks for the placement right after the show. */
const pending = new Map<string, { x: number; y: number }>()
/** The main overlay's BrowserWindow id. Its title carries the same id, which
 *  is how the compositor's window is found. */
let mainWindowId: number | null = null

/** The window titles the game is known under. */
export function getNiriGameTitles(): string[] {
  return titles
}

/** Whether input may be sent to the game.
 *
 *  Fails closed while the compositor is attached but unreachable: sending
 *  keys into whatever holds the focus is worse than sending none. Without
 *  the `niri` binary there is no answer at all, so the X11 tracker's own
 *  focus state - which still follows the game - keeps gating the input. */
export function niriInputAllowed(): boolean {
  if (!polling) return true
  if (cliMissing) return true
  if (!reachable) return false
  return gameContext
}

function findGame(windows: NiriWindow[]): NiriWindow | null {
  for (const title of titles) {
    const match = matchNiriWindow(windows, title)
    if (match) return match
  }
  return null
}

let cachedOutputs: NiriOutput[] = []
let cachedOutputsAt = 0

/** The outputs, cached briefly: they change only when the user moves a
 *  monitor or a workspace. */
async function layoutOutputs(): Promise<NiriOutput[]> {
  if (Date.now() - cachedOutputsAt > LAYOUT_CACHE_MS) {
    cachedOutputs = await niriOutputs()
    cachedOutputsAt = Date.now()
  }
  return cachedOutputs
}

/** The output a point sits on, in the space the point is counted in. */
function outputAt(outputs: NiriOutput[], point: { x: number; y: number }, space: TrackerSpace): NiriOutput | null {
  return (
    outputs.find((o) => {
      const area = space === 'logical' ? o.logical : o.physical
      return point.x >= area.x && point.x < area.x + area.width && point.y >= area.y && point.y < area.y + area.height
    }) ?? null
  )
}

/** The game's tracked rectangle in the output's physical pixels.
 *
 *  The tracker counts the X root's pixels and niri its logical ones, so on a
 *  scaled output the two differ by the output's scale. The game's own size
 *  says which one the tracker reports. */
async function gamePhysical(bounds: Rect): Promise<{ x: number; y: number } | null> {
  if (!game) return null
  const outputs = await layoutOutputs()
  const located = locateTracked(bounds, game.size.width, outputs)
  if (!located) return null
  const physical = toPhysical(located.output, bounds, located.space)
  return { x: physical.x, y: physical.y }
}

/** Move one of our windows onto its target.
 *
 *  niri decides where a client's window goes, so the app's own bounds are
 *  only a request: niri floats the window and centres it on the output
 *  instead. This walks it from there to where it belongs.
 *
 *  The target is in the output's physical pixels; niri moves windows in its
 *  logical ones, and the two differ by the output's scale. */
async function applyTarget(win: NiriWindow, target: { x: number; y: number }): Promise<void> {
  const outputs = await layoutOutputs()
  const output = outputAt(outputs, target, 'physical')
  if (!output) return
  const logical = toLogical(output, { ...target, width: 0, height: 0 }, 'physical')
  const at = { x: Math.round(logical.x), y: Math.round(logical.y) }
  let from = positions.get(win.id)
  if (!from) {
    // A window niri has just mapped starts centred on the output it was
    // mapped on, which is the output its target is on: the app only opens an
    // overlay over the game, and the game is what has the focus at that
    // moment. Asking the focused output instead would be wrong whenever the
    // focus moved on between the show and the placement - and the move would
    // then be off by that monitor's offset, which niri refuses outright.
    from = centeredOn(output, win.size)
  }
  const dx = at.x - from.x
  const dy = at.y - from.y
  if (dx === 0 && dy === 0) return
  await moveFloatingWindow(win.id, dx, dy)
  positions.set(win.id, at)
}

/** Put an overlay window where the app wants it.
 *
 *  The rectangle is in Electron DIP, which the display's scale factor turns
 *  into the output's physical pixels; niri moves windows in its logical ones,
 *  and the placement walks the window there. */
export function placeOverlay(win: BrowserWindow, rect: { x: number; y: number; width: number; height: number }): void {
  const display = screen.getDisplayNearestPoint({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
  const scale = display.scaleFactor || 1
  const target = { x: Math.round(rect.x * scale), y: Math.round(rect.y * scale) }
  const title = overlayWindowTitle(win.id)
  pending.set(title, target)
  const known = lastWindows.find((w) => isOverlayWindow(w.title, win.id))
  if (known) {
    pending.delete(title)
    void applyTarget(known, target).catch(() => {})
    return
  }
  // The window was mapped a moment ago and may not be in the last list yet.
  // Ask now rather than waiting for the next poll, so the ring lands where it
  // belongs instead of jumping there.
  void niriWindows()
    .then((windows) => {
      const found = windows.find((w) => isOverlayWindow(w.title, win.id))
      if (!found) return
      pending.delete(title)
      return applyTarget(found, target)
    })
    .catch(() => {})
}

/** Whether a compositor window is the one with this id.
 *
 *  The renderer sets its own page title, which the naming appends to ours, so
 *  the window's title carries a suffix: "Scalpel Overlay 12-3: Radial Menu". */
function isOverlayWindow(title: string, windowId: number): boolean {
  const expected = overlayWindowTitle(windowId)
  return title === expected || title.startsWith(`${expected}:`)
}

function schedule(): void {
  if (timer) clearTimeout(timer)
  // A placement that is waiting for its window to appear is worth a quick
  // retry: the ring should not sit in the wrong place for a whole tick.
  const interval = !reachable
    ? FAILED_POLL_INTERVAL_MS
    : pending.size > 0
      ? PENDING_POLL_INTERVAL_MS
      : game
        ? POLL_INTERVAL_MS
        : IDLE_POLL_INTERVAL_MS
  timer = setTimeout(() => {
    void poll()
  }, interval)
}

async function poll(): Promise<void> {
  if (busy || !polling) return
  busy = true
  try {
    const windows = await niriWindows()
    reachable = true
    cliMissing = false
    lastWindows = windows
    const nextFocused = windows.find((w) => w.isFocused) ?? null
    const nextGame = findGame(windows)
    const nextGameFocused = !!nextGame && nextFocused?.id === nextGame.id
    game = nextGame
    gameContext = !!nextGame && isNiriGameContext(nextFocused, nextGame)
    if (nextGameFocused !== gameFocused) {
      gameFocused = nextGameFocused
      // The compositor owns the focus under niri; the X11 tracker only sees
      // X11 clients, so it cannot tell that the user moved to a native
      // Wayland application.
      OverlayController.events.emit(nextGameFocused ? 'focus' : 'blur')
    }
    // The main overlay covers the game, and the game moves.
    const gameBounds = OverlayController.targetBounds
    const mainId = mainWindowId
    if (gameBounds?.width && mainId !== null) {
      const main = windows.find((w) => isOverlayWindow(w.title, mainId))
      const physical = main ? await gamePhysical(gameBounds) : null
      if (main && physical) await applyTarget(main, physical).catch(() => {})
    }
    // Placement the app asked for while the window was still being mapped.
    for (const [title, target] of pending) {
      const win = windows.find((w) => w.title === title || w.title.startsWith(`${title}:`))
      if (!win) continue
      pending.delete(title)
      await applyTarget(win, target).catch(() => {})
    }
    // Windows that are gone were unmapped, and niri forgets where they were.
    const live = new Set(windows.map((w) => w.id))
    for (const id of [...positions.keys()]) if (!live.has(id)) positions.delete(id)
  } catch (error) {
    const wasReachable = reachable
    reachable = false
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      if (!cliMissing) {
        cliMissing = true
        console.warn('[niri] the niri binary is not on PATH; focus falls back to the X11 tracker')
      }
    } else if (wasReachable) {
      console.warn('[niri] compositor query failed:', String(error))
    }
    gameContext = false
    if (gameFocused) {
      gameFocused = false
      OverlayController.events.emit('blur')
    }
  } finally {
    busy = false
    // A missing binary never appears on its own: stop asking.
    if (!cliMissing) schedule()
  }
}

/** Start following the game through niri's IPC. The X11 tracker keeps
 *  tracking the window itself; niri answers what X11 cannot see under a
 *  Wayland compositor - which window has the focus, and which workspace is
 *  on screen. */
export function attachNiriOverlay(win: BrowserWindow, titlesToWatch: string[]): void {
  titles = titlesToWatch
  mainWindowId = win.id
  polling = true
  void poll()
  app.once('before-quit', () => {
    polling = false
    if (timer) clearTimeout(timer)
  })
}

export function setNiriTargetTitles(next: string[]): void {
  titles = next
}
