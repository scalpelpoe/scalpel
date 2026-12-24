// Ported from PoB Redux (https://github.com/juddisjudd/pob-redux), MIT; see LICENSE-pob-redux.txt.
// Cut down to PoE2 and to drawing a finished character.

export type NodeKind = 'normal' | 'notable' | 'keystone' | 'socket' | 'classStart' | 'ascStart' | 'onlyImage'

export interface NodeOverlay {
  alloc: string
  path: string
  unalloc: string
}

/** What an ascendancy or class swaps on a switchable node. */
interface NodeSwitch {
  name?: string
  icon?: string
  stats?: string[]
  ascendancyName?: string
  nodeOverlay?: NodeOverlay
}

interface RawNode {
  skill: number
  name: string
  icon: string
  stats?: string[]
  group: number
  orbit: number
  orbitIndex: number
  connections?: { id: number; orbit: number }[]
  isNotable?: boolean
  isKeystone?: boolean
  isJewelSocket?: boolean
  isOnlyImage?: boolean
  isAscendancyStart?: boolean
  isHideConnection?: boolean
  containJewelSocket?: boolean
  ascendancyName?: string
  classesStart?: string[]
  flavourText?: string | string[]
  aliasPassiveSocket?: string
  nodeOverlay?: NodeOverlay
  activeEffectImage?: string
  options?: Record<string, NodeSwitch>
  /** Hidden until these nodes are allocated. */
  unlockConstraint?: { ascendancy?: string; nodes?: number[] }
  /** Hidden until this choice is made on another node. */
  variantRequirement?: { nodeId: number }
}

interface RawBackground {
  image: string
  x: number
  y: number
  width: number
  active?: { width: number }
  bg?: { width: number }
}

/** tree/data.<hash>.json: Path of Building's tree.json, trimmed by scripts/sync-tree.mjs. */
export interface RawTree {
  nodes: Record<string, RawNode>
  // Sparse: unused group ids are null.
  groups: ({ x: number; y: number; nodes: number[] } | null)[]
  constants: { orbitRadii: number[]; orbitAnglesByOrbit: number[][] }
  classes: {
    name: string
    background?: RawBackground
    ascendancies: {
      id: string
      name: string
      internalId: string
      background?: RawBackground
      /** This variant stands in for another ascendancy's plate and nodes (Abyssal Lich for Lich). */
      replace?: string
    }[]
  }[]
  nodeOverlay: Record<string, NodeOverlay>
  /** Jewel slot number -> node id. */
  jewelSlots: number[]
}

export interface TNode {
  id: number
  name: string
  stats: string[]
  flavour: string | null
  x: number
  y: number
  kind: NodeKind
  asc: string | null
  icon: string
  overlay: NodeOverlay | null
  effect: string | null
  /** Half extents in tree units. */
  size: { base: number; overlay: number; effect: number }
  /** Hit radius; 0 = not hoverable. */
  r: number
  hidden: boolean
}

export interface Arc {
  cx: number
  cy: number
  r: number
  a1: number
  a2: number
  ccw: boolean
}

export interface TEdge {
  a: number
  b: number
  arc: Arc | null
}

/** The class hub in the middle of the tree, carrying the ascendancy's art. */
export interface Hub {
  bg: string
  x: number
  y: number
  half: number
  activeHalf: number
  ringHalf: number
  /** Rotation of the lit wedge toward the class's start. */
  angle: number
}

export type Bounds = [minX: number, minY: number, maxX: number, maxY: number]

export interface TreeModel {
  nodes: Map<number, TNode>
  edges: TEdge[]
  hub: Hub | null
  /** The ascendancy's display name; null for a character without one. */
  ascendancy: string | null
}

function kindOf(rn: RawNode): NodeKind {
  if (rn.classesStart) return 'classStart'
  if (rn.isAscendancyStart) return 'ascStart'
  if (rn.isOnlyImage) return 'onlyImage'
  if (rn.isJewelSocket) return 'socket'
  if (rn.isKeystone) return 'keystone'
  if (rn.isNotable) return 'notable'
  return 'normal'
}

