import { isOwnOverlayTitle } from '../overlay-identity'

/** A window as niri's IPC reports it.
 *
 *  Every position in `layout` is relative: niri lays windows out in columns
 *  that scroll horizontally, so the IPC says where a window sits inside the
 *  scrolling layout and the workspace view, never where it sits on screen.
 *  Only the size is absolute. */
export interface NiriWindow {
  id: number
  title: string
  appId: string
  pid: number
  workspaceId: number
  isFocused: boolean
  isFloating: boolean
  /** Logical size of the window, in niri's own pixels. */
  size: { width: number; height: number }
}

export interface NiriWorkspace {
  id: number
  output: string
  /** The workspace is the one shown on its output. */
  isActive: boolean
  /** The workspace holds the keyboard focus. */
  isFocused: boolean
  activeWindowId: number | null
}

export interface NiriOutput {
  name: string
  logical: { x: number; y: number; width: number; height: number; scale: number }
  /** The output's own pixels, which a screen grab takes. */
  physical: { x: number; y: number; width: number; height: number }
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function pair(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null
  const x = num(value[0])
  const y = num(value[1])
  return x === null || y === null ? null : [x, y]
}

function rect(value: unknown): { x: number; y: number; width: number; height: number } | null {
  if (!value || typeof value !== 'object') return null
  const o = value as Record<string, unknown>
  const x = num(o.x)
  const y = num(o.y)
  const width = num(o.width)
  const height = num(o.height)
  if (x === null || y === null || width === null || height === null) return null
  return { x, y, width, height }
}

export function parseNiriWindow(raw: unknown): NiriWindow | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = num(o.id)
  const pid = num(o.pid)
  const workspaceId = num(o.workspace_id)
  const layout = (o.layout ?? {}) as Record<string, unknown>
  const size = pair(layout.window_size)
  if (id === null || pid === null || workspaceId === null || !size) return null
  return {
    id,
    title: typeof o.title === 'string' ? o.title : '',
    appId: typeof o.app_id === 'string' ? o.app_id : '',
    pid,
    workspaceId,
    isFocused: o.is_focused === true,
    isFloating: o.is_floating === true,
    size: { width: size[0], height: size[1] },
  }
}

export function parseNiriWorkspace(raw: unknown): NiriWorkspace | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = num(o.id)
  if (id === null) return null
  return {
    id,
    output: typeof o.output === 'string' ? o.output : '',
    isActive: o.is_active === true,
    isFocused: o.is_focused === true,
    activeWindowId: num(o.active_window_id),
  }
}

export function parseNiriOutput(raw: unknown): NiriOutput | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const logical = (o.logical ?? {}) as Record<string, unknown>
  const x = num(logical.x)
  const y = num(logical.y)
  const width = num(logical.width)
  const height = num(logical.height)
  const scale = num(logical.scale)
  if (x === null || y === null || width === null || height === null || scale === null) return null
  // The compositor reports the output's own pixels; without them the logical
  // rectangle scaled by the output's scale is the same thing.
  const physical = rect(o.physical) ?? {
    x: Math.round(x * scale),
    y: Math.round(y * scale),
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  }
  return {
    name: typeof o.name === 'string' ? o.name : '',
    logical: { x, y, width, height, scale },
    physical,
  }
}

/** Exact title wins, so PoE1's "Path of Exile" never grabs PoE2's "Path of
 *  Exile 2"; the prefix fallback only matches trailing whitespace. */
export function matchNiriWindow(windows: NiriWindow[], title: string): NiriWindow | null {
  const exact = windows.find((w) => w.title === title)
  if (exact) return exact
  const prefix = windows.find((w) => w.title.startsWith(title) && w.title.slice(title.length).trim() === '')
  return prefix ?? null
}

/** True when the focused window is the game, or Scalpel's own window that
 *  holds the focus while the game is the active context.
 *
 *  Our own windows are recognised by their title, not by their pid: under
 *  niri every X11 client reports the XWayland host's pid, so a pid check
 *  cannot tell our windows from the game's or from another application's. */
export function isNiriGameContext(focused: NiriWindow | null, game: NiriWindow): boolean {
  if (!focused) return false
  if (focused.id === game.id) return true
  return isOwnOverlayTitle(focused.title) && focused.workspaceId === game.workspaceId
}
