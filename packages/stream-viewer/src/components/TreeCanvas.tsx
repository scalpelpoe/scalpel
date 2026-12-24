import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import pobReduxLogo from '../assets/pob-redux-logo.png'
import type { AssetStore } from '../tree/assets'
import { cssColor, type DrawList, type Slot, TreeGL } from '../tree/gl'
import type { Bounds, TNode, TreeModel } from '../tree/model'

export type TreeLayers = Partial<Record<Slot, DrawList | null>>

export interface TreeCanvasHandle {
  /** Back to the view's starting camera. */
  refit(): void
}

/** Pixels per tree unit. */
const MAX_SCALE = 1.2
const CELL = 400
const DRAG_PX = 4
/** Gap between the pointer and the node card, and between the card and the edges. */
const CARD_GAP = 14

interface Camera {
  cx: number
  cy: number
  scale: number
}

interface View {
  w: number
  h: number
  dpr: number
}

function fit([x0, y0, x1, y1]: Bounds, view: View): Camera {
  return {
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
    scale: Math.min(MAX_SCALE, view.w / (x1 - x0), view.h / (y1 - y0)),
  }
}

/** Nodes by map square, so hit testing looks at a handful rather than thousands. */
function gridOf(model: TreeModel): Map<string, TNode[]> {
  const cells = new Map<string, TNode[]>()
  for (const n of model.nodes.values()) {
    if (n.hidden || n.r <= 0) continue
    const key = `${Math.floor(n.x / CELL)}:${Math.floor(n.y / CELL)}`
    const cell = cells.get(key)
    if (cell) cell.push(n)
    else cells.set(key, [n])
  }
  return cells
}

/** The passive tree on a WebGL canvas: drag or one finger pans, wheel or two fingers zoom, hover or
 *  tap opens a node's card. All distances here are on-screen pixels, so the window's CSS zoom
 *  (--ssv-scale) doesn't shift the pointer from the nodes. */
