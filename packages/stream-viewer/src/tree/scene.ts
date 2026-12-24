// Ported from PoB Redux (https://github.com/juddisjudd/pob-redux), MIT; see LICENSE-pob-redux.txt.
// Cut down to what a finished PoE2 character shows.
import type { Passives, SnapshotItem } from '@scalpel/stream-contract'
import type { AssetStore } from './assets'
import { type CircleShape, cssColor, DrawList, type Layer, type RGBA, type SpriteOpts } from './gl'
import type { TNode, TreeModel } from './model'

/** Which weapon set is in focus, counted from 1; 0 shows them all alike. */
export type WeaponSetMode = number

export interface SocketedJewel {
  item: SnapshotItem
  radius: number | null
  radiusMin: number | null
}

interface Override {
  name: string
  icon: string | null
  stats: string[]
}

/** The character's passives, looked up by node id. */
export interface Allocation {
  all: ReadonlySet<number>
  /** Nodes only one weapon set has. */
  sets: ReadonlyMap<number, number>
  overrides: ReadonlyMap<number, Override>
  jewels: ReadonlyMap<number, SocketedJewel>
}

export function allocationOf(passives: Passives, items: SnapshotItem[], jewelSlots: number[]): Allocation {
  const sets = new Map<number, number>()
  passives.sets.forEach((ids, i) => {
    for (const id of ids) sets.set(id, i + 1)
  })
  const overrides = new Map<number, Override>()
  for (const o of passives.overrides) for (const id of o.nodes) overrides.set(id, o)
  const jewels = new Map<number, SocketedJewel>()
  for (const s of passives.sockets) {
    const node = jewelSlots[s.slot]
    const item = items[s.jewel]
    if (node !== undefined && item) jewels.set(node, { item, radius: s.radius, radiusMin: s.radiusMin })
  }
  return { all: new Set([...passives.nodes, ...passives.sets.flat()]), sets, overrides, jewels }
}

/** Connector art as two-tone strokes, widths in tree units. */
const LINE = {
  Normal: { outer: '#141210', inner: '#3a3122', ow: 12, iw: 3.5 },
  Active: { outer: '#5d4717', inner: '#d9b256', ow: 14, iw: 7 },
  Set1: { outer: '#500003', inner: '#bc000b', ow: 14, iw: 7 },
  Set2: { outer: '#12470a', inner: '#2bb228', ow: 14, iw: 7 },
  Set3: { outer: '#13304d', inner: '#3078c0', ow: 14, iw: 7 },
} as const
type LineState = keyof typeof LINE
const LINE_ORDER = Object.keys(LINE) as LineState[]
/** Weapon set lines, by set number; a set past the last colour shares it. */
const SET_LINE = ['Active', 'Set1', 'Set2', 'Set3'] as const satisfies readonly LineState[]

/** Path of Building's weapon set colours, multiplied into the frame art. */
export const SET_TINT = ['', '#dd0022', '#33ff77', '#40a0ff'] as const
const SET_DOT = ['', '#af000f', '#28a335', '#3078c0'] as const
const bySet = <T>(colours: readonly T[], set: number): T => colours[Math.min(set, colours.length - 1)]

const OTHER_SET_ALPHA = 0.3
/** Unallocated icons are the same art as allocated ones, darkened. */
const OFF_SHADE = 'rgba(0, 0, 0, 0.5)'
/** Glow art is a smudge below this scale. */
const EFFECT_SCALE = 0.045
/** Below this many pixels a frame is drawn as a coloured dot instead. */
const DOT_PX = 3
/** Below this radius an icon is too small to make out. */
const ICON_PX = 2
/** The average colour of the frame art, so a dot reads the same as what it replaces. */
const DOT = { small: ['#454139', '#caa371'], big: ['#716248', '#bc9b64'] } as const

const alphaOf = (c: RGBA, a: number): RGBA => [c[0], c[1], c[2], c[3] * a]
const dotShape = (size: number): CircleShape => ({ r: size * 0.75, min: 0.5, w: size * 0.5, wMin: 0.7 })

