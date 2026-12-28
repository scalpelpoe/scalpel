import { useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { m } from '@shared/paraglide/messages.js'
import { resizePanel, type PanelLayout, type PanelSize, type Side } from './size'

type Axis = 'width' | 'height' | 'both'

interface Props {
  side: Side
  layout: PanelLayout
  size: PanelSize
  beforeResize: () => void
  preview: (size: PanelSize | null) => void
  commit: (size: PanelSize) => void
  /** Where the overlay window starts inside the game. Read live: it moves as
   *  soon as the first drag step widens the window. */
  origin?: () => { x: number; y: number }
}

const NO_ORIGIN = (): { x: number; y: number } => ({ x: 0, y: 0 })

/** These handles live outside CSS zoom, inside the reported hit rectangle.
 * Capture keeps a fast drag alive when it outruns the click-through region. */
export function PanelResize({
  side,
  layout,
  size,
  beforeResize,
  preview,
  commit,
  origin = NO_ORIGIN,
}: Props): JSX.Element {
  const active = useRef<{ pointer: number; move: (x: number, y: number, done: boolean) => void } | null>(null)

  const finish = useCallback(() => {
    if (!active.current) return
    active.current = null
    preview(null)
    window.api.unlockInteractive()
  }, [preview])

  useEffect(() => {
    window.addEventListener('blur', finish)
    return () => {
      window.removeEventListener('blur', finish)
      finish()
    }
  }, [side, finish])

  function start(e: PointerEvent<HTMLButtonElement>, axis: Axis) {
    if (active.current || e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    const { pointerId, currentTarget } = e
    // Game coordinates: client ones are relative to a window that moves mid-drag.
    const startX = e.clientX + origin().x
    const startY = e.clientY + origin().y
    const height = currentTarget.parentElement!.getBoundingClientRect().height
    beforeResize()
    currentTarget.setPointerCapture(pointerId)
    window.api.lockInteractive()
    active.current = {
      pointer: pointerId,
      move(x, y, done) {
        const dx = axis === 'height' ? 0 : x + origin().x - startX
        const dy = axis === 'width' ? 0 : y + origin().y - startY
        const next = resizePanel(size, layout, side, height, dx, dy)
        if (!done) {
          preview(next)
        } else {
          finish()
          if (dx || dy) commit(next)
        }
      },
    }
  }

  function key(e: KeyboardEvent<HTMLButtonElement>, axis: Axis) {
    if (e.key === 'Escape') return finish()
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      beforeResize()
      commit({})
      return
    }
    const step = (e.shiftKey ? 50 : 10) * layout.zoom
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    if ((!dx && !dy) || (dx && axis === 'height') || (dy && axis === 'width')) return
    e.preventDefault()
    const height = e.currentTarget.parentElement!.getBoundingClientRect().height
    beforeResize()
    commit(resizePanel(size, layout, side, height, dx, dy))
  }

  function handle(axis: Axis, label: string) {
    return (
      <button
        type="button"
        aria-label={label}
        title={m.overlay_resize_hint()}
        className={`panel-resize panel-resize-${axis} ${side === 'left' ? 'right-0' : 'left-0'}`}
        onPointerDown={(e) => start(e, axis)}
        onPointerMove={(e) => {
          if (active.current?.pointer === e.pointerId) active.current.move(e.clientX, e.clientY, false)
        }}
        onPointerUp={(e) => {
          if (active.current?.pointer === e.pointerId) active.current.move(e.clientX, e.clientY, true)
        }}
        onLostPointerCapture={finish}
        onPointerCancel={finish}
        onDoubleClick={() => commit({})}
        onKeyDown={(e) => key(e, axis)}
      >
        {axis === 'both' && (
          <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
            <path d="M1 7 7 1M4.5 7 7 4.5" stroke="currentColor" />
          </svg>
        )}
      </button>
    )
  }

  return (
    <>
      {handle('width', m.overlay_width())}
      {handle('height', m.overlay_height())}
      {handle('both', m.overlay_resize())}
    </>
  )
}
