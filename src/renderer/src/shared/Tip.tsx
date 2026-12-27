import { CloseSmall } from '@icon-park/react'
import type { KeyboardEvent, ReactNode } from 'react'

interface TipProps {
  children: ReactNode
  /** Renders the close glyph. Persistence is the caller's (see DismissibleTip). */
  onDismiss?: () => void
  /** Accessible name and tooltip of the close glyph. */
  dismissLabel?: string
  /** 'warn' swaps the gold for the warning orange. */
  tone?: 'accent' | 'warn'
}

const TONES = {
  accent: 'var(--accent)',
  warn: 'var(--warn)',
}

/** The tinted "i" note box used for hints across the app. */
export function Tip({ children, onDismiss, dismissLabel, tone = 'accent' }: TipProps): JSX.Element {
  const color = TONES[tone]
  return (
    <div
      className="flex items-center gap-2 px-2.5 py-1.5 rounded text-[12px]"
      style={{
        background: `color-mix(in srgb, ${color} 10%, transparent)`,
        border: `1px solid color-mix(in srgb, ${color} 15%, transparent)`,
        color,
      }}
    >
      <span
        aria-hidden
        className="flex items-center justify-center rounded-full text-[9px] font-bold shrink-0"
        style={{ width: 14, height: 14, background: color, color: 'var(--bg-solid)' }}
      >
        {tone === 'warn' ? '!' : 'i'}
      </span>
      <span className="flex-1">{children}</span>
      {onDismiss && (
        <CloseSmall
          size={12}
          theme="outline"
          fill="currentColor"
          className="cursor-pointer opacity-60 hover:opacity-100 shrink-0"
          role="button"
          tabIndex={0}
          title={dismissLabel}
          aria-label={dismissLabel}
          onClick={onDismiss}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            onDismiss()
          }}
        />
      )}
    </div>
  )
}