const otherSet = (id: number, a: Allocation, mode: WeaponSetMode): boolean =>
  mode !== 0 && (a.sets.get(id) ?? mode) !== mode

/** Where this node's name, text and icon come from: the character's choice, else the tree. */
export function nodeText(n: TNode, a: Allocation): { name: string; stats: string[] } {
  return a.overrides.get(n.id) ?? n
}

/** GGG's API names icons .png where the tree art is keyed by the game's .dds path. */
function iconOf(n: TNode, a: Allocation, art: AssetStore): string {
  const icon = a.overrides.get(n.id)?.icon
  if (!icon) return n.icon
  return [icon, icon.replace(/\.\w+$/, '.dds')].find((name) => art.has(name)) ?? n.icon
}

function put(
  art: AssetStore,
  layer: Layer,
  name: string | null | undefined,
  x: number,
  y: number,
  half: number,
  opts?: SpriteOpts,
  disabled = false,
): void {
  const r = name ? art.rect(name, disabled) : undefined
  if (r) layer.sprite(r.file, r, x, y, half, half, opts)
}

function putRound(
  art: AssetStore,
  layer: Layer,
  name: string,
  n: TNode,
  half: number,
  disabled: boolean,
  opts: SpriteOpts,
): void {
  const r = art.rect(name, disabled)
  if (r) layer.sprite(r.file, r, n.x, n.y, half, half, { ...opts, circle: !r.round })
}

/** An ascendancy's start comes with the ascendancy; GGG doesn't list it among the allocated nodes. */
const taken = (id: number, model: TreeModel, a: Allocation): boolean =>
  a.all.has(id) || model.nodes.get(id)?.kind === 'ascStart'

export function lineState(e: { a: number; b: number }, model: TreeModel, a: Allocation): LineState {
  if (!taken(e.a, model, a) || !taken(e.b, model, a)) return 'Normal'
  const sa = a.sets.get(e.a)
  const sb = a.sets.get(e.b)
  return sa && sb && sa !== sb ? 'Normal' : bySet(SET_LINE, sa ?? sb ?? 0)
}

/** Background, class hub, glows and connectors. */
export function drawBelow(model: TreeModel, art: AssetStore, a: Allocation, mode: WeaponSetMode): DrawList {
  const list = new DrawList()
  const back = art.rect('Background2')
  if (back) list.layer().backdrop(back.file, back, 100)

  const { hub } = model
  if (hub) {
    put(art, list.layer(), hub.bg, hub.x, hub.y, hub.half)
    put(art, list.layer(), 'BGTreeActive', hub.x, hub.y, hub.activeHalf, { rot: hub.angle })
    put(art, list.layer(), 'BGTree', hub.x, hub.y, hub.ringHalf)
  }

  const glow = list.layer()
  for (const n of model.nodes.values()) {
    if (n.hidden || !n.effect || n.size.effect <= 0) continue
    const alpha = (a.all.has(n.id) ? 1 : 0.15) * (otherSet(n.id, a, mode) ? OTHER_SET_ALPHA : 1)
    put(art, glow, n.effect, n.x, n.y, n.size.effect, { alpha, lo: EFFECT_SCALE })
  }

  const buckets = new Map<string, number[]>()
  model.edges.forEach((e, i) => {
    const state = lineState(e, model, a)
    const dim = otherSet(e.a, a, mode) || otherSet(e.b, a, mode)
    const key = `${state}:${dim}`
    const bucket = buckets.get(key)
    if (bucket) bucket.push(i)
    else buckets.set(key, [i])
  })
  const lines = list.layer()
  for (const state of LINE_ORDER) {
    for (const dim of [true, false]) {
      const style = LINE[state]
      const alpha = dim ? OTHER_SET_ALPHA : 1
      lines.edges(buckets.get(`${state}:${dim}`) ?? [], [
        { color: alphaOf(cssColor(style.outer), alpha), w: style.ow, min: 1.2 },
        { color: alphaOf(cssColor(style.inner), alpha), w: style.iw, min: 0.6 },
      ])
    }
  }
  return list
}

