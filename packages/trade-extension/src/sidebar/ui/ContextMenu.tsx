import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

/**
 * Scalpel's ContextMenu (src/renderer/src/components/primitives/ContextMenu.tsx), same API,
 * classes and theme tokens, rebuilt for Shadow DOM. The root one dismisses on any document
 * pointerdown whose `target` is outside the menu; inside a shadow root that target is
 * retargeted to the host, so every click on a menu row would close the menu before it
 * fires. Here "inside" is decided from the event's composed path.
 */

const MENU_CHROME = 'bg-bg-card-translucent border border-border rounded-[22px] shadow-lg'

export interface ContextMenuItem {
  label: string
  onClick: () => void
  disabled?: boolean
  /** Destructive row: drawn in the danger color. */
  danger?: boolean
}

export interface ContextMenuDivider {
  divider: true
}

export type ContextMenuEntry = ContextMenuItem | ContextMenuDivider

const isDivider = (e: ContextMenuEntry): e is ContextMenuDivider => 'divider' in e

/**
 * Like the root useDismissOnOutside, but shadow-safe: uses composedPath() instead of event.target.
 * `anchor` is the popover's own trigger, which toggles it itself; without one, any element marked
 * `data-dismiss-anchor` counts as inside.
 */
export function useDismissOnOutside(
  ref: RefObject<HTMLElement | null>,
  onDismiss: () => void,
  enabled = true,
  anchor?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!enabled) return
    const doc = ref.current?.ownerDocument ?? document
    const inside = (e: Event) => {
      const el = ref.current
      if (!el) return true
      const path = e.composedPath()
      if (path.includes(el)) return true
      if (anchor) return anchor.current !== null && path.includes(anchor.current)
      return path.some((n) => n instanceof Element && n.hasAttribute('data-dismiss-anchor'))
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!inside(e)) onDismiss()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onDismiss()
      }
    }
    doc.addEventListener('pointerdown', onPointerDown, true)
    doc.addEventListener('keydown', onKey, true)
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true)
      doc.removeEventListener('keydown', onKey, true)
    }
  }, [enabled, onDismiss, ref, anchor])
}

/** Only one menu is open at a time: opening one closes the last. */
let closeOpenMenu: (() => void) | null = null

interface Props {
  /** Viewport coordinates (the menu is position: fixed). */
  x: number
  y: number
  items: ContextMenuEntry[]
  onClose: () => void
  radius?: number
  /** The trigger: clicks on it are not "outside", and focus returns to it on Escape or a pick. */
  anchor?: RefObject<HTMLElement | null>
}

const rowsOf = (menu: HTMLElement | null): HTMLButtonElement[] =>
  menu ? [...menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')] : []

const focusIn = (el: HTMLElement | null) => {
  const target = el?.matches('button') ? el : el?.querySelector('button')
  ;(target as HTMLElement | null | undefined)?.focus()
}

const GAP_PX = 8
const DEFAULT_RADIUS_PX = 14

export function ContextMenu({ x, y, items, onClose, radius = DEFAULT_RADIUS_PX, anchor }: Props): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    closeOpenMenu?.()
    const mine = () => closeRef.current()
    closeOpenMenu = mine
    rowsOf(ref.current)[0]?.focus()
    return () => {
      if (closeOpenMenu === mine) closeOpenMenu = null
    }
  }, [])

  /** Close from the keyboard or a pick: focus goes back to the trigger. */
  const closeAndReturn = () => {
    onClose()
    focusIn(anchor?.current ?? null)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const rows = rowsOf(ref.current)
    if (rows.length === 0) return
    const root = ref.current?.getRootNode() as Document | ShadowRoot | undefined
    const i = rows.indexOf(root?.activeElement as HTMLButtonElement)
    const go = (n: number) => {
      e.preventDefault()
      rows[(n + rows.length) % rows.length].focus()
    }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i < 0 ? rows.length - 1 : i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(rows.length - 1)
    else if (e.key === 'Tab') {
      e.preventDefault()
      closeAndReturn()
    }
  }
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const win = el.ownerDocument.defaultView ?? window
    let left = x
    let top = y
    if (left + r.width > win.innerWidth - GAP_PX) left = x - r.width
    if (top + r.height > win.innerHeight - GAP_PX) top = win.innerHeight - r.height - GAP_PX
    if (top < GAP_PX) top = GAP_PX
    if (left < GAP_PX) left = GAP_PX
    setPos({ left, top })
  }, [x, y])

  useDismissOnOutside(ref, onClose, true, anchor)

  useEffect(() => {
    // Escape is caught at the document by useDismissOnOutside; also hand focus back.
    const doc = ref.current?.ownerDocument ?? document
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') focusIn(anchor?.current ?? null)
    }
    doc.addEventListener('keydown', onKey, true)
    return () => doc.removeEventListener('keydown', onKey, true)
  }, [anchor])

  return (
    <div
      ref={ref}
      role="menu"
      onKeyDown={onKeyDown}
      className={`fixed ${MENU_CHROME} p-1 flex flex-col gap-px text-text z-[200] min-w-[160px]`}
      style={{ left: pos.left, top: pos.top, borderRadius: radius }}
    >
      {items.map((entry, i) =>
        isDivider(entry) ? (
          <div key={`d${i}`} className="my-1 h-px bg-border" aria-hidden />
        ) : (
          <button
            key={entry.label}
            type="button"
            role="menuitem"
            className={[
              '!bg-transparent text-left text-xs px-2 py-1.5 rounded w-full',
              entry.danger ? 'text-danger' : '',
              entry.disabled ? 'opacity-40 cursor-not-allowed' : 'hover:!bg-bg-hover cursor-pointer',
            ].join(' ')}
            disabled={entry.disabled}
            tabIndex={-1}
            onClick={() => {
              if (entry.disabled) return
              closeAndReturn()
              entry.onClick()
            }}
          >
            {entry.label}
          </button>
        ),
      )}
    </div>
  )
}
