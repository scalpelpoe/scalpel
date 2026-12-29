import type { WebContents } from 'electron'
import type { RegexPreset } from '@shared/types'
import {
  ALL_REGEX_REMOTE_KEYS,
  generatorOf,
  REGEX_REMOTE_GENERATORS,
  regexRemotePadId,
} from '@shared/regex-remote-generators'
import type { PanelState } from '@shared/panel-state'
import { POE_SIDEBAR_RATIO } from '@shared/poe-geometry'
import {
  getOverlayAnchor,
  registerSecondaryOverlay,
  type OverlayAnchor,
  type Rect,
  type SecondaryOverlay,
} from './windowing'

export interface RegexRemoteApplyDeps {
  /** Presets for the currently active game (caller picks the poe1/poe2 store). */
  getPresets: () => RegexPreset[]
  /** Hand OS focus back to the PoE window before keystrokes are synthesized. */
  focusGame: () => void
  /** Paste the regex into PoE's search (hardened Ctrl+F / Ctrl+V injector). */
  paste: (regex: string) => void
  /** Defer the paste until after focus settles. Real wiring uses setTimeout;
   *  tests pass a synchronous implementation. */
  defer: (fn: () => void) => void
  /** Resolve what this preset should paste. Beasts presets re-derive against
   *  live prices; everything else returns preset.regex unchanged. Optional so
   *  callers that never see a Beasts preset can omit it. */
  resolveRegex?: (preset: RegexPreset) => string | undefined
}

// ---- Overlay registration ---------------------------------------------------

// The pad docks into the bottom-left corner: left edge flush with the stash
// tab sidebar (see leftDockFracX), bottom edge just above the in-game XP bar.
// XP_BAR_TOP_FRAC is the XP bar's top as a fraction of screen height (tunable
// by eye); stash pads' bottom edges sit there and extend upward.
const XP_BAR_TOP_FRAC = 0.95

/** Horizontal dock position (fraction of PoE window width) matching the left
 *  mount of the main Scalpel panel: its left edge sits at the right edge of
 *  PoE's left sidebar, whose width is `gameHeight * POE_SIDEBAR_RATIO`. Derived
 *  from PoE's bounds so it tracks the mount across aspect ratios. Falls back to
 *  a 16:9 estimate when PoE isn't attached (bounds unavailable). */
export function leftDockFracX(tb: { width: number; height: number } | null | undefined): number {
  if (!tb || tb.width <= 0 || tb.height <= 0) return POE_SIDEBAR_RATIO / (16 / 9)
  return (tb.height * POE_SIDEBAR_RATIO) / tb.width
}

/** Snap target that pins the pad's BOTTOM-LEFT corner: left edge at the dock X,
 *  bottom edge at the dock's bottom (just above the XP bar). Resizing the pad
 *  grows it upward instead of drifting the bottom. `defaultRect` is the dock's
 *  full DIP rect; `cur` is the window's current size. */
export function bottomLeftSnapTarget(defaultRect: Rect, cur: Rect): Rect {
  return {
    x: defaultRect.x,
    y: defaultRect.y + defaultRect.height - cur.height,
    width: cur.width,
    height: cur.height,
  }
}

// Vendor dock: the pad sits in the upper-right area beside PoE's Buy/Sell modal
// (which is wider than the stash sidebar). Unlike the stash dock it is NOT
// pinned to the XP bar - it sits higher so it doesn't cover the vendor search
// box / flasks. Both fractions of the PoE window; tuned by eye for 16:9 -
// adjust in-game.
const VENDOR_DOCK_FRAC_X = 0.505
const VENDOR_DOCK_FRAC_Y = 0.4

// ---- Per-category pads ------------------------------------------------------

/** Pad width as a fraction of the PoE window. */
const PAD_FRAC_W = 0.09
/** Highest a stack may reach, as a fraction of the PoE window height. */
const PAD_TOP_FRAC = 0.02
/** Vertical gap between stacked pads, as a fraction of the PoE window height. */
const PAD_GAP_FRAC_H = 0.006
const PAD_MAX_FRAC_H = 0.6
const PAD_FALLBACK_FRAC_H = 0.4

