export interface OverlayAnchor {
  fracX: number
  fracY: number
  fracW: number
  fracH: number
}

export interface CheatSheet {
  id: string
  label?: string
  ext: string
  areaCodes?: string[]
}

export interface CheatSheetCategory {
  id: string
  name: string
  hotkey: string
  sheets: CheatSheet[]
  prefabSlug?: string
}

export interface CheatSheetsSettings {
  globalHotkey: string
  categories: CheatSheetCategory[]
  windowAnchor?: OverlayAnchor
  pinned?: boolean
  pinnedAnchor?: OverlayAnchor
}

/** Geometry the overlay renderer lays out against. `gameWidth`/`gameHeight`
 *  describe the game window; `originX`/`originY` say where the overlay window
 *  starts inside it, so the renderer can keep positioning in game coordinates
 *  even when the window only covers the column it draws. They are only sent
 *  where the overlay window can be smaller than the game (Hyprland). */
export interface OverlayGameBounds {
  gameWidth: number
  gameHeight: number
  sidebarWidth: number
  originX?: number
  originY?: number
}

/** Rectangle the renderer asks the main process to size the window to, in DIP
 *  relative to the game's top-left -- the union of everything it draws. */
export interface OverlayViewportRequest {
  x: number
  y: number
  width: number
  height: number
}
