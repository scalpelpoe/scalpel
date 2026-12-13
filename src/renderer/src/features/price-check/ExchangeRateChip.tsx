import { useEffect, useState } from 'react'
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
  const [hovered, setHovered] = useState(false)
  const count = rates.length

  useEffect(() => {
    if (count < 2 || hovered) return
    const timer = setInterval(() => setTick((t) => t + 1), ROTATE_MS)
    return () => clearInterval(timer)
  }, [count, hovered])

  if (count === 0) return null
  const activeIndex = tick % count
  const active = rates[activeIndex]

  return (
    <div
      className="exchange-rate-chip grid bg-black/30 rounded-full px-2 py-[3px] text-[11px] font-[inherit] relative cursor-default"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Every rate shares one grid cell, so the pill keeps the widest rate's width. */}
      {rates.map((rate, i) => (
        <div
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
        </div>
      ))}
      <div
        className="exchange-rate-tooltip"
        style={{
          position: 'absolute',
          top: '100%',
          right: 0,
          marginTop: 6,
          padding: '8px 10px',
          background: 'var(--bg-card)',
          border: '1px solid var(--border)',
          borderRadius: 4,
          fontSize: scaledPx(10),
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          opacity: 0,
          transition: 'opacity 0.15s ease',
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
    </div>
  )
}
