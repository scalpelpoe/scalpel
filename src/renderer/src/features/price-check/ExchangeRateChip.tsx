import { useEffect, useId, useState } from 'react'
import { scaledPx } from '@renderer/shared/font-scale'
import { CurrencyIcon } from '../../shared/CurrencyIcon'
import { formatPrice } from '../../shared/utils'

const ROTATE_MS = 3000

export interface ExchangeRate {
  /** Trade-API currency key, e.g. "exalted". */
  currency: string
  /** Units of `currency` per 1 divine. */
  perDivine: number
}

/** Whole numbers read best in the chip, but a single-digit rate loses too much to rounding. */
function formatRate(value: number): string {
  return value >= 10 ? String(Math.round(value)) : formatPrice(value)
}

/** "N currency = 1 divine" pill with a hover table of divine tenths. Given more
 *  than one rate it crossfades between them, holding still while hovered so the
 *  table doesn't change under the reader. */
export function ExchangeRateChip({ rates }: { rates: ExchangeRate[] }): JSX.Element | null {
  const [tick, setTick] = useState(0)
  const [open, setOpen] = useState(false)
  const tableId = useId()
  useEffect(() => {
    if (!open) return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [open])
  const count = rates.length

  useEffect(() => {
    if (count < 2 || open) return
    const timer = setInterval(() => setTick((t) => t + 1), ROTATE_MS)
    return () => clearInterval(timer)
  }, [count, open])

  if (count === 0) return null
  const activeIndex = tick % count
  const active = rates[activeIndex]

  return (
    <div
      className="exchange-rate-chip relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={() => setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? tableId : undefined}
        className="grid bg-black/30 rounded-full px-2 py-[3px] text-[12px] leading-normal"
        // Hovering already opened the table, so a mouse click keeps it open. Keyboard
        // activation arrives as a click with detail 0 and toggles.
        onClick={(e) => {
          const byMouse = e.detail > 0
          setOpen((v) => byMouse || !v)
        }}
      >
        {/* Every rate shares one grid cell, so the pill keeps the widest rate's width. */}
        {rates.map((rate, i) => (
          <span
            key={rate.currency}
            aria-hidden={i !== activeIndex}
            className="flex items-center justify-center gap-[3px] transition-opacity duration-300"
            style={{ gridArea: '1 / 1', opacity: i === activeIndex ? 1 : 0 }}
          >
            <CurrencyIcon name={rate.currency} className="w-3 h-3" />
            <span className="font-semibold">{formatRate(rate.perDivine)}</span>
            <span className="text-text-dim">=</span>
            <span className="font-semibold">1</span>
            <CurrencyIcon name="divine" className="w-3 h-3" />
          </span>
        ))}
      </button>
      {open && (
        <div
          id={tableId}
          className="exchange-rate-tooltip"
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            padding: '8px 10px',
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: 4,
            fontSize: scaledPx(12),
            whiteSpace: 'nowrap',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            zIndex: 10,
          }}
        >
          {Array.from({ length: 10 }, (_, i) => {
            const div = (i + 1) / 10
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-dim)', minWidth: 28, textAlign: 'right' }}>{div.toFixed(1)}</span>
                <CurrencyIcon name="divine" className="w-[10px] h-[10px]" />
                <span style={{ color: 'var(--text-dim)', margin: '0 2px' }}>=</span>
                <span style={{ color: 'var(--text)', fontWeight: 600, minWidth: 24, textAlign: 'right' }}>
                  {formatRate(active.perDivine * div)}
                </span>
                <CurrencyIcon name={active.currency} className="w-[10px] h-[10px]" />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
