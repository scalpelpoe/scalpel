import { Fragment, useEffect, useId, useState } from 'react'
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

/** "N currency = 1 divine" pill with a hover table of divine tenths in every
 *  rate's currency. Given more than one rate the pill crossfades between them,
 *  holding still while the table is open. */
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
            display: 'grid',
            // One grid for the whole table, so every row's columns line up.
            // Icons sit in a plain span, so their size doesn't squash the text labels.
            gridTemplateColumns: `repeat(${2 + count * 3}, auto)`,
            alignItems: 'center',
            gap: '2px 4px',
            zIndex: 10,
          }}
        >
          {Array.from({ length: 10 }, (_, i) => {
            const div = (i + 1) / 10
            return (
              <Fragment key={i}>
                <span style={{ color: 'var(--text-dim)', textAlign: 'right' }}>{div.toFixed(1)}</span>
                <span>
                  <CurrencyIcon name="divine" className="w-[10px] h-[10px]" />
                </span>
                {rates.map((rate) => (
                  <Fragment key={rate.currency}>
                    <span style={{ color: 'var(--text-dim)', margin: '0 2px' }}>=</span>
                    <span style={{ color: 'var(--text)', fontWeight: 600, minWidth: 24, textAlign: 'right' }}>
                      {formatRate(rate.perDivine * div)}
                    </span>
                    <span>
                      <CurrencyIcon name={rate.currency} className="w-[10px] h-[10px]" />
                    </span>
                  </Fragment>
                ))}
              </Fragment>
            )
          })}
        </div>
      )}
    </div>
  )
}
