import { m } from '@shared/paraglide/messages.js'

export const LOOSEN_STEPS = [10, 20, 30] as const

const BUTTON =
  'border-none px-3 py-[7px] text-xs font-semibold bg-white/[0.08] text-text enabled:hover:bg-bg-hover disabled:opacity-50 disabled:cursor-default focus-visible:ring-2 focus-visible:ring-accent'

function title(statCount: number): string {
  if (statCount === 0) return m.price_check_no_listings()
  if (statCount === 1) return m.price_check_no_match_one()
  if (statCount === 2) return m.price_check_no_match_two()
  return m.price_check_no_match_many({ count: statCount })
}

/** An empty result, with the changes most likely to find something. Each one searches right away. */
export function NoListings({
  statCount,
  canLoosen,
  onLoosen,
  widen,
  disabled,
}: {
  /** How many stats the search that found nothing asked for. */
  statCount: number
  /** Whether loosening by this much would change any value. */
  canLoosen: (percent: number) => boolean
  onLoosen: (percent: number) => void
  /** Adds the kind of seller the search leaves out, if there is one. */
  widen?: { label: string; onClick: () => void }
  disabled: boolean
}): JSX.Element {
  const loosenable = LOOSEN_STEPS.some(canLoosen)
  return (
    <div className="flex shrink-0 flex-col items-center gap-[10px] px-1 pt-2 pb-3 text-center">
      <div role="status" className="text-sm font-semibold text-text">
        {title(statCount)}
      </div>
      {(loosenable || widen) && (
        <div className="flex flex-wrap justify-center gap-[6px]">
          {loosenable && (
            <div className="flex gap-px overflow-hidden rounded">
              <span className="flex items-center bg-white/[0.04] px-[10px] text-xs text-text-dim">
                {m.price_check_loosen_by()}
              </span>
              {LOOSEN_STEPS.map((percent) => (
                <button
                  key={percent}
                  type="button"
                  aria-label={m.price_check_loosen_percent({ percent })}
                  disabled={disabled || !canLoosen(percent)}
                  onClick={() => onLoosen(percent)}
                  className={`${BUTTON} rounded-none tabular-nums focus-visible:ring-inset`}
                >
                  {percent}%
                </button>
              ))}
            </div>
          )}
          {widen && (
            <button type="button" disabled={disabled} onClick={widen.onClick} className={`${BUTTON} rounded`}>
              {widen.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
