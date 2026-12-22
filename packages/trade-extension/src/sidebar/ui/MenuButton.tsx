import { More } from '@icon-park/react'
import { IP } from '@renderer/shared/icon-config'
import { useRef, useState } from 'react'
import { GHOST_ICON_BTN } from './classes'
import { ContextMenu, type ContextMenuEntry } from './ContextMenu'

/** A kebab button that opens a ContextMenu under itself. */
export function MenuButton({
  label,
  items,
  className = '',
}: {
  label: string
  items: ContextMenuEntry[] | (() => ContextMenuEntry[])
  className?: string
}): JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  return (
    <>
      <span ref={anchor} className={`inline-flex ${className}`}>
        <button
          type="button"
          className={GHOST_ICON_BTN}
          aria-label={label}
          title={label}
          aria-haspopup="menu"
          aria-expanded={at !== null}
          onClick={(e) => {
            e.stopPropagation()
            if (at) return setAt(null)
            const r = e.currentTarget.getBoundingClientRect()
            setAt({ x: r.left, y: r.bottom + 4 })
          }}
        >
          <More {...IP} size={14} />
        </button>
      </span>
      {at && (
        <ContextMenu
          x={at.x}
          y={at.y}
          items={typeof items === 'function' ? items() : items}
          onClose={() => setAt(null)}
          anchor={anchor}
        />
      )}
    </>
  )
}
