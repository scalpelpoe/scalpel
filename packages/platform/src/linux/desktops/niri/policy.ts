export interface NiriWindow {
  title: string
  workspaceId: number
  isFocused: boolean
  /** Logical size of the window, in niri's own pixels. */
  size: { width: number; height: number }
}

export interface NiriWorkspace {
  id: number
  output: string
}

export interface NiriOutput {
  name: string
  logical: { x: number; y: number; width: number; height: number; scale: number }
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

export function parseNiriWindow(raw: unknown): NiriWindow | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const workspaceId = num(o.workspace_id)
  const layout = (o.layout ?? {}) as Record<string, unknown>
  const size = pair(layout.window_size)
  if (workspaceId === null || !size) return null
  return {
    title: typeof o.title === 'string' ? o.title : '',
    workspaceId,
    isFocused: o.is_focused === true,
    size: { width: size[0], height: size[1] },
  }
}

export function parseNiriWorkspace(raw: unknown): NiriWorkspace | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = num(o.id)
  if (id === null || typeof o.output !== 'string') return null
  return { id, output: o.output }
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
  if (x === null || y === null || width === null || height === null || scale === null || scale <= 0) return null
  return {
    name: typeof o.name === 'string' ? o.name : '',
    logical: { x, y, width, height, scale },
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