/** Path of Building's GetNodeTargetSize. */
function sizeOf(rn: RawNode, kind: NodeKind): TNode['size'] {
  if (kind === 'ascStart') return { base: 0, overlay: 50, effect: 0 }
  if (kind === 'normal' && rn.ascendancyName) return { base: 37, overlay: 80, effect: 0 }
  if (rn.containJewelSocket) return { base: 80, overlay: 80, effect: 0 }
  if (rn.ascendancyName) return { base: 54, overlay: 100, effect: 0 }
  switch (kind) {
    case 'notable':
      return { base: 54, overlay: 80, effect: 380 }
    case 'onlyImage':
      return { base: 380, overlay: 0, effect: 0 }
    case 'keystone':
      return { base: 82, overlay: 120, effect: 380 }
    case 'socket':
      return { base: 76, overlay: 76, effect: 0 }
    case 'classStart':
      return { base: 0, overlay: 0, effect: 0 }
    default:
      return { base: 37, overlay: 54, effect: 0 }
  }
}

const OVERLAY_NAME: Partial<Record<NodeKind, string>> = {
  normal: 'Normal',
  notable: 'Notable',
  keystone: 'Keystone',
  socket: 'Socket',
}

/** Shorter arc from a to b on the circle (cx, cy, r), in canvas terms. */
function minorArc(cx: number, cy: number, r: number, a: TNode, b: TNode): Arc {
  const a1 = Math.atan2(a.y - cy, a.x - cx)
  const a2 = Math.atan2(b.y - cy, b.x - cx)
  let d = a2 - a1
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return { cx, cy, r, a1, a2, ccw: d < 0 }
}

/** The tree as one character sees it: its ascendancy moved onto the class hub (the in-game
 *  layout), other ascendancies gone, switchable nodes switched, locked nodes hidden. A class id
 *  the files don't know draws the plain tree. */