/** Node icons, frames and socketed jewels. */
export function drawNodes(model: TreeModel, art: AssetStore, a: Allocation, mode: WeaponSetMode): DrawList {
  const list = new DrawList()
  const [effects, starts, icons, shades, frames, jewels, dots] = Array.from({ length: 7 }, () => list.layer())
  const shade = cssColor(OFF_SHADE)
  for (const n of model.nodes.values()) {
    if (n.hidden || n.kind === 'classStart') continue
    if (n.kind === 'onlyImage') {
      put(art, effects, n.effect, n.x, n.y, n.size.base, { alpha: 0.15, lo: EFFECT_SCALE })
      continue
    }
    if (n.kind === 'ascStart') {
      put(art, starts, n.overlay?.unalloc ?? 'AscendancyMiddle', n.x, n.y, n.size.overlay)
      continue
    }
    const lit = a.all.has(n.id)
    const alpha = otherSet(n.id, a, mode) ? OTHER_SET_ALPHA : 1
    const set = n.kind === 'socket' ? undefined : a.sets.get(n.id)
    if (n.kind !== 'socket') {
      const lo = ICON_PX / n.size.base
      putRound(art, icons, iconOf(n, a, art), n, n.size.base, !lit, { alpha, lo })
      if (!lit) shades.circle(n.x, n.y, { r: n.size.base, fill: true }, alphaOf(shade, alpha), lo)
    }
    const size = n.size.overlay
    const cut = DOT_PX / size
    const dot = set ? bySet(SET_DOT, set) : DOT[n.kind === 'normal' ? 'small' : 'big'][lit ? 1 : 0]
    dots.circle(n.x, n.y, dotShape(size), alphaOf(cssColor(dot), alpha), 0, cut)
    put(art, frames, lit ? n.overlay?.alloc : n.overlay?.unalloc, n.x, n.y, size, {
      alpha,
      lo: cut,
      tint: set ? cssColor(bySet(SET_TINT, set)) : undefined,
    })
    const jewel = lit ? a.jewels.get(n.id)?.item : undefined
    const jewelArt = jewel && [jewel.name, jewel.baseType].find((name) => name && art.has(name))
    if (jewelArt) putRound(art, jewels, jewelArt, n, size, false, { alpha, lo: cut })
  }
  return list
}

/** From Nothing's ring sits on the keystone it names, not on its socket. */
function ringCentre(model: TreeModel, socket: TNode, jewel: SnapshotItem): TNode {
  const text = jewel.sections.flatMap((s) => s.lines.map((l) => l.text)).join(' ')
  const name = /Passives in Radius of (.+?) can be Allocated/i.exec(text)?.[1]
  if (!name) return socket
  for (const n of model.nodes.values()) if (n.kind === 'keystone' && n.name === name) return n
  return socket
}

/** The area each socketed jewel reaches. */
export function drawRings(model: TreeModel, art: AssetStore, a: Allocation): DrawList {
  const list = new DrawList()
  const layer = list.layer()
  for (const [id, jewel] of a.jewels) {
    const socket = model.nodes.get(id)
    if (!socket || socket.hidden || !jewel.radius || !a.all.has(id)) continue
    const at = ringCentre(model, socket, jewel.item)
    // The rings' inner edge: the jewel's own hole, or just clear of the keystone it is centred on.
    const inner = at === socket ? (jewel.radiusMin ?? 0) : 150
    if (art.has('ShadedOuterRing')) {
      put(art, layer, 'ShadedOuterRing', at.x, at.y, jewel.radius)
      put(art, layer, 'ShadedOuterRingFlipped', at.x, at.y, jewel.radius)
      if (inner > 0) {
        put(art, layer, 'ShadedInnerRing', at.x, at.y, inner)
        put(art, layer, 'ShadedInnerRingFlipped', at.x, at.y, inner)
      }
    } else {
      layer.circle(at.x, at.y, { r: jewel.radius, wMin: 1 }, cssColor('rgba(230, 230, 234, 0.25)'))
    }
  }
  return list
}

/** A ring round the node whose card is open. */
export function drawMark(n: TNode, color: string): DrawList {
  const list = new DrawList()
  list.layer().circle(n.x, n.y, { r: n.r, pad: 3, wMin: 2 }, cssColor(color))
  return list
}
