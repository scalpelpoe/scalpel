import { CheckOne, Down, Up } from '@icon-park/react'
import { Button } from '../../components/primitives/Button'
import { IP } from '../../shared/constants'
import { m } from '@shared/paraglide/messages.js'
import { formatTierLabel } from './constants'
import type { AuditSide, AuditState } from './useAuditState'

const TINT = { above: 'var(--match)', below: 'var(--danger)' }

function MoveSide({ side, busy, fromHidden }: { side: AuditSide; busy: boolean; fromHidden: boolean }): JSX.Element {
  const { name, items, targets, target, result } = side
  const tint = TINT[name]
  const Arrow = name === 'above' ? Up : Down
  // Moving into a hidden tier makes the items stop dropping on screen, so the
  // button says that instead of reading like any other move.
  const hides = target?.visibility === 'Hide' && !fromHidden

  return (
    <div
      className="min-w-0 rounded p-2 flex flex-col justify-between gap-[6px] min-h-[62px]"
      style={{ background: result ? 'rgba(0,0,0,0.25)' : `color-mix(in srgb, ${tint} 14%, transparent)` }}
    >
      {result ? (
        <>
          <div
            role="status"
            className={`flex items-start gap-1 text-[11px] leading-[1.35] font-semibold ${result.ok ? 'text-text' : 'text-danger'}`}
          >
            {result.ok && <CheckOne size={13} {...IP} className="shrink-0 mt-px text-match" />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{result.message}</span>
          </div>
          {(side.undo || result.canRetry) && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => void (side.undo ?? side.move)()} disabled={busy}>
                {side.undo ? m.audit_undo() : m.audit_retry()}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex items-center gap-1 text-[12px] font-semibold text-text">
            <Arrow size={13} {...IP} className="shrink-0" style={{ color: tint }} />
            {name === 'above'
              ? m.audit_count_above({ count: items.length })
              : m.audit_count_below({ count: items.length })}
          </div>
          {target ? (
            <div className="flex items-stretch gap-[6px]">
              <select
                value={target.blockIndex}
                aria-label={m.audit_target_tier()}
                onChange={(e) => side.setTarget(Number(e.target.value))}
                disabled={targets.length <= 1}
                className="text-[11px] rounded flex-1 min-w-0 text-ellipsis"
                style={{ padding: '4px 22px 4px 8px' }}
              >
                {targets.map((s) => (
                  <option key={s.blockIndex} value={s.blockIndex}>
                    {formatTierLabel(s.tier)}
                    {s.visibility === 'Hide' ? ` ${m.audit_hidden_marker()}` : ''}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant={hides ? 'danger' : 'primary'}
                onClick={() => void side.move()}
                disabled={busy || items.length === 0}
              >
                <span className="font-semibold whitespace-nowrap">
                  {hides ? m.audit_hide() : name === 'above' ? m.audit_move_up() : m.audit_move_down()}
                </span>
              </Button>
            </div>
          ) : (
            <span className="text-[11px] text-text-dim py-1">
              {name === 'above' ? m.audit_no_higher() : m.audit_no_lower()}
            </span>
          )}
        </>
      )}
    </div>
  )
}

/** What the split does, pinned under the slider so it stays in reach however long
 *  the tier is. Same height with and without a split, so the list never jumps. */
export function MoveBar({ state, fromHidden }: { state: AuditState; fromHidden: boolean }): JSX.Element {
  const { above, below, active, busy, mode } = state
  if (!active) {
    return (
      <div className="min-h-[62px] rounded bg-black/20 flex items-center justify-center px-3 text-center text-[11px] text-text-dim">
        {mode === 'price' ? m.audit_hint_price() : mode === 'dust' ? m.audit_hint_dust() : m.audit_hint_both()}
      </div>
    )
  }
  return (
    <div className="grid grid-cols-2 gap-[6px]">
      <MoveSide side={above} busy={busy} fromHidden={fromHidden} />
      <MoveSide side={below} busy={busy} fromHidden={fromHidden} />
    </div>
  )
}