export type DockContext = 'stash' | 'vendor'

function dockContext(panel: PanelState): DockContext {
  return panel.leftPanelOpen ? 'stash' : 'vendor'
}

const sumHeights = (hs: number[]): number => hs.reduce((sum, h) => sum + h, 0) + PAD_GAP_FRAC_H * (hs.length - 1)

/** Split a stack into columns no taller than the usable height, filling each
 *  before starting the next. */
function packColumns(heights: number[]): number[][] {
  const columns: number[][] = [[]]
  for (const h of heights) {
    const col = columns[columns.length - 1]
    if (col.length > 0 && sumHeights([...col, h]) > XP_BAR_TOP_FRAC - PAD_TOP_FRAC) columns.push([h])
    else col.push(h)
  }
  return columns
}

/** Default anchor for the pad at `index` in a stack of pads whose heights
 *  (fractions of the game height) are `heights`, in game order top to bottom.
 *  Stash stacks are bottom-pinned just above the XP bar and grow upward; vendor
 *  stacks hang down from the vendor dock, starting higher when they'd otherwise
 *  run past the XP bar. A stack taller than the screen wraps into columns to the
 *  right, shifted left as needed to stay clear of the inventory panel. */
export function padSlotAnchor(
  ctx: DockContext,
  tb: { width: number; height: number } | null | undefined,
  heights: number[],
  index: number,
): OverlayAnchor {
  const columns = packColumns(heights)
  let colIndex = 0
  let row = index
  while (row >= columns[colIndex].length) row -= columns[colIndex++].length
  const column = columns[colIndex]

  const sidebar = leftDockFracX(tb)
  // Same on-screen gap as between rows, converted from height to width.
  const colStep = PAD_FRAC_W + (PAD_GAP_FRAC_H * sidebar) / POE_SIDEBAR_RATIO
  const groupW = colStep * (columns.length - 1) + PAD_FRAC_W
  let left = ctx === 'stash' ? sidebar : VENDOR_DOCK_FRAC_X
  if (columns.length > 1) {
    left = Math.max(sidebar, Math.min(left, 1 - sidebar - groupW))
    // Too many columns to fit between the side panels: staying on screen wins.
    left = Math.max(0, Math.min(left, 1 - groupW))
  }

  // Vendor columns share the tallest one's top so the group reads as a grid.
  const top =
    ctx === 'stash'
      ? XP_BAR_TOP_FRAC - sumHeights(column)
      : Math.min(VENDOR_DOCK_FRAC_Y, XP_BAR_TOP_FRAC - Math.max(...columns.map(sumHeights)))
  return {
    fracX: left + colIndex * colStep,
    fracY: top + column.slice(0, row).reduce((sum, h) => sum + h + PAD_GAP_FRAC_H, 0),
    fracW: PAD_FRAC_W,
    fracH: heights[index],
  }
}

/** Resize an anchor to `fracH` keeping the edge nearest the screen edge fixed:
 *  bottom when its centre is in the lower half, otherwise top. */
export function fitAnchorHeight(a: OverlayAnchor, fracH: number): OverlayAnchor {
  const keepBottom = a.fracY + a.fracH / 2 > 0.5
  return { ...a, fracY: keepBottom ? a.fracY + a.fracH - fracH : a.fracY, fracH }
}

export function resolvePadAnchor(
  stored: OverlayAnchor | undefined,
  slotDefault: OverlayAnchor,
  fracH: number,
): OverlayAnchor {
  return stored ? fitAnchorHeight(stored, fracH) : slotDefault
}

/** Generator keys (in game order) that have at least one preset; the first key
 *  alone when there are none, so the toggle always shows something. */
export function padsToShow(presets: RegexPreset[], version: 1 | 2): string[] {
  const used = new Set(presets.map(generatorOf))
  const keys = REGEX_REMOTE_GENERATORS[version].map((g) => g.key)
  const shown = keys.filter((k) => used.has(k))
  return shown.length > 0 ? shown : [keys[0]]
}