export function TreeCanvas({
  model,
  art,
  layers,
  bounds,
  view: viewKey,
  active,
  onActive,
  card,
  docked,
  onLost,
  onUnsupported,
  handle,
}: {
  model: TreeModel
  art: AssetStore
  layers: TreeLayers
  /** What to fit when `view` changes. */
  bounds: Bounds
  /** The camera is refitted only when this changes, so a gear update never moves it. */
  view: string
  active: number | null
  onActive: (id: number | null) => void
  card: ReactNode
  /** Put the card in the bottom left corner instead of beside the pointer. */
  docked?: boolean
  /** The browser dropped the WebGL context. Mount a new canvas, with new layers: a layer's
   *  geometry leaves memory once uploaded. */
  onLost: () => void
  onUnsupported: () => void
  handle?: Ref<TreeCanvasHandle>
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const cardBox = useRef<HTMLDivElement>(null)
  const gl = useRef<TreeGL | null>(null)
  const camera = useRef<Camera | null>(null)
  /** The viewer has moved the camera, so a resize must leave it where it is. */
  const moved = useRef(false)
  const view = useRef<View>({ w: 0, h: 0, dpr: 1 })
  const frame = useRef(0)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef({ moved: false, distance: 0 })
  /** Where the card points, in on-screen pixels. */
  const [anchor, setAnchor] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const grid = useMemo(() => gridOf(model), [model])

  const latest = useRef({ bounds, onLost, onUnsupported })
  latest.current = { bounds, onLost, onUnsupported }

  const draw = (): void => {
    frame.current = 0
    const { w, h, dpr } = view.current
    if (!gl.current || !camera.current || w <= 0 || h <= 0) return
    if (gl.current.draw({ ...camera.current, w, h, dpr }, cssColor('#000'))) schedule()
  }
  const schedule = (): void => {
    if (!frame.current) frame.current = requestAnimationFrame(draw)
  }
  const refit = (): void => {
    if (view.current.w <= 0) return
    camera.current = fit(latest.current.bounds, view.current)
    moved.current = false
    schedule()
  }

  const zoomAt = (px: number, py: number, factor: number): void => {
    const c = camera.current
    if (!c) return
    const { w, h } = view.current
    const smallest = Math.min(fit(latest.current.bounds, view.current).scale, 0.03) * 0.7
    const scale = Math.min(MAX_SCALE, Math.max(smallest, c.scale * factor))
    const move = 1 / c.scale - 1 / scale
    camera.current = { cx: c.cx + (px - w / 2) * move, cy: c.cy + (py - h / 2) * move, scale }
    moved.current = true
    schedule()
  }

  useImperativeHandle(handle, () => ({
    refit: () => {
      onActive(null)
      refit()
    },
  }))

  // biome-ignore lint/correctness/useExhaustiveDependencies: one renderer per canvas; the helpers only touch refs.
  useEffect(() => {
    const el = canvas.current
    const box = host.current
    if (!el || !box) return
    let retry: ReturnType<typeof setTimeout> | undefined
    const renderer = TreeGL.create(
      el,
      art.sheet,
      () => {
        gl.current = null
        retry = setTimeout(() => latest.current.onLost(), 500)
      },
      true,
    )
    if (!renderer) {
      latest.current.onUnsupported()
      return
    }
    gl.current = renderer
    const unsubscribe = art.subscribe(schedule)

    const resize = (): void => {
      const rect = el.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      view.current = { w: rect.width, h: rect.height, dpr }
      el.width = Math.max(1, Math.round(rect.width * dpr))
      el.height = Math.max(1, Math.round(rect.height * dpr))
      if (!moved.current) refit()
      draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(box)

    // React's wheel listeners are passive, which would let the page scroll under the tree.
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const lines = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1
      onActive(null)
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * lines * 0.0015))
    }
    box.addEventListener('wheel', wheel, { passive: false })
    return () => {
      clearTimeout(retry)
      box.removeEventListener('wheel', wheel)
      observer.disconnect()
      unsubscribe()
      cancelAnimationFrame(frame.current)
      frame.current = 0
      gl.current = null
      renderer.destroy()
    }
  }, [art])

  // The renderer keeps connector geometry per model, and drops every layer when it changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: new `art` means a new, empty renderer.
  useEffect(() => {
    gl.current?.setModel(model)
  }, [model, art])

  const applied = useRef<{ gl: TreeGL | null; model: TreeModel | null; layers: TreeLayers }>({
    gl: null,
    model: null,
    layers: {},
  })
  useEffect(() => {
    const renderer = gl.current
    if (!renderer) return
    const before = applied.current.gl === renderer && applied.current.model === model ? applied.current.layers : {}
    for (const slot of new Set([...Object.keys(before), ...Object.keys(layers)]) as Set<Slot>) {
      if (before[slot] !== layers[slot]) renderer.set(slot, layers[slot] ?? null)
    }
    applied.current = { gl: renderer, model, layers }
    schedule()
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: refit on a new view only.
  useEffect(refit, [viewKey])

  const zoomBy = (factor: number): void => {
    onActive(null)
    zoomAt(view.current.w / 2, view.current.h / 2, factor)
  }

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = canvas.current?.getBoundingClientRect()
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) }
  }

  const nodeAt = (p: { x: number; y: number }, slack: number): number | null => {
    const c = camera.current
    if (!c) return null
    const x = c.cx + (p.x - view.current.w / 2) / c.scale
    const y = c.cy + (p.y - view.current.h / 2) / c.scale
    const reach = slack / c.scale
    const span = Math.min(6, Math.ceil(Math.max(reach, 120) / CELL))
    let best: number | null = null
    let nearest = Number.POSITIVE_INFINITY
    for (let i = -span; i <= span; i++) {
      for (let j = -span; j <= span; j++) {
        for (const n of grid.get(`${Math.floor(x / CELL) + i}:${Math.floor(y / CELL) + j}`) ?? []) {
          const d = Math.hypot(n.x - x, n.y - y)
          if (d <= Math.max(n.r, reach) && d < nearest) {
            nearest = d
            best = n.id
          }
        }
      }
    }
    return best
  }

  const activate = (p: { x: number; y: number }, slack: number): void => {
    const id = nodeAt(p, slack)
    if (id !== null) setAnchor(p)
    if (id !== active) onActive(id)
  }

  const spread = (): number => {
    const [a, b] = [...pointers.current.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }

  const onPointerDown = (e: ReactPointerEvent): void => {
    if (e.button !== 0) return
    canvas.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, local(e))
    if (pointers.current.size === 1) gesture.current = { moved: false, distance: 0 }
    else {
      gesture.current = { moved: true, distance: spread() }
      setDragging(true)
      onActive(null)
    }
  }

  const onPointerMove = (e: ReactPointerEvent): void => {
    const p = local(e)
    const from = pointers.current.get(e.pointerId)
    if (!from) {
      if (e.pointerType === 'mouse') activate(p, 5)
      return
    }
    const c = camera.current
    if (!c) return
    if (!gesture.current.moved) {
      if (Math.hypot(p.x - from.x, p.y - from.y) <= DRAG_PX) return
      gesture.current.moved = true
      setDragging(true)
      onActive(null)
    }
    // With two fingers each one carries half the pan, and the change in their spread zooms.
    const share = pointers.current.size
    pointers.current.set(e.pointerId, p)
    camera.current = { ...c, cx: c.cx - (p.x - from.x) / c.scale / share, cy: c.cy - (p.y - from.y) / c.scale / share }
    moved.current = true
    if (share > 1) {
      const [a, b] = [...pointers.current.values()]
      const distance = spread()
      if (gesture.current.distance > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, distance / gesture.current.distance)
      gesture.current.distance = distance
    }
    schedule()
  }

  const onPointerEnd = (e: ReactPointerEvent): void => {
    if (!pointers.current.delete(e.pointerId)) return
    if (pointers.current.size > 0) {
      gesture.current.distance = spread()
      return
    }
    setDragging(false)
    if (e.type === 'pointerup' && !gesture.current.moved) activate(local(e), e.pointerType === 'mouse' ? 5 : 16)
  }

  // Beside the pointer, flipped or clamped so it stays inside the tree.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the card's content sets its size.
  useLayoutEffect(() => {
    const box = cardBox.current
    const area = host.current
    if (!box || !area) return
    const rect = box.getBoundingClientRect()
    const { width: w, height: h } = area.getBoundingClientRect()
    // Styles inside the window are multiplied by its CSS zoom; the measurements above are not.
    const zoom = area.offsetWidth > 0 ? w / area.offsetWidth : 1
    const right = anchor.x + CARD_GAP + rect.width <= w
    const x = right ? anchor.x + CARD_GAP : Math.max(0, anchor.x - CARD_GAP - rect.width)
    const y = Math.max(0, Math.min(anchor.y + CARD_GAP, h - rect.height))
    box.style.transform = docked
      ? `translate(0px, ${Math.max(0, h - rect.height) / zoom}px)`
      : `translate(${x / zoom}px, ${y / zoom}px)`
  }, [anchor, card, docked])

  return (
    <div ref={host} className="ssv-tree-stage">
      <canvas
        ref={canvas}
        className={dragging ? 'ssv-tree-canvas ssv-dragging' : 'ssv-tree-canvas'}
        role="img"
        aria-label="Passive tree"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && pointers.current.size === 0) onActive(null)
        }}
      />
      {/* Not a link: their site is a download page, which Twitch doesn't allow. */}
      <div className="ssv-tree-credit">
        <img src={pobReduxLogo} alt="" />
        Powered by PoB Redux
      </div>
      <div className="ssv-tree-zoom">
        <button type="button" className="text-[11px] px-2 py-1" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)}>
          −
        </button>
        <button type="button" className="text-[11px] px-2 py-1" aria-label="Zoom in" onClick={() => zoomBy(1.4)}>
          +
        </button>
      </div>
      {active !== null && card && (
        <div ref={cardBox} className="ssv-tree-card">
          {card}
        </div>
      )}
    </div>
  )
}
