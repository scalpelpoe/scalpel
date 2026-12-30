import { IPC_CHANNELS } from '@shared/contracts/ipc'
import {
  clampRadialScale,
  pluginIdFromAction,
  RADIAL_BACKDROP_HALF_PX,
  RADIAL_MAX_SLICES,
  RADIAL_PLUGIN_ICON,
  REGEX_RADIAL_BACKDROP_HALF_PX,
  type RadialBackdropEvent,
  type RadialBackdropResult,
  type RadialOpenPayload,
  type RadialPendingState,
  type RadialSlice,
  type RegexRadialMode,
} from '@shared/contracts/radial'
import type { RegexPreset } from '@shared/contracts/regex'
import { generatorOf } from '@shared/regex-remote-generators'
import { backfillPresetNames } from './handlers/regex-preset-names'
import { registerOnPoeLeave, registerSecondaryOverlay, type SecondaryOverlay } from './windowing'

export interface RadialMenuDeps {
  getSlices: () => RadialSlice[]
  /** Stored size scale, resolved into the payload at open so the radial window
   *  never has to read settings. Optional: absent leaves the ring at 1. */
  getScale?: () => number | undefined
  /** Developer mode, resolved into the payload at open the same way `scale` is.
   *  Turns on the ring's backdrop tuning panel. Absent = off. */
  isDev?: () => boolean
  /** Live cursor in game CSS px; null = cursor outside the game window. */
  getGameCursor: () => { x: number; y: number } | null
  /** Live cursor in screen DIP px, captured at open as the warp-back target. */
  getScreenCursor: () => { x: number; y: number } | null
  /** The user is in the game or in a Scalpel window. Absent = yes. */
  isGameActive?: () => boolean
  warpTo: (dip: { x: number; y: number }) => void
  focusGame: () => void
  /** Fire after focus settles (real wiring: setTimeout 50ms; tests: sync). */
  defer: (fn: () => void) => void
  fire: {
    filter: () => void
    pricecheck: () => void
    appmacro: (action: string, presetId?: string) => void
    chat: (command: string, autoSubmit: boolean) => void
    cheatsheet: (categoryId?: string) => void
  }
  /** Registered tab icon (SVG markup or data URL) for a plugin, so plugin-backed
   *  slices can draw the plugin's own icon. Optional: absent in tests and in any
   *  wiring that predates the plugin tab registry. */
  getPluginIcon?: (pluginId: string) => string | undefined
  /** Grab the game pixels behind the menu as a small image, for the blurred
   *  backdrop. Called with the RAW open point and a half-extent in game CSS px.
   *  Optional, and allowed to resolve null or reject: the ring falls back to its
   *  plain tinted disc and the user is none the wiser. */
  captureBackdrop?: (center: { x: number; y: number }, half: number) => Promise<RadialBackdropResult>
}

/** Attach the plugin's own tab icon to a plugin-backed slice. Resolved at open
 *  time rather than stored: the registry changes with every install, uninstall
 *  and plugin reload. The prefix knowledge lives in the contract now, so main,
 *  the settings section and the icon defaulting all ask the same question. */
function withPluginIcon(slice: RadialSlice, getIcon?: (pluginId: string) => string | undefined): RadialSlice {
  if (!getIcon) return slice
  const pluginId = pluginIdFromAction(slice.action)
  if (!pluginId) return slice
  const iconSvg = getIcon(pluginId)
  return iconSvg ? { ...slice, iconSvg } : slice
}

let overlay: SecondaryOverlay | null = null
let deps: RadialMenuDeps | null = null
/** Screen-DIP point the cursor warps back to on fire (where the menu opened). */
let warpTarget: { x: number; y: number } | null = null
/** We moved the cursor to a ring that was pushed in from an edge, so closing
 *  without a pick has to put it back. */
let cursorMoved = false
/** Last open payload, served over RADIAL.PENDING to cover the first-open race
 *  (window created lazily on first show; the OPEN_EVENT send can land while
 *  the renderer is still loading). */
let lastPayload: RadialOpenPayload | null = null
/** The live open's backdrop answer - image or failure - kept for the same race
 *  and cleared on the same paths as lastPayload. It needs the fallback more than
 *  the payload does: the payload is sent the instant the menu opens, while this
 *  lands tens of milliseconds later, right in the middle of the lazy window's
 *  first load. Without it the first menu of a session drew a plain disc whenever
 *  the capture beat the renderer's first paint. */
