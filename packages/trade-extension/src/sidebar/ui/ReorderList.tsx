import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef } from 'react'
import { type DropKind, type DropPlace, dropPlaceAt, markPlace, zoneListProps } from './drop-zone'

const ANIMATION_MS = 150
const EDGE_PX = 28
const SCROLL_STEP_PX = 10
/** How long the pointer rests on a zone's header before the zone opens. */
const HOLD_MS = 600
/** Over another zone, the held item hangs this far under the pointer: more than half a row, so that the line shows. */
const HANG_PX = 18

/** Where item `from` lands when dropped with its center at `center`, given the items' original midpoints. */
export function dropIndex(mids: readonly number[], from: number, center: number): number {
  let to = 0
  for (let k = 0; k < mids.length; k++) if (k !== from && mids[k] < center) to++
  return to
}

export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  const [it] = next.splice(from, 1)
  next.splice(to, 0, it)
  return next
}

/** How far item `k` slides while `from` is held over slot `to` (`shift` = the dragged item's height plus the gap). */
export function slideFor(k: number, from: number, to: number, shift: number): number {
  if (from < to && k > from && k <= to) return -shift
  if (from > to && k >= to && k < from) return shift
  return 0
}

/** Lets a list's items go to other zones (see `drop-zone`). */
export interface Transfer {
  kind: DropKind
  /** The zone this list is in. */
  zone: string
  onDrop: (id: string, zone: string, before: string | null) => void
  /** The pointer rests on a zone's header. */
  onHold: (zone: string) => void
}

/**
 * A vertical list reordered by dragging a handle (`handle`, a selector inside each item).
 * Each child must render exactly one root element. This replaces SortableJS, a fifth of the
 * sidebar bundle: the held item follows the pointer as a transform, the others slide aside,
 * and `onReorder` gets the new id order on drop. Escape cancels; the nearest `.st-scroll`
 * scrolls when the pointer nears its edge. With `transfer`, an item can also go to another list.
 */
export function ReorderList({
  ids,
  handle,
  disabled = false,
  onReorder,
  transfer,
  className,
  children,
}: {
  ids: readonly string[]
  handle: string
  disabled?: boolean
  onReorder: (ids: string[]) => void
  transfer?: Transfer
  className?: string
  children: ReactNode
}): JSX.Element {
  const list = useRef<HTMLDivElement>(null)
  const active = useRef<((commit: boolean) => void) | null>(null)
  const latest = useRef({ ids, onReorder, transfer })
  latest.current = { ids, onReorder, transfer }

  // Unmounting mid-drag drops the drag.
  useEffect(() => () => active.current?.(false), [])

  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    const root = list.current
    if (disabled || e.button !== 0 || active.current || !root) return
    const grip = (e.target as Element).closest(handle)
    if (!grip) return
    const els = [...root.children] as HTMLElement[]
    const from = els.findIndex((el) => el.contains(grip))
    // A handle of a nested list belongs to that list.
    if (from < 0 || grip.closest('[data-reorder-list]') !== root) return
    e.preventDefault()

    const rects = els.map((el) => el.getBoundingClientRect())
    const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 0
    const shift = rects[from].height + gap
    const mids = rects.map((r) => r.top + r.height / 2)
    const scroller = root.closest<HTMLElement>('.st-scroll')
    const startTop = root.getBoundingClientRect().top
    const startY = e.clientY
    let y = startY
    const pointerId = e.pointerId
    // The list can change under a drag (a store update, a sync from another tab); a drop then is stale.
    const startIds = [...latest.current.ids]
    let to = from
    let place: DropPlace | null = null
    let hold: ReturnType<typeof setTimeout> | undefined

    els.forEach((el, k) => {
      el.style.transition = k === from ? 'none' : `transform ${ANIMATION_MS}ms ease`
    })
    els[from].classList.add('st-dragging')

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      // The release happened where we could not see it (outside the window, a lost pointerup).
      if (ev.buttons === 0) return finish(false)
      ev.preventDefault()
      if (scroller) {
        const r = scroller.getBoundingClientRect()
        if (ev.clientY < r.top + EDGE_PX) scroller.scrollTop -= SCROLL_STEP_PX
        else if (ev.clientY > r.bottom - EDGE_PX) scroller.scrollTop += SCROLL_STEP_PX
      }
      y = ev.clientY
      update()
    }
    const update = () => {
      // Scrolling moves the list, and so does a zone above it that opens.
      const dy = y - startY - (root.getBoundingClientRect().top - startTop)
      const { transfer } = latest.current
      const next = transfer
        ? dropPlaceAt(root.getRootNode() as Document | ShadowRoot, y, transfer.kind, transfer.zone)
        : null
      const zone = next?.onHead ? next.zone : null
      if (zone !== (place?.onHead ? place.zone : null)) {
        clearTimeout(hold)
        if (zone !== null) {
          hold = setTimeout(() => {
            latest.current.transfer?.onHold(zone)
            requestAnimationFrame(() => active.current === finish && update())
          }, HOLD_MS)
        }
      }
      markPlace(place, next)
      place = next
      to = next ? from : dropIndex(mids, from, mids[from] + dy)
      const held = next ? dy + (startY - rects[from].top) + HANG_PX : dy
      els[from].classList.toggle('st-drag-away', next !== null)
      els.forEach((el, k) => {
        const slide = k === from ? held : slideFor(k, from, to, shift)
        el.style.transform = slide ? `translateY(${slide}px)` : ''
      })
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) finish(true)
    }
    const onCancel = () => finish(false)
    const onBlur = () => finish(false)
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      finish(false)
    }
    const doc = root.ownerDocument
    const win = doc.defaultView
    const finish = (commit: boolean) => {
      active.current = null
      clearTimeout(hold)
      markPlace(place, null)
      doc.removeEventListener('pointermove', onMove, true)
      doc.removeEventListener('pointerup', onUp, true)
      doc.removeEventListener('pointercancel', onCancel, true)
      doc.removeEventListener('keydown', onKey, true)
      win?.removeEventListener('blur', onBlur)
      for (const el of els) {
        el.style.transform = ''
        el.style.transition = ''
        el.classList.remove('st-dragging', 'st-drag-away')
      }
      if (!commit) return
      if (place) return latest.current.transfer?.onDrop(startIds[from], place.zone, place.before)
      if (to === from) return
      const now = latest.current.ids
      if (now.length !== startIds.length || now.some((id, k) => id !== startIds[k])) return
      latest.current.onReorder(moved(now, from, to))
    }
    active.current = finish
    doc.addEventListener('pointermove', onMove, true)
    doc.addEventListener('pointerup', onUp, true)
    doc.addEventListener('pointercancel', onCancel, true)
    doc.addEventListener('keydown', onKey, true)
    win?.addEventListener('blur', onBlur)
  }

  return (
    <div ref={list} data-reorder-list="" {...zoneListProps(transfer)} className={className} onPointerDown={start}>
      {children}
    </div>
  )
}
