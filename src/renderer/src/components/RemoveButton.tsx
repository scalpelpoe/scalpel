import { CloseSmall } from '@icon-park/react'

export function RemoveButton({
  onClick,
  label,
  disabled,
}: {
  onClick: () => void
  /** Accessible name and tooltip, for callers without surrounding context. */
  label?: string
  disabled?: boolean
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="flex items-center justify-center w-5 h-5 shrink-0 rounded bg-white/[0.06] border-none cursor-pointer text-text-dim p-0 enabled:hover:bg-[color:color-mix(in_srgb,var(--danger)_20%,transparent)] enabled:hover:text-text disabled:opacity-40 disabled:cursor-default"
    >
      <CloseSmall size={14} theme="outline" fill="currentColor" className="flex" />
    </button>
  )
}