let lastBackdrop: RadialBackdropEvent | null = null
/** Answers the plugin that opened the live menu. Null when the menu is the tools
 *  ring or the regex ring. */
let answerPlugin: ((pickedId: string | null) => void) | null = null
/** Reentrancy guard: closeRadialMenu hides, the hide fires the spec's
 *  onVisibilityChange, and that calls back in here. */
let closing = false
/** Monotonic open id. Only the backdrop needs it: that capture is async, so a
 *  fast toggle-toggle can land last menu's game pixels under this one. Never
 *  reset - it only ever has to be different from the previous value. */
let openSeq = 0

export function registerRadialMenuOverlay(d: RadialMenuDeps): SecondaryOverlay {
  deps = d
  if (overlay) return overlay
  overlay = registerSecondaryOverlay({
    id: 'radial-menu',
    htmlEntry: 'radial-menu.html',
    interaction: () => 'dialog',
    // Covers the whole game window (like the whiteboard) so the ring can be
    // drawn at any cursor position and any outside click lands on us.
    defaultAnchor: () => ({ fracX: 0, fracY: 0, fracW: 1, fracH: 1 }),
    repositionOnShow: true,
    // Every deliberate hide the windowing system performs on our behalf (the
    // Esc sweep, PoE exiting) must reach the renderer: hides are opacity-only,
    // so an untold renderer keeps a live, mouse-armed ring mounted.
    onVisibilityChange: (visible) => {
      if (!visible) closeRadialMenu()
    },
  })
  // Alt-tabbing out is the one hide that does NOT fire onVisibilityChange - it
  // records the window as restore-on-refocus instead. Closing here both tells
  // the renderer and (via hide()) clears that restore memory, so a menu the
  // user walked away from can never pop back interactive on return.
  registerOnPoeLeave(closeRadialMenu)
  return overlay
}

export function getRadialMenuOverlay(): SecondaryOverlay | null {
  return overlay
}

/** Narrow read: which menu, if any, is open. */
export function getPendingRadialPayload(): RadialOpenPayload | null {
  return lastPayload
}

/** What RADIAL.PENDING answers - both halves of the open in one snapshot, so a
 *  renderer that booted too late to hear either send can still catch up. */
export function getPendingRadialState(): RadialPendingState {
  return { payload: lastPayload, backdrop: lastBackdrop }
}

const generatorIcons: Record<string, string> = {
  maps: 'Compass',
  waystones: 'Diamond',
  vendor: 'ShoppingCart',
  flasks: 'Flask',
  items: 'Box',
  beasts: 'Skull',
  tablet: 'DataFile',
  relic: 'Trophy',
  custom: 'Formula',
}

interface RegexRing {
  presets: RegexPreset[]
  mode: RegexRadialMode
}

/** Retain stored order so saving a new preset doesn't move existing entries
 *  to another page. Resolve the actual text on selection through useSavedRegex,
 *  including the live league prices used for Beasts. */
function regexSlices({ presets, mode }: RegexRing): RadialSlice[] {
  return backfillPresetNames(presets)
    .presets.filter((p) => mode === 'all' || p.favorite)
    .filter((p) => p.regex?.trim() || (p.generator === 'beasts' && p.beast))
    .map((p) => ({
      id: `regex:${p.id}`,
      label: p.name?.trim() || `Preset ${p.id.slice(0, 6)}`,
      icon: generatorIcons[generatorOf(p)] ?? 'Search',
      color: p.color,
      action: { kind: 'appmacro', action: 'useSavedRegex', presetId: p.id },
    }))
}

export function toggleRadialMenu(regex?: RegexRing): void {
  if (!deps || !overlay) return
  if (overlay.isVisible()) {
    cancelRadialMenu()
    return
  }
  if (regex) {
    openRing(regexSlices(regex), regex.mode)
    return
  }
  const slices = deps.getSlices()
  const getIcon = deps.getPluginIcon
  if (slices.length) openRing(slices.map((s) => withPluginIcon(s, getIcon)))
}

