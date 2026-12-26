import type { TradeActionResult } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'

/** A trade action button's state: in flight, or the last outcome for that listing
 *  (with GGG's message when it failed, so the tooltip survives a remount). */
export type TradeActionStatus = { status: 'pending' } | TradeActionResult

function actionLabel(status: TradeActionStatus['status'] | undefined, instant: boolean): string {
  switch (status) {
    case 'pending':
      return instant ? m.trade_traveling() : m.trade_whispering()
    case 'success':
      return instant ? m.trade_success() : m.trade_whisper_sent()
    case 'failed':
      return m.trade_failed()
    case 'in-demand':
      return m.trade_in_demand()
    default:
      return instant ? m.trade_travel_to_hideout() : m.price_check_whisper()
  }
}

const OUTCOME_BACKGROUND: Partial<Record<TradeActionStatus['status'], string>> = {
  success: 'rgba(40,80,40,0.4)',
  failed: 'rgba(100,35,35,0.4)',
  'in-demand': 'rgba(110,80,20,0.45)',
}

/** The Travel to Hideout / Whisper button, with its outcome as the label. */
export function TradeActionButton({
  action,
  instant,
  label,
  title,
  className = 'px-2 py-[3px] text-[9px]',
  primary = false,
  disabled = false,
  onClick,
}: {
  action: TradeActionStatus | undefined
  /** Instant buyout travels, in-person whispers. */
  instant: boolean
  /** Replaces the label, for a button that does something else first. */
  label?: string
  title?: string
  /** Size classes. */
  className?: string
  /** The app's main button style, until there is an outcome to show. */
  primary?: boolean
  disabled?: boolean
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void
}): JSX.Element {
  const status = action?.status
  const isActing = status === 'pending'
  const outcome = status && OUTCOME_BACKGROUND[status]
  const accent = primary && !outcome
  return (
    <button
      onClick={onClick}
      disabled={isActing || disabled}
      title={title}
      className={`${accent ? 'primary ' : ''}${className} font-semibold border-none rounded-[3px] shrink-0 whitespace-nowrap`}
      style={{
        background: accent ? undefined : (outcome ?? 'rgba(255,255,255,0.06)'),
        color: accent ? undefined : outcome ? '#fff' : 'var(--text-dim)',
        cursor: isActing || disabled ? 'default' : 'pointer',
        opacity: isActing ? 0.6 : 1,
      }}
      onMouseEnter={(e) => {
        if (!isActing && !outcome && !primary) {
          e.currentTarget.style.background = 'rgba(255,255,255,0.12)'
          e.currentTarget.style.color = 'var(--text)'
        }
      }}
      onMouseLeave={(e) => {
        if (!isActing && !outcome && !primary) {
          e.currentTarget.style.background = 'rgba(255,255,255,0.06)'
          e.currentTarget.style.color = 'var(--text-dim)'
        }
      }}
    >
      {label ?? actionLabel(status, instant)}
    </button>
  )
}
