import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { Info } from '@icon-park/react'
import { HoverTooltip } from '@renderer/shared/HoverTooltip'
import { Toggle } from '../Toggle'

/**
 * Settings-row toggle styled to match `SettingSelectBox` so they line up in a
 * grid. By default the label is a heading above the box (Yes/No on the left,
 * Toggle on the right). Pass `inlineLabel` for a compact single-row variant: the
 * label sits inside the box where the Yes/No readout would be, with an optional
 * `hint` line under it. In the default variant `hint` is an (i) icon beside the
 * label that shows the text on hover.
 */
export function SettingToggleBox({
  label,
  checked,
  onChange,
  inlineLabel = false,
  hint,
  action,
  disabled = false,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
  inlineLabel?: boolean
  /** Extra description: a dim line under an inline label, else a hover (i) icon. */
  hint?: string
  /** A control shown left of the toggle. */
  action?: ReactNode
  disabled?: boolean
}): JSX.Element {
  const hintId = useId()
  const flip = (): void => {
    if (!disabled) onChange(!checked)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    if (!e.repeat) flip()
  }
  if (inlineLabel) {
    return (
      <div
        className="setting-box mt-[2px] min-h-[40px]"
        style={disabled ? { cursor: 'default' } : undefined}
        role="switch"
        aria-checked={checked}
        aria-disabled={disabled || undefined}
        aria-label={label}
        aria-describedby={hint ? hintId : undefined}
        tabIndex={disabled ? -1 : 0}
        onClick={flip}
        onKeyDown={onKeyDown}
      >
        {hint ? (
          <div className="min-w-0 mr-3">
            <div className="value">{label}</div>
            <div id={hintId} className="text-[10px] text-text-dim mt-[2px]">
              {hint}
            </div>
          </div>
        ) : (
          <span className="value">{label}</span>
        )}
        {/* Stop bubbling so the box doesn't also flip when the user clicks the toggle or uses the action. */}
        <div
          className="flex shrink-0 items-center gap-2"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {action}
          <Toggle checked={checked} disabled={disabled} onChange={onChange} />
        </div>
      </div>
    )
  }
  return (
    <section>
      {hint ? (
        <div>
          <label>{label}</label>
          <HoverTooltip
            text={<div className="w-[240px] whitespace-normal font-normal">{hint}</div>}
            className="ml-1 align-middle -top-px"
          >
            <Info size={12} theme="outline" fill="currentColor" className="flex shrink-0 text-text-dim" />
          </HoverTooltip>
          <span id={hintId} className="sr-only">
            {hint}
          </span>
        </div>
      ) : (
        <label>{label}</label>
      )}
      <div
        className="setting-box mt-[2px] min-h-[40px]"
        style={disabled ? { cursor: 'default' } : undefined}
        onClick={flip}
        role="button"
        aria-label={label}
        aria-pressed={checked}
        aria-describedby={hint ? hintId : undefined}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={onKeyDown}
        aria-disabled={disabled || undefined}
      >
        <span className={disabled ? 'value dim' : 'value'}>{checked ? 'Yes' : 'No'}</span>
        {/* Stop bubbling so the box doesn't also flip when the user clicks the toggle or uses the action. */}
        <div
          className="flex shrink-0 items-center gap-2"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {action}
          <Toggle checked={checked} disabled={disabled} onChange={onChange} />
        </div>
      </div>
    </section>
  )
}
