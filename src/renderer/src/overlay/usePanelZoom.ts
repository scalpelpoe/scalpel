import { useEffect, useRef, useState, type RefObject } from 'react'

const levels = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]

export function nextZoom(current: number, direction: number, frame: Pick<DOMRect, 'width' | 'height'>): number | null {
  if (direction === 0) return null
  if (direction > 0) {
    // Leave room for a row of tools and usable content. This limit only
    // applies to zoom-in gestures. Resizing must never change text size.
    const limit = Math.max(1, Math.min(frame.width / 220, frame.height / 150))
    return levels.find((value) => value > current && value <= limit) ?? current
  }
  for (let i = levels.length - 1; i >= 0; --i) {
    if (levels[i] < current) return levels[i]
  }
  return levels[0]
}

/** Wheel zoom belongs to the visible panel, never the transparent game-sized
 * window. Chromium requires a non-passive listener to cancel native scrolling. */
export function usePanelZoom(
  wrapper: RefObject<HTMLDivElement>,
  enabled: boolean,
  override: number | null | undefined,
  frameScale: number,
  maxHeight: number,
  onZoom: (zoom: number | null, event: WheelEvent | KeyboardEvent) => void,
) {
  // A second wheel event can arrive before React renders the first change.
  const current = useRef(override ?? null)
  current.current = override ?? null
  const [showZoom, setShowZoom] = useState(false)

  useEffect(() => {
    const panel = wrapper.current
    setShowZoom(false)
    if (!enabled || !panel) return

    let hideTimer: number | undefined
    let accumulated = 0
    let lastTime = -Infinity
    const step = (direction: number, event: WheelEvent | KeyboardEvent) => {
      // A short tab can grow up to the same limit as a long list.
      const next = nextZoom(current.current ?? frameScale, direction, { width: panel.clientWidth, height: maxHeight })
      // Returning to the default releases the override, including on a temporarily smaller display.
      const value = next === frameScale ? null : next
      if (value === current.current) return
      current.current = value
      onZoom(value, event)
      setShowZoom(true)
      window.clearTimeout(hideTimer)
      hideTimer = window.setTimeout(() => setShowZoom(false), 1100)
    }
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !e.deltaY || e.defaultPrevented) return
      if (panel.querySelector('.recording')) return
      e.preventDefault()
      e.stopPropagation()
      // A precision touchpad sends many small events per gesture. Count a
      // detent once and drop residual motion when direction changes.
      if (e.timeStamp - lastTime > 180 || accumulated * e.deltaY < 0) accumulated = 0
      lastTime = e.timeStamp
      accumulated += e.deltaY
      if (e.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(accumulated) < 40) return
      step(-Math.sign(accumulated), e)
      accumulated = 0
    }
    const key = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented || e.isComposing) return
      if (
        panel.querySelector('.recording') ||
        (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]'))
      )
        return
      if (!['0', '+', '=', '-'].includes(e.key)) return
      e.preventDefault()
      step(e.key === '0' ? 0 : e.key === '-' ? -1 : 1, e)
    }
    panel.addEventListener('wheel', wheel, { passive: false, capture: true })
    window.addEventListener('keydown', key)
    return () => {
      window.clearTimeout(hideTimer)
      panel.removeEventListener('wheel', wheel, true)
      window.removeEventListener('keydown', key)
    }
  }, [wrapper, enabled, frameScale, maxHeight, onZoom])
  return showZoom
}
