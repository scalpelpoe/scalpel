import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import type { PanelSize } from './size'

interface Anchor {
  row: HTMLElement
  list: HTMLElement
  workspace: HTMLElement
  y: number
  fraction: number
}

/** Compact mode moves scrolling from the list to the surrounding workspace.
 * Keep a point on the same row through reflow, even when scrollTop changes owners. */
export function useReadingAnchor(
  content: RefObject<HTMLElement>,
  zoom: number,
  preview: PanelSize | null,
  saved?: PanelSize,
) {
  const anchor = useRef<Anchor | null>(null)
  // Reversing a resize should use the previous reading point if it's still
  // visible. The center of the list can move when the toolbar starts scrolling.
  const lastY = useRef(new WeakMap<HTMLElement, number>())

  useLayoutEffect(() => {
    const current = anchor.current
    if (!preview) anchor.current = null
    if (!current?.row.isConnected) return
    const { row, list, workspace, y, fraction } = current
    const scroller = getComputedStyle(list).overflowY === 'visible' ? workspace : list
    const viewport = scroller.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    const sticky = scroller === list ? row.parentElement?.querySelector('.sticky-group-header') : null
    const top = viewport.top + (sticky?.getBoundingClientRect().height ?? 0)
    const available = viewport.bottom - top
    if (available <= 0) return
    const height = Math.min(rect.height, available)
    const target = Math.max(top + height * fraction, Math.min(y, viewport.bottom - height * (1 - fraction)))
    lastY.current.set(list, target)
    // DOM rectangles are in viewport pixels. Scroll offsets are in unzoomed pixels.
    scroller.scrollTop += (rect.top + fraction * rect.height - target) / zoom
  }, [zoom, preview, saved])

  return useCallback(
    (event?: WheelEvent | KeyboardEvent) => {
      anchor.current = null
      const workspace = content.current?.querySelector<HTMLElement>('.regex-workspace, .price-workspace')
      const list = workspace?.querySelector<HTMLElement>(':scope > .overflow-y-auto')
      if (!workspace || !list) return
      // Keyboard zoom follows focus, even in the first row before any scrolling.
      if (event instanceof KeyboardEvent && event.target instanceof Element) {
        const row = event.target.closest<HTMLElement>('[data-reading-row]')
        if (row && list.contains(row)) {
          const rect = row.getBoundingClientRect()
          anchor.current = { row, list, workspace, y: rect.top + rect.height / 2, fraction: 0.5 }
          return
        }
      }
      const pointer = event instanceof WheelEvent ? event : undefined
      // Resizing at the top should leave the toolbar in view.
      if (!pointer && !list.scrollTop && !workspace.scrollTop) return
      const bounds = list.getBoundingClientRect()
      const outer = workspace.getBoundingClientRect()
      const x = pointer?.clientX ?? bounds.left + bounds.width / 2
      const top = Math.max(bounds.top, outer.top)
      const bottom = Math.min(bounds.bottom, outer.bottom)
      const previous = lastY.current.get(list)
      const y =
        pointer?.clientY ?? (previous != null && previous >= top && previous <= bottom ? previous : (top + bottom) / 2)
      const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-reading-row]')
      if (!row || !list.contains(row)) return
      const rect = row.getBoundingClientRect()
      anchor.current = { row, list, workspace, y, fraction: (y - rect.top) / rect.height }
    },
    [content],
  )
}
