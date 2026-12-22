import type { ReactNode } from 'react'

export function Notice({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode
  title: string
  /** Optional -- notices whose title says it all (the search view) omit it. */
  body?: string
  action?: { label: string; onClick: () => void; disabled?: boolean }
}): JSX.Element {
  return (
    <div className="p-6 text-center text-text-dim">
      <div className="text-[32px] mb-3 flex justify-center">{icon}</div>
      <div className="text-text font-semibold mb-1.5">{title}</div>
      {body && <div className="text-xs">{body}</div>}
      {action && (
        <button
          className="primary mt-4 px-5 py-[8px] text-[12px] font-semibold disabled:opacity-40 disabled:cursor-default"
          disabled={action.disabled}
          onClick={action.onClick}
        >
          {action.label}
        </button>
      )}
    </div>
  )
}
