import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { LiveCardEvent, LiveHitsState } from '@shared/contracts/trade-link'
import type { OverlayAnchor } from '@shared/types'
import { desktop } from './desktop'
import { setLiveCardsSink } from './handlers/trade-link'
import { isGameActive } from './overlay'
import {
  type Rect,
  registerOnPoeLeave,
  registerSecondaryOverlay,
  type SecondaryOverlay,
  setSnapGhost,
  SNAP_RANGE,
} from './windowing'

const CH = IPC_CHANNELS.LIVE_NOTIFY

/** Only for when there is no game window to measure. The real default is the top right corner, see placeFor. */
const DEFAULT_ANCHOR: OverlayAnchor = {
  fracX: 0.83,
  fracY: 0.01,
  fracW: 0.16,
  fracH: 0.001,
}
/** Room for a card's two buttons in every language. */
const WIDTH_PX = 300
/** Between the window and the top right corner of the game. */
const MARGIN_PX = 12

/** undefined: the user put the window back in its default place. */
type SaveAnchor = (a: OverlayAnchor | undefined) => void

let overlay: SecondaryOverlay | null = null
/** The renderer's last self-report: it has a card. A shown window without one would eat clicks (#464). */
let rendererVisible = false
let contentHeight = 0
let storedAnchor: () => OverlayAnchor | undefined = () => undefined

/** Events go out once the page has loaded and its app has subscribed. Until then they are held here. */
let loaded = false
let subscribed = false
let heldCards: LiveCardEvent[] = []
let heldState: LiveHitsState | null = null

function pageGone(): void {
  loaded = false
  subscribed = false
  setVisible(false)
}

function createWindow(): void {
  pageGone()
  // Creates the window. It stays hidden: gateShow waits for a card on the page.
  overlay?.show()
  const contents = overlay?.getWindow()?.webContents
  // Not did-finish-load: until loading has stopped, the windowing module ignores show().
  contents?.on('did-stop-loading', () => {
    loaded = true
    flush()
  })
  contents?.on('did-start-loading', pageGone)
}

function flush(): void {
  if (!loaded || !subscribed) return
  const cards = heldCards.splice(0)
  // The user left while the page loaded. The chime would sound over another app, and the recent list has the hits.
  for (const e of isGameActive() ? cards : []) {
    // The page only reports changes. If it still has cards, but something hid the window, it won't ask again.
    showLiveNotifyCards()
    overlay?.send(IPC_CHANNELS.LIVE_HITS.CARDS_EVENT, e)
  }
  if (heldState) overlay?.send(IPC_CHANNELS.LIVE_HITS.STATE_EVENT, heldState)
  heldState = null
}

/** Loads the window, hidden, so the first card doesn't have to wait for it. */
export function prepareLiveNotify(): void {
  if (!overlay?.getWindow()) createWindow()
}

function onCards(e: LiveCardEvent): void {
  heldCards.push(e)
  prepareLiveNotify()
  flush()
}

function onState(s: LiveHitsState): void {
  if (s.hits.length === 0) heldCards = []
  heldState = s
  flush()
}

/** Where the window goes for this anchor and the current content, or null without a game window.
 *  Only the anchor's top left corner counts: the size is the content's height and a fixed width. */
function placeFor(stored: OverlayAnchor | undefined): { game: Rect; rect: Rect } | null {
  const win = overlay?.getWindow()
  const game = win ? desktop.getGameBounds(win) : null
  if (!game || game.width <= 0 || game.height <= 0) return null
  const width = Math.min(WIDTH_PX, game.width)
  const height = contentHeight || 1
  const wanted = stored ? stored.fracX * game.width : game.width - width - MARGIN_PX
  const wantedTop = stored ? stored.fracY * game.height : MARGIN_PX
  // A place saved on a wider game can be past the edge of this one.
  const left = Math.max(0, Math.min(wanted, game.width - width))
  // Up as far as needed to fit. The stored place stays, so the window moves back down when it shrinks.
  const top = Math.max(0, Math.min(wantedTop, game.height - height))
  return {
    game,
    rect: {
      x: Math.round(game.x + left),
      y: Math.round(game.y + top),
      width: Math.round(width),
      height,
    },
  }
}

function anchorFor(stored: OverlayAnchor | undefined): OverlayAnchor {
  const place = placeFor(stored)
  if (!place) return stored ?? DEFAULT_ANCHOR
  const { game, rect } = place
  return {
    fracX: (rect.x - game.x) / game.width,
    fracY: (rect.y - game.y) / game.height,
    fracW: rect.width / game.width,
    fracH: rect.height / game.height,
  }
}

/** Same corner. Bounds read back can be a pixel or two off at a fractional scale. */
const isAt = (cur: Rect, place: Rect): boolean => Math.abs(cur.x - place.x) <= 2 && Math.abs(cur.y - place.y) <= 2

function moveTo(cur: Rect, rect: Rect): void {
  if (cur.x === rect.x && cur.y === rect.y && cur.width === rect.width && cur.height === rect.height) return
  overlay?.setBoundsProgrammaticOnce(rect)
}

function setContentHeight(px: number): void {
  const before = placeFor(storedAnchor())
  contentHeight = Math.ceil(px)
  const after = placeFor(storedAnchor())
  const cur = overlay?.getWindow()?.getBounds()
  if (!cur) return
  if (before && after && isAt(cur, before.rect)) moveTo(cur, after.rect)
  // The user is dragging it. It gets its place when they let go.
  else overlay?.setSizeProgrammatic(cur.width, contentHeight)
}

