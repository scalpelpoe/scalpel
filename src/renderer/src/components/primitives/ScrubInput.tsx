import { useState, useRef, useEffect } from 'react'
import { SortFour } from '@icon-park/react'
import { placeholderRangeMidpoint, scrubAccumulate } from './scrub-math'

interface ScrubInputProps {
  label?: string
  value: number | null
  onChange: (val: number | null) => void
  placeholder?: string
  min?: number
  max?: number
  step?: number
  /** Keep a literal zero for ranges where it differs from an empty field. */
  allowZero?: boolean
  /** Text to prefill when clicking into an empty input. Only kept on Enter or blur. */
  defaultValue?: number | null
  /** Value an empty input starts from when scrubbed. Wins over the placeholder midpoint. */
  scrubStart?: number | null
  /** Override text color (e.g. to tint when the value is invalid) */
  color?: string
  /** Decorative suffix shown next to the value in display mode (not during edit). */
  suffix?: string
  /** How many decimal places the input accepts and renders. 0 (default) keeps the
   *  legacy integer-only behavior; 2 is typical for APS / crit %. When > 0 the
   *  default step auto-shrinks to that precision unless you also pass `step`. */
  decimals?: number
}

export function ScrubInput({
  label,
  value,
  onChange,
  placeholder = '0',
  min = 0,
  max = 99999,
  step,
  allowZero = false,
  defaultValue,
  scrubStart,
  color,
  suffix,
  decimals = 0,
}: ScrubInputProps): JSX.Element {
  // Default step follows the precision so a decimals=2 input scrubs in 0.01 increments.
  const effectiveStep = step ?? (decimals > 0 ? 1 / 10 ** decimals : 1)
  const formatValue = (v: number): string => (decimals > 0 ? v.toFixed(decimals) : String(v))
  const parseValue = (s: string): number => (decimals > 0 ? parseFloat(s) : parseInt(s, 10))
  // Snap to the configured precision so floating-point scrub math doesn't emit
  // 1.4500000001-style junk.
  const snapToPrecision = (v: number): number => {
    const factor = 10 ** decimals
    return Math.round(v * factor) / factor
  }
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState('')
  const controlRef = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(false)
  // Closing the edit unmounts the focused input, and the blur from that must not commit.
  const editClosed = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrubRef = useRef<{ startX: number; startVal: number } | null>(null)

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    } else if (restoreFocus.current) {
      restoreFocus.current = false
      controlRef.current?.focus()
    }
  }, [editing])

  // Chromium steps a focused number input on wheel, but only when something listens
  // non-passively. Otherwise the list under it scrolls. React's onWheel is passive.
  useEffect(() => {
    const input = inputRef.current
    if (!editing || !input) return
    const claimWheel = (): void => {}
    input.addEventListener('wheel', claimWheel, { passive: false })
    return () => input.removeEventListener('wheel', claimWheel)
  }, [editing])

  const closeEdit = () => {
    editClosed.current = true
    setEditing(false)
  }

  const commitEdit = () => {
    if (editClosed.current) return
    closeEdit()
    const parsed = parseValue(editText)
    if (Number.isNaN(parsed) || (!allowZero && parsed === 0)) onChange(null)
    else onChange(snapToPrecision(Math.min(max, Math.max(min, parsed))))
  }

  const startScrub = (e: React.MouseEvent) => {
    if (editing) return
    e.preventDefault()
    // Scrubbing an empty field starts at `scrubStart`, else the midpoint of a "min-max"
    // placeholder range (e.g. "20-40" -> 30) so it begins in a sensible middle rather
    // than at 0. Falls back to 0 when there is neither. A populated field scrubs from
    // its current value as before.
    const emptyStart = scrubStart ?? placeholderRangeMidpoint(placeholder)
    const seed = value ?? (emptyStart != null ? snapToPrecision(Math.min(max, Math.max(min, emptyStart))) : 0)
    scrubRef.current = { startX: e.clientX, startVal: seed }
    document.body.style.cursor = 'ew-resize'
    document.body.classList.add('scrubbing')

    const startX = e.clientX
    let lastX = e.clientX
    let accumulator = seed
    let moved = false

    const onMove = (me: MouseEvent) => {
      if (!scrubRef.current) return
      const dx = me.clientX - lastX
      lastX = me.clientX
      // Past a small threshold this is a scrub, not a click. Tracked so the click
      // the browser fires on mouseup can be swallowed below.
      if (Math.abs(me.clientX - startX) > 3) moved = true
      accumulator = scrubAccumulate(accumulator, dx, effectiveStep)
      const clamped = Math.min(max, Math.max(min, accumulator))
      const snapped = snapToPrecision(Math.round(clamped / effectiveStep) * effectiveStep)
      onChange(allowZero || snapped !== 0 ? snapped : null)
    }

    const onUp = () => {
      scrubRef.current = null
      document.body.style.cursor = ''
      document.body.classList.remove('scrubbing')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      // A drag-release fires a synthetic `click` on the element under the cursor.
      // When the scrub ends over the mod row, that click would toggle the row off
      // (the row's onClick is the common ancestor of the down/up targets, so the
      // scrubber's own stopPropagation never sees it). Swallow that one click at the
      // capture phase. Only after an actual move, so click-to-edit still works.
      if (moved) {
        const swallow = (ce: MouseEvent): void => {
          ce.stopPropagation()
          ce.preventDefault()
          window.removeEventListener('click', swallow, true)
        }
        window.addEventListener('click', swallow, true)
        // Fallback: if no click follows (released over a non-clickable area), drop the
        // listener on the next tick so it can't swallow a later, unrelated click.
        setTimeout(() => window.removeEventListener('click', swallow, true), 0)
      }
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const handleClick = () => {
    if (!scrubRef.current) {
      const initial = value ?? defaultValue
      setEditText(initial != null ? formatValue(initial) : '')
      editClosed.current = false
      setEditing(true)
    }
  }

  // Widen the input when the value range exceeds 5 digits so 9-10 digit numbers
  // (e.g. Facetor's Lens stored experience, ~1.95B) actually fit. Falls back
  // to the legacy 70px for the common 0-99999 case.
  const widthPx = max > 99999 ? Math.min(120, 20 + String(max).length * 9) : 70
  return (
    <div
      ref={controlRef}
      role={label && !editing ? 'button' : undefined}
      tabIndex={label && !editing ? 0 : undefined}
      aria-label={label && !editing ? `${label} ${value ?? placeholder}${suffix ?? ''}` : undefined}
      onKeyDown={(event) => {
        if (!label || editing || (event.key !== 'Enter' && event.key !== ' ')) return
        event.preventDefault()
        handleClick()
      }}
      onMouseDown={editing ? undefined : startScrub}
      onClick={editing ? undefined : handleClick}
      className="min-h-7 flex items-center justify-between px-2 rounded-[3px] text-[13px] tabular-nums select-none"
      style={{
        width: `max(${widthPx}px, calc(5ch + 30px))`,
        background: 'rgba(0,0,0,0.3)',
        cursor: editing ? 'text' : 'ew-resize',
        color: color ?? (value != null ? 'var(--text)' : 'var(--text-dim)'),
        border: editing ? '1px solid rgba(0,0,0,0.2)' : '1px solid transparent',
      }}
    >
      {editing ? (
        <input
          ref={inputRef}
          aria-label={label}
          type="number"
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== 'Escape') return
            e.preventDefault()
            e.stopPropagation()
            restoreFocus.current = Boolean(label)
            if (e.key === 'Enter') commitEdit()
            else closeEdit()
          }}
          className="w-full bg-transparent border-none outline-none text-[13px] text-inherit"
          style={{ padding: 0 }}
          min={min}
          max={max}
        />
      ) : (
        <span>
          {value != null ? formatValue(value) : placeholder}
          {suffix}
        </span>
      )}
      <SortFour size={11} theme="outline" fill="currentColor" style={{ transform: 'rotate(90deg)', opacity: 0.35 }} />
    </div>
  )
}