/** Items come from plugin code, so only well-formed ones reach the ring. */
function pluginSlices(pluginId: string, items: unknown): RadialSlice[] {
  if (!Array.isArray(items)) return []
  const seen = new Set<string>()
  const slices: RadialSlice[] = []
  for (const item of items) {
    if (slices.length === RADIAL_MAX_SLICES) break
    if (typeof item?.id !== 'string' || !item.id || typeof item.label !== 'string' || seen.has(item.id)) continue
    seen.add(item.id)
    slices.push({
      id: item.id,
      label: item.label,
      icon: RADIAL_PLUGIN_ICON,
      iconSvg: typeof item.icon === 'string' && item.icon ? item.icon : undefined,
      action: { kind: 'appmacro', action: `plugin:${pluginId}` },
    })
  }
  // One item can stand under the plugin's own icon. Several would all look the
  // same, so they get their initials instead.
  const bare = slices.filter((s) => !s.iconSvg)
  if (bare.length === 1) bare[0].iconSvg = deps?.getPluginIcon?.(pluginId)
  else for (const s of bare) s.initial = true
  return slices
}

/** Open the menu with a plugin's own items and resolve with the picked id, or
 *  null when nothing was picked. Toggles like the other two rings. */
export function openPluginRadialMenu(pluginId: string, items: unknown): Promise<string | null> {
  if (!deps || !overlay) return Promise.resolve(null)
  if (overlay.isVisible()) {
    cancelRadialMenu()
    return Promise.resolve(null)
  }
  // A plugin can call this from a timer or after a slow request, when the user
  // may be in another app. Opening would take the focus and capture its pixels.
  if (deps.isGameActive?.() === false) return Promise.resolve(null)
  const slices = pluginSlices(pluginId, items)
  if (!slices.length || !openRing(slices)) return Promise.resolve(null)
  return new Promise((resolve) => {
    answerPlugin = resolve
  })
}

/** Show the menu at the cursor. False when the cursor is outside the game. */
function openRing(slices: RadialSlice[], regexMode?: RegexRadialMode): boolean {
  if (!deps || !overlay) return false
  const center = deps.getGameCursor()
  if (!center) return false
  warpTarget = deps.getScreenCursor()
  if (!warpTarget) return false
  // The last menu can still be waiting for its pick here, because a window that
  // is loading does not count as visible. Its plugin must not get this one's.
  answerPlugin?.(null)
  answerPlugin = null
  const nonce = ++openSeq
  // Belt and braces with the close path: the previous menu's answer is game
  // pixels from wherever the cursor used to be, and it must never be served to
  // this open's pending pull.
  lastBackdrop = null
  cursorMoved = false
  lastPayload = {
    center,
    slices,
    regexMode,
    scale: clampRadialScale(deps.getScale?.()),
    nonce,
    dev: deps.isDev?.() === true,
  }
  overlay.show()
  overlay.send(IPC_CHANNELS.RADIAL.OPEN_EVENT, lastPayload)
  if (slices.length) requestBackdrop(center, nonce, regexMode ? REGEX_RADIAL_BACKDROP_HALF_PX : RADIAL_BACKDROP_HALF_PX)
  return true
}

/** Kick off the backdrop grab and forget about it. Deliberately NOT awaited by
 *  the open: a screen capture costs tens of milliseconds and the ring has to be
 *  under the cursor the instant the hotkey lands, so the image catches up a
 *  frame or two later and fades in.
 *
 *  Content protection is the reason this is not a one-liner. The grab is of the
 *  whole SCREEN, and by the time it runs this overlay has been shown and has
 *  painted its own tinted disc right where the crop is centred - so the capture
 *  came back containing the menu, and the renderer then laid a second tint over
 *  the first. Compounded that is ~0.8 panel coverage under the disc, which is
 *  what made the backdrop read as flat grey in game.
 *
 *  A content-protected window is excluded from screen capture (on Windows via
 *  WDA_EXCLUDEFROMCAPTURE, so the capture sees the game *behind* us rather than
 *  a hole), which means the fix does not depend on winning a race with our own
 *  paint. Held for exactly as long as the grab and released in a finally, so a
 *  capture that throws cannot leave the window permanently unrecordable - and
 *  the window is only unrecordable for the ~100ms the grab takes, which no
 *  stream capture will resolve as anything. */