/** What the presets listener should do to keep visible pads in step with a new
 *  `wanted` list. Only a category that just GAINED its first preset (in `wanted`
 *  but not `prev`) is shown, so a pad the user closed is never re-shown by an
 *  unrelated preset write. Visible pads that left `wanted` are hidden; kept
 *  ones reflow whenever the list changed, since every stacked pad's default
 *  position depends on the pads around it. */
export function planPadSync(
  prev: string[],
  wanted: string[],
  visible: string[],
): { hide: string[]; reflow: string[]; show: string[] } {
  return {
    hide: visible.filter((k) => !wanted.includes(k)),
    reflow: prev.join('|') === wanted.join('|') ? [] : visible.filter((k) => wanted.includes(k)),
    show: wanted.filter((k) => !prev.includes(k) && !visible.includes(k)),
  }
}

/** True when `anchor` sits on the slot default (within `eps` of the fractions),
 *  i.e. the user snapped the pad back rather than moved it somewhere new. */
export function isAtSlotDefault(anchor: OverlayAnchor, slotDefault: OverlayAnchor, eps = 0.005): boolean {
  return Math.abs(anchor.fracX - slotDefault.fracX) <= eps && Math.abs(anchor.fracY - slotDefault.fracY) <= eps
}

export function toggleAction(visibleKeys: string[], wantedKeys: string[]): 'hide-all' | 'show-missing' {
  const visible = new Set(visibleKeys)
  return wantedKeys.every((k) => visible.has(k)) ? 'hide-all' : 'show-missing'
}

export function anchorStoreKey(version: 1 | 2, key: string): string {
  return `poe${version}:${key}`
}

/** Content height in DIP -> fraction of the game window height, capped. */
export function contentFracH(px: number, gameHeightDip: number | undefined): number {
  if (!gameHeightDip || gameHeightDip <= 0) return PAD_FALLBACK_FRAC_H
  return Math.min(PAD_MAX_FRAC_H, px / gameHeightDip)
}

const pads = new Map<string, SecondaryOverlay>()
const padIdToKey = new Map<string, string>()
const contentPx = new Map<string, number>()
/** Game height in DIP as measured from each pad's own window (see setPadContentHeight). */
const measuredGameHeight = new Map<string, number>()
let shownSlots: string[] = []
let presetsListener: (() => void) | null = null
let notifyRepositioned: (key: string) => void = () => {}

/** Game height in DIP derived from a pad's live window bounds and anchor
 *  fraction; undefined while the window or anchor is missing. */
function liveGameHeightDip(key: string): number | undefined {
  const win = pads.get(key)?.getWindow()
  const anchor = getOverlayAnchor(regexRemotePadId(key))
  if (!win || win.isDestroyed() || !anchor || anchor.fracH <= 0) return undefined
  return win.getBounds().height / anchor.fracH
}