export function buildModel(raw: RawTree, classId: string, allocated: ReadonlySet<number>): TreeModel {
  const cls = raw.classes.find((c) => c.name === classId || c.ascendancies.some((a) => a.internalId === classId))
  const asc = cls?.ascendancies.find((a) => a.internalId === classId) ?? null
  const own = new Set(asc ? [asc.id, asc.name, ...(asc.replace ? [asc.replace] : [])] : [])
  const dx = asc?.background && cls?.background ? cls.background.x - asc.background.x : 0
  const dy = asc?.background && cls?.background ? cls.background.y - asc.background.y : 0
  const { orbitRadii, orbitAnglesByOrbit } = raw.constants
  const all = Object.values(raw.nodes)

  // Path of Building numbers groups from 1 in some exports and from 0 in others; membership decides.
  let oneBased = 0
  let zeroBased = 0
  for (const n of all.slice(0, 200)) {
    if (raw.groups[n.group - 1]?.nodes.includes(n.skill)) oneBased++
    else if (raw.groups[n.group]?.nodes.includes(n.skill)) zeroBased++
  }
  const shift = oneBased >= zeroBased ? 1 : 0
  const groupOf = (n: RawNode) => raw.groups[n.group - shift]

  const locked = (rn: RawNode): boolean => {
    if (allocated.has(rn.skill)) return false
    if (rn.variantRequirement) return true
    const lock = rn.unlockConstraint
    if (!lock) return false
    if (lock.ascendancy && !own.has(lock.ascendancy)) return true
    return !(lock.nodes ?? []).every((id) => allocated.has(id))
  }

  const nodes = new Map<number, TNode>()
  let start: { x: number; y: number } | null = null
  for (const rn of all) {
    const g = groupOf(rn)
    if (!g) continue
    const angle = orbitAnglesByOrbit[rn.orbit]?.[rn.orbitIndex] ?? 0
    const r = orbitRadii[rn.orbit] ?? 0
    const kind = kindOf(rn)
    const size = sizeOf(rn, kind)
    const swap = rn.options?.[asc?.id ?? ''] ?? rn.options?.[asc?.name ?? ''] ?? rn.options?.[cls?.name ?? '']
    const overlay = swap?.nodeOverlay ?? rn.nodeOverlay ?? raw.nodeOverlay[OVERLAY_NAME[kind] ?? ''] ?? null
    const ascName = rn.ascendancyName ?? null
    const x = g.x + Math.sin(angle) * r + (ascName ? dx : 0)
    const y = g.y - Math.cos(angle) * r + (ascName ? dy : 0)
    if (cls && rn.classesStart?.includes(cls.name)) start = { x, y }
    nodes.set(rn.skill, {
      id: rn.skill,
      name: swap?.name ?? rn.name,
      stats: swap?.stats ?? rn.stats ?? [],
      flavour: (Array.isArray(rn.flavourText) ? rn.flavourText.join('\n') : rn.flavourText) || null,
      x,
      y,
      kind,
      asc: ascName,
      icon: swap?.icon ?? rn.icon,
      overlay,
      effect: rn.activeEffectImage ?? null,
      size,
      r: kind === 'ascStart' || kind === 'classStart' || kind === 'onlyImage' ? 0 : size.overlay,
      hidden:
        (rn.aliasPassiveSocket !== undefined && !allocated.has(rn.skill)) ||
        (ascName !== null && !own.has(ascName)) ||
        locked(rn),
    })
  }

  const edges: TEdge[] = []
  const seen = new Set<string>()
  for (const rn of all) {
    const a = nodes.get(rn.skill)
    if (!a || a.hidden || a.kind === 'classStart' || a.kind === 'onlyImage' || rn.isHideConnection) continue
    for (const c of rn.connections ?? []) {
      const b = nodes.get(c.id)
      if (!b || b === a || b.hidden || b.kind === 'classStart' || b.kind === 'onlyImage' || a.asc !== b.asc) continue
      const other = raw.nodes[String(c.id)]
      if (!other || other.isHideConnection) continue
      const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`
      if (seen.has(key)) continue
      seen.add(key)

      let arc: Arc | null = null
      const orbitR = orbitRadii[Math.abs(c.orbit)]
      if (c.orbit !== 0 && orbitR) {
        const ex = b.x - a.x
        const ey = b.y - a.y
        const dist = Math.hypot(ex, ey)
        if (dist > 0 && dist < orbitR * 2) {
          const perp = Math.sqrt(orbitR * orbitR - (dist * dist) / 4) * (c.orbit > 0 ? 1 : -1)
          arc = minorArc(a.x + ex / 2 + perp * (ey / dist), a.y + ey / 2 - perp * (ex / dist), orbitR, a, b)
        }
      } else if (c.orbit === 0 && rn.group === other.group && rn.orbit === other.orbit && orbitRadii[rn.orbit]) {
        const g = groupOf(rn)
        if (g) arc = minorArc(g.x + (a.asc ? dx : 0), g.y + (a.asc ? dy : 0), orbitRadii[rn.orbit], a, b)
      }
      edges.push({ a: a.id, b: b.id, arc })
    }
  }

  const bg = cls?.background
  return {
    nodes,
    edges,
    ascendancy: asc?.name ?? null,
    hub: bg
      ? {
          bg: asc?.background?.image ?? bg.image,
          x: bg.x,
          y: bg.y,
          half: bg.width,
          activeHalf: bg.active?.width ?? 2000,
          ringHalf: bg.bg?.width ?? 2000,
          angle: start ? Math.PI / 2 + Math.atan2(start.y - bg.y, start.x - bg.x) : 0,
        }
      : null,
  }
}

/** What the Tree view opens on: the hub plus everything the character allocated. */
export function allocatedBounds(model: TreeModel, allocated: Iterable<number>): Bounds {
  const hub = model.hub
  const b: Bounds = hub
    ? [hub.x - hub.half, hub.y - hub.half, hub.x + hub.half, hub.y + hub.half]
    : [-1500, -1500, 1500, 1500]
  const pad = 250
  for (const id of allocated) {
    const n = model.nodes.get(id)
    if (!n || n.hidden) continue
    b[0] = Math.min(b[0], n.x - pad)
    b[1] = Math.min(b[1], n.y - pad)
    b[2] = Math.max(b[2], n.x + pad)
    b[3] = Math.max(b[3], n.y + pad)
  }
  return b
}

/** What the Ascendancy view opens on: the class hub. */
export function hubBounds(model: TreeModel): Bounds | null {
  const hub = model.hub
  return hub && [hub.x - hub.half, hub.y - hub.half, hub.x + hub.half, hub.y + hub.half]
}