function requestBackdrop(center: { x: number; y: number }, nonce: number, half: number): void {
  const capture = deps?.captureBackdrop
  if (!capture) return
  // Non-null in practice - the caller shows the overlay first, and show()
  // creates the window - but a null here just means "no protection available",
  // which is the pre-existing behaviour rather than a reason to skip the grab.
  const win = overlay?.getWindow() ?? null
  const protect = (on: boolean): void => {
    try {
      win?.setContentProtection(on)
    } catch {
      // Not supported everywhere; a captured menu is a cosmetic problem.
    }
  }
  protect(true)
  void capture(center, half)
    .then((res) => {
      // Two ways to go stale, and both matter: a newer open (nonce moved on)
      // and a close (lastPayload cleared). Painting the previous menu's game
      // pixels under this one would be worse than showing no backdrop at all.
      if (!res || nonce !== openSeq || lastPayload === null) return
      // A failure goes down the same channel rather than being swallowed: the
      // ring ignores it, but the developer panel can name the gate that closed
      // instead of leaving every cause looking like "capture: none".
      const event: RadialBackdropEvent = { ...res, nonce }
      // Stored as well as sent, because the send has no queue and this lands
      // during the lazy window's first load. See lastBackdrop.
      lastBackdrop = event
      overlay?.send(IPC_CHANNELS.RADIAL.BACKDROP_EVENT, event)
    })
    .catch(() => {
      // Best-effort by design; the plain disc is the fallback.
    })
    .finally(() => protect(false))
}

/** The single close path: drop the open state, unmount the renderer's view,
 *  hide. Idempotent and safe to call from anywhere, including from inside the
 *  hide it performs. */
function closeRadialMenu(): void {
  if (closing) return
  const wasOpen = lastPayload !== null || warpTarget !== null
  // Not after an alt-tab: the cursor belongs to the other app by then.
  if (cursorMoved && warpTarget && deps?.isGameActive?.() !== false) deps?.warpTo(warpTarget)
  cursorMoved = false
  const answer = answerPlugin
  answerPlugin = null
  answer?.(null)
  closing = true
  try {
    lastPayload = null
    lastBackdrop = null
    warpTarget = null
    // webContents.send lands even while the window is opacity-hidden, which is
    // exactly why the renderer has to be told at all.
    if (wasOpen) overlay?.send(IPC_CHANNELS.RADIAL.CLOSE_EVENT)
    overlay?.hide()
  } finally {
    closing = false
  }
}

/** Only the renderer knows where the ring ended up, so it reports how far that
 *  is from the open point. */
export function recenterRadialCursor(nonce: number, offset: { x: number; y: number }): void {
  if (!deps || !warpTarget || lastPayload?.nonce !== nonce) return
  const x = Math.round(warpTarget.x + offset?.x)
  const y = Math.round(warpTarget.y + offset?.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  cursorMoved = true
  deps.warpTo({ x, y })
}

export function cancelRadialMenu(): void {
  closeRadialMenu()
}

export function fireRadialSlice(sliceId: string): void {
  if (!deps || !overlay) return
  // The generated rings have no entry in settings. Only accept an id offered
  // by this open, even if the filter or the preset order has changed.
  const generated = lastPayload?.regexMode || answerPlugin
  const slices = (generated ? lastPayload?.slices : deps.getSlices()) ?? []
  const slice = slices.find((s) => s.id === sliceId)
  // Read before the close clears it. Clearing on fire is deliberate: the warp
  // point belongs to one open, so a stray second fire can't yank the cursor
  // back to where a menu stood minutes ago.
  const target = warpTarget
  // A pick warps back below, once the game has focus.
  if (slice) cursorMoved = false
  // Taken before the close, which would answer the plugin with null.
  const answer = slice ? answerPlugin : null
  if (answer) answerPlugin = null
  closeRadialMenu()
  if (!slice) return
  deps.focusGame()
  if (target) deps.warpTo(target)
  const d = deps
  const action = slice.action
  d.defer(() => {
    if (answer) {
      answer(slice.id)
      return
    }
    switch (action.kind) {
      case 'filter':
        d.fire.filter()
        break
      case 'pricecheck':
        d.fire.pricecheck()
        break
      case 'appmacro':
        d.fire.appmacro(action.action, action.presetId)
        break
      case 'chat':
        d.fire.chat(action.command, action.autoSubmit)
        break
      case 'cheatsheet':
        d.fire.cheatsheet(action.categoryId)
        break
    }
  })
}