export function registerRegexRemotePads(opts: {
  getTargetBounds: () => { width: number; height: number } | null | undefined
  getPanelState: () => PanelState
  getVersion: () => 1 | 2
  getStoredAnchor: (storeKey: string) => OverlayAnchor | undefined
  /** `atDefault`: the new anchor equals the pad's current slot default. */
  onAnchorChanged: (key: string, anchor: OverlayAnchor, atDefault: boolean) => void
  /** A pad was re-placed by a height change or its first show, which can move
   *  it between columns and so on or off the stash edge. */
  onRepositioned: (key: string) => void
}): void {
  notifyRepositioned = opts.onRepositioned
  const fracHFor = (key: string): number => {
    const px = contentPx.get(key)
    if (px === undefined) return PAD_FALLBACK_FRAC_H
    // Never divide by getTargetBounds: it may be physical px while content px are DIP.
    return contentFracH(px, liveGameHeightDip(key) ?? measuredGameHeight.get(key))
  }
  // A pad the user moved still reserves its place in the stack, so unmoved
  // neighbours don't jump when one is dragged away.
  const slotDefault = (key: string): OverlayAnchor => {
    const stack = shownSlots.includes(key) ? shownSlots : [...shownSlots, key]
    return padSlotAnchor(
      dockContext(opts.getPanelState()),
      opts.getTargetBounds(),
      stack.map(fracHFor),
      stack.indexOf(key),
    )
  }
  for (const key of ALL_REGEX_REMOTE_KEYS) {
    if (pads.has(key)) continue
    const id = regexRemotePadId(key)
    padIdToKey.set(id, key)
    pads.set(
      key,
      registerSecondaryOverlay({
        id,
        htmlEntry: `regex-remote.html?generator=${key}`,
        escGroup: 'regex-remote',
        pointerOnly: true,
        repositionOnShow: true,
        onFirstShow: () => opts.onRepositioned(key),
        defaultAnchor: () => slotDefault(key),
        storedAnchor: () => {
          const stored = opts.getStoredAnchor(anchorStoreKey(opts.getVersion(), key))
          return stored ? resolvePadAnchor(stored, slotDefault(key), fracHFor(key)) : undefined
        },
        snapTarget: (defaultRect, cur) =>
          dockContext(opts.getPanelState()) === 'stash'
            ? bottomLeftSnapTarget(defaultRect, cur)
            : { x: defaultRect.x, y: defaultRect.y, width: cur.width, height: cur.height },
        onAnchorChanged: (anchor) => opts.onAnchorChanged(key, anchor, isAtSlotDefault(anchor, slotDefault(key))),
      }),
    )
  }
}

export function getRegexRemotePad(key: string): SecondaryOverlay | null {
  return pads.get(key) ?? null
}

export function visiblePadKeys(): string[] {
  return ALL_REGEX_REMOTE_KEYS.filter((k) => pads.get(k)?.isVisible())
}

/** Hide every pad (game switch). Uses the overlay hide(), which also clears
 *  wasVisibleBeforeFocusLoss so a PoE refocus doesn't bring them back. */
export function hideAllRegexRemotePads(): void {
  for (const pad of pads.values()) pad.hide()
}

/** Slot order for default placement: index in `keys`. */
export function setPadSlots(keys: string[]): void {
  shownSlots = [...keys]
}

/** Record a pad's rendered content height (renderer px == DIP) and refit it.
 *  The game height in DIP is derived from the pad's own window bounds and
 *  anchor fraction so no extra display math is needed here. Every visible pad
 *  is refit, not just this one: stacked defaults depend on neighbours' heights.
 *  Refits are programmatic and don't change content, so this can't loop. */
export function setPadContentHeight(key: string, px: number): void {
  if (contentPx.get(key) === px) return
  contentPx.set(key, px)
  if (!pads.has(key)) return
  const gameHeightDip = liveGameHeightDip(key)
  if (gameHeightDip) measuredGameHeight.set(key, gameHeightDip)
  for (const k of new Set([...visiblePadKeys(), key])) {
    pads.get(k)?.reapplyAnchor()
    notifyRepositioned(k)
  }
}

export function padKeyForWebContents(wc: WebContents): string | null {
  for (const [key, pad] of pads) {
    const win = pad.getWindow()
    if (win && !win.isDestroyed() && win.webContents === wc) return key
  }
  return null
}

export function setRegexPresetsListener(cb: () => void): void {
  presetsListener = cb
}

export function notifyRegexPresetsWritten(): void {
  presetsListener?.()
}

/** Resolve a preset by id for the active game and apply its regex to PoE's
 *  search. Refocuses PoE first because a click on the pad window steals OS
 *  focus, which would otherwise send the synthetic Ctrl+F / Ctrl+V to the pad.
 *  No-ops on an unknown id or a preset with no regex. */
export function applyRegexPreset(presetId: string, deps: RegexRemoteApplyDeps): void {
  const preset = deps.getPresets().find((p) => p.id === presetId)
  if (!preset) return
  const regex = deps.resolveRegex?.(preset) ?? preset.regex
  if (!regex) return
  deps.focusGame()
  deps.defer(() => deps.paste(regex))
}
