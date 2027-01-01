import { Attention, CloseSmall, Info } from '@icon-park/react'
import type { KeyboardEvent, ReactNode } from 'react'

interface TipProps {
  children: ReactNode
  /** Renders the close glyph. Persistence is the caller's (see DismissibleTip). */
  onDismiss?: () => void
  /** Accessible name and tooltip of the close glyph. */
  dismissLabel?: string
  /** 'warn' swaps the gold "i" for an orange "!". */
  tone?: 'accent' | 'warn'
}

/** The inset "i" note box used for hints across the app. Only the icon is colored, so a hint stays quieter than the controls around it. */
export function Tip({ children, onDismiss, dismissLabel, tone = 'accent' }: TipProps): JSX.Element {
  const Icon = tone === 'warn' ? Attention : Info
  return (
    <div className="flex items-start gap-2 px-2.5 py-[7px] rounded bg-black/20 text-[12px] leading-[18px] text-text">
      <Icon
        size={14}
        theme="outline"
        fill="currentColor"
        aria-hidden
        className={`flex items-center h-[18px] shrink-0 ${tone === 'warn' ? 'text-[color:var(--warn)]' : 'text-accent'}`}
      />
      <span className="flex-1 min-w-0">{children}</span>
      {onDismiss && (
        <CloseSmall
          size={14}
          theme="outline"
          fill="currentColor"
          className="flex items-center h-[18px] shrink-0 cursor-pointer text-text-dim hover:text-text"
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
