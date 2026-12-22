import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef } from 'react'

const ANIMATION_MS = 150
const EDGE_PX = 28
const SCROLL_STEP_PX = 10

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

/**
 * A vertical list reordered by dragging a handle (`handle`, a selector inside each item).
 * Each child must render exactly one root element. This replaces SortableJS, a fifth of the
 * sidebar bundle: the held item follows the pointer as a transform, the others slide aside,
 * and `onReorder` gets the new id order on drop. Escape cancels; the nearest `.st-scroll`
 * scrolls when the pointer nears its edge.
 */
export function ReorderList({
  ids,
  handle,
  disabled = false,
  onReorder,
  className,
  children,
}: {
  ids: readonly string[]
  handle: string
  disabled?: boolean
  onReorder: (ids: string[]) => void
  className?: string
  children: ReactNode
}): JSX.Element {
  const list = useRef<HTMLDivElement>(null)
  const active = useRef<((commit: boolean) => void) | null>(null)
  const latest = useRef({ ids, onReorder })
  latest.current = { ids, onReorder }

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
    const startScroll = scroller?.scrollTop ?? 0
    const startY = e.clientY
    const pointerId = e.pointerId
    // The list can change under a drag (a store update, a sync from another tab); a drop then is stale.
    const startIds = [...latest.current.ids]
    let to = from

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
      const dy = ev.clientY - startY + ((scroller?.scrollTop ?? 0) - startScroll)
      to = dropIndex(mids, from, mids[from] + dy)
      els.forEach((el, k) => {
        const y = k === from ? dy : slideFor(k, from, to, shift)
        el.style.transform = y ? `translateY(${y}px)` : ''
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
      doc.removeEventListener('pointermove', onMove, true)
      doc.removeEventListener('pointerup', onUp, true)
      doc.removeEventListener('pointercancel', onCancel, true)
      doc.removeEventListener('keydown', onKey, true)
      win?.removeEventListener('blur', onBlur)
      for (const el of els) {
        el.style.transform = ''
        el.style.transition = ''
        el.classList.remove('st-dragging')
      }
      if (!commit || to === from) return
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
    <div ref={list} data-reorder-list="" className={className} onPointerDown={start}>
      {children}
    </div>
  )
}
