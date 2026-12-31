import type { AppSettings, PriceHover } from '@shared/types'

export type PanelSize = NonNullable<AppSettings['overlaySize']>
export type GameBounds = { gameWidth: number; gameHeight: number; sidebarWidth: number }
export type Side = 'left' | 'right'
/** How much further in than the keyboard UI's side panels to dock, in pixels on a 1440p screen. */
export type DockInset = NonNullable<AppSettings['poe2DockInset']>

export const PANEL_TOP = 8
export const SISTER_WIDTH = 130
const SISTER_GAP = 6
const DEFAULT_WIDTH = 540
const MIN_WIDTH = 440
const MIN_HEIGHT = 300
/** Upward drift, in screen pixels, that a corner drag on a short view ignores. */
const CORNER_DRIFT = 16

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n))

/** Whether `hover` was read while the game window had its current size.
 *  Electron rounds a window's DIP size up and the overlay's bounds are rounded to the nearest
 *  pixel, so at fractional scaling the same window can measure one pixel apart. */
export function isCurrentHover(hover: PriceHover, game: GameBounds): boolean {
  return Math.abs(hover.width - game.gameWidth) <= 1 && Math.abs(hover.height - game.gameHeight) <= 1
}

/** Pointer coordinates and mount positions are in the game's CSS pixels.
 * Only panel dimensions are stored in unzoomed units. A temporary fit on a
 * smaller monitor must never overwrite the player's preferred dimensions. */
export function panelLayout(
  game: GameBounds,
  side: Side,
  size: PanelSize,
  scale: number,
  fontScale: number,
  offset: { x: number; y: number },
  hasSister = false,
  dockInset: DockInset = {},
) {
  const gameWidth = Math.max(1, game.gameWidth)
  const availableHeight = Math.max(1, game.gameHeight - PANEL_TOP * 2 - 23)
  const fitWidth = hasSister ? (gameWidth - SISTER_GAP) / (MIN_WIDTH + SISTER_WIDTH) : gameWidth / MIN_WIDTH
  const zoom = Math.min(
    Number.isFinite(scale) && scale > 0 ? scale : 1,
    Math.max(1 / MIN_WIDTH, fitWidth),
    availableHeight / MIN_HEIGHT,
  )
  const sisterSpace = hasSister ? SISTER_WIDTH * zoom + SISTER_GAP : 0
  const maxInset = Math.max(0, gameWidth - MIN_WIDTH * zoom - sisterSpace)
  const edge = (s: Side): number => {
    const extra = dockInset[s] ?? 0
    const shift = Number.isFinite(extra) ? Math.round((extra * game.gameHeight) / 1440) : 0
    return clamp(game.sidebarWidth - 1 + shift, 0, maxInset)
  }
  const leftEdge = edge('left')
  const rightEdge = edge('right')
  const sidebar = side === 'left' ? leftEdge : rightEdge
  const sideOffset = side === 'left' ? offset.x : -offset.x
  const inset = clamp(sidebar + sideOffset, 0, maxInset)
  const maxOffsetY = Math.max(0, availableHeight - MIN_HEIGHT * zoom)
  const dy = clamp(offset.y, 0, maxOffsetY)
  const maxWidth = Math.max(MIN_WIDTH, Math.floor((gameWidth - inset - sisterSpace) / zoom))
  const fitHeight = Math.max(MIN_HEIGHT, Math.floor((availableHeight - dy) / zoom))
  // Keep a similar reading measure at larger text sizes. A dragged width
  // stays stable when the player changes font size.
  const textScale = Number.isFinite(fontScale) ? Math.max(1, fontScale) : 1
  const autoWidth = Math.round(DEFAULT_WIDTH * textScale ** 0.6)
  const width = clamp(size.width ?? autoWidth, MIN_WIDTH, maxWidth)
  // A dragged height is a limit: short views still shrink to their content.
  const maxHeight = clamp(size.height ?? fitHeight, MIN_HEIGHT, fitHeight)
  const visualWidth = width * zoom
  // Keep the floating offset relative to the sidebar even when a large
  // panel would have to shrink to dock again.
  const basePanelLeft = side === 'left' ? sidebar : gameWidth - sidebar - visualWidth
  const dx = side === 'left' ? inset - sidebar : sidebar - inset
  // Drag limits keep the panel and its sister on screen at their current width.
  const minOffsetX = (side === 'right' ? sisterSpace : 0) - basePanelLeft
  const maxOffsetX = gameWidth - basePanelLeft - visualWidth - (side === 'left' ? sisterSpace : 0)
  // The width the panel takes once docked. The sides can differ in how much room they leave.
  const mountWidth = (dockEdge: number): number => {
    const room = Math.max(MIN_WIDTH, Math.floor((gameWidth - dockEdge - sisterSpace) / zoom))
    return clamp(size.width ?? autoWidth, MIN_WIDTH, room) * zoom
  }
  const leftMountWidth = mountWidth(leftEdge)
  const rightMountWidth = mountWidth(rightEdge)
  const leftMountX = leftEdge
  const rightMountX = gameWidth - rightEdge - rightMountWidth
  // The sister scales towards the main panel from its far edge.
  const sisterLeft =
    side === 'left'
      ? basePanelLeft + visualWidth + SISTER_GAP + SISTER_WIDTH * (zoom - 1)
      : basePanelLeft - SISTER_GAP - SISTER_WIDTH * zoom
  return {
    width,
    zoom,
    visualWidth,
    basePanelLeft,
    leftMountX,
    rightMountX,
    leftMountWidth,
    rightMountWidth,
    sisterLeft,
    minOffsetX,
    maxOffsetX,
    maxOffsetY,
    offset: { x: dx, y: dy },
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    maxWidth,
    maxHeight,
    fitHeight,
  }
}

export type PanelLayout = ReturnType<typeof panelLayout>

export function resizePanel(
  size: PanelSize,
  layout: PanelLayout,
  side: Side,
  startHeight: number,
  dx: number,
  dy: number,
): PanelSize {
  const next = { ...size }
  if (dx) {
    const width = layout.width + (side === 'left' ? dx : -dx) / layout.zoom
    next.width = clamp(Math.round(width), layout.minWidth, layout.maxWidth)
  }
  if (dy) {
    const height = clamp(Math.round((startHeight + dy) / layout.zoom), layout.minHeight, layout.fitHeight)
    // The panel may be showing less than its limit. Dragging it taller must not
    // lower that limit for longer views, and neither must the small upward drift
    // of a corner drag that is meant to change the width.
    const short = Math.round(startHeight / layout.zoom) < layout.maxHeight
    const drift = short && dx !== 0 && dy > -CORNER_DRIFT
    if ((dy < 0 && !drift) || height > layout.maxHeight) next.height = height
  }
  return next
}