/** The user let go of the window. */
function onMoved(a: OverlayAnchor, save: SaveAnchor): void {
  const cur = overlay?.getWindow()?.getBounds()
  const place = placeFor(storedAnchor())
  // Not when it is where we put it: that may be higher up than the place the user chose.
  if (!cur || !place || !isAt(cur, place.rect)) save({ ...DEFAULT_ANCHOR, fracX: a.fracX, fracY: a.fracY })
  const moved = placeFor(storedAnchor())
  if (cur && moved) moveTo(cur, moved.rect)
  handFocusToGame()
}

function contains(r: Rect, p: { x: number; y: number }): boolean {
  return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height
}

/** False too when the cursor can't be read: the page then lets its frozen cards go. */
function pointerInside(): boolean {
  const win = overlay?.getWindow()
  const point = win?.isVisible() ? desktop.getCursorScreenPoint() : null
  return !!win && !!point && contains(win.getBounds(), point)
}

/** Where in the window the pointer holds it, while the user drags a card. */
let grip: { x: number; y: number } | null = null
/** The dragged window is near its default place, and the ghost shows where it will go. */
let snapping = false

function setSnapping(to: Rect | null): void {
  if (snapping === (to !== null)) return
  snapping = to !== null
  setSnapGhost(to)
}

/** The window went away under the pointer. It is back in its place the next time it shows. */
function cancelDrag(): void {
  if (!grip) return
  grip = null
  setSnapping(null)
  const cur = overlay?.getWindow()?.getBounds()
  const place = placeFor(storedAnchor())
  if (cur && place) moveTo(cur, place.rect)
}

/** Not an app-region drag: that takes the pointer from the page, and hovering must keep the cards still.
 *  So the windowing module sees no drag, and the snapping is done here. */
function onDrag(phase: unknown, save: SaveAnchor): void {
  const cur = overlay?.getWindow()?.getBounds()
  const point = desktop.getCursorScreenPoint()
  if (phase === 'start') {
    grip = cur && point ? { x: point.x - cur.x, y: point.y - cur.y } : null
    return
  }
  const place = placeFor(storedAnchor())
  const home = placeFor(undefined)
  if (!grip || !cur || !place || !home) return
  if (phase === 'move' && point) {
    // The size we chose, not the one read back: that can drift at a fractional scale.
    const { width, height } = place.rect
    const to = { x: point.x - grip.x, y: point.y - grip.y, width, height }
    moveTo(cur, to)
    setSnapping(Math.hypot(to.x - home.rect.x, to.y - home.rect.y) < SNAP_RANGE ? home.rect : null)
  } else if (phase === 'end') {
    grip = null
    if (snapping) {
      setSnapping(null)
      save(undefined)
      moveTo(cur, home.rect)
      handFocusToGame()
      return
    }
    const { game } = place
    const dropped = { fracX: (cur.x - game.x) / game.width, fracY: (cur.y - game.y) / game.height }
    onMoved({ ...DEFAULT_ANCHOR, ...dropped }, save)
  }
}

function setVisible(visible: boolean): void {
  rendererVisible = visible
  if (visible) return showLiveNotifyCards()
  cancelDrag()
  // Not hide(): that clears the alt-tab memory, and this isn't the user closing the window.
  overlay?.hideKeepingRestore()
}

const hasFocus = (): boolean => overlay?.getWindow()?.isFocused() === true

/** Only when our window has the keyboard: after Open in trade the browser has it, and keeps it. */
function handFocusToGame(): void {
  if (hasFocus()) desktop.focusGame()
}

export function registerLiveNotifyOverlay(deps: {
  storedAnchor(): OverlayAnchor | undefined
  onAnchorChanged: SaveAnchor
}): SecondaryOverlay {
  storedAnchor = deps.storedAnchor
  overlay = registerSecondaryOverlay({
    id: 'live-notify',
    htmlEntry: 'live-notify.html',
    defaultAnchor: () => anchorFor(undefined),
    storedAnchor: () => {
      const stored = storedAnchor()
      return stored && anchorFor(stored)
    },
    onAnchorChanged: (a) => onMoved(a, deps.onAnchorChanged),
    gateShow: () => rendererVisible,
    // The window is gone. The next hit makes a new one, and what comes before that is held for it.
    onFailure: pageGone,
  })
  // Esc is a game key. The cards close by themselves.
  overlay.setPersistOverOthers(true)
  // The window hides under the pointer then, and the page may never see the pointer leave.
  registerOnPoeLeave(() => {
    cancelDrag()
    overlay?.send(CH.GAME_LEFT_EVENT)
  })
  setLiveCardsSink({ prepare: prepareLiveNotify, cards: onCards, state: onState })

  ipcMain.on(CH.READY, () => {
    subscribed = true
    flush()
  })
  ipcMain.on(CH.SET_VISIBLE, (_event, visible: unknown) => setVisible(visible === true))
  ipcMain.on(CH.SET_CONTENT_HEIGHT, (_event, px: unknown) => {
    if (typeof px === 'number' && Number.isFinite(px) && px > 0) setContentHeight(px)
  })
  ipcMain.handle(CH.POINTER_INSIDE, pointerInside)
  ipcMain.on(CH.HAND_FOCUS, handFocusToGame)
  ipcMain.on(CH.DRAG, (_event, phase: unknown) => onDrag(phase, deps.onAnchorChanged))
  return overlay
}

/** Shows the window if it has cards and the game is in front. Also for the refocus after a card
 *  arrived too late to show: the alt-tab restore only knows windows it hid itself. */
export function showLiveNotifyCards(): void {
  if (rendererVisible && isGameActive()) overlay?.show()
}

/** The user turned the notifications off: cards already up go away. */
export function dropLiveNotifyCards(): void {
  onState({ hits: [], unseen: 0 })
}

export function getLiveNotifyOverlay(): SecondaryOverlay | null {
  return overlay
}
