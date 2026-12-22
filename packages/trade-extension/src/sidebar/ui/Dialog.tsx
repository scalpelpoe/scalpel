import { type ReactNode, useEffect, useRef } from 'react'

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'

const activeIn = (el: HTMLElement): Element | null => (el.getRootNode() as Document | ShadowRoot).activeElement

/**
 * Modal card over the sidebar panel, styled as the app's modals (GameSwitchModal). Escape or a backdrop click cancels. Tab stays inside the
 * card, and focus goes back to whatever had it (the menu trigger, usually) on close.
 */
export function Dialog({
  title,
  onClose,
  children,
  actions,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  actions?: ReactNode
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const before = activeIn(el)
    const first = el.querySelector<HTMLElement>('input, textarea, button:not([data-dialog-close])')
    first?.focus()
    return () => {
      // After the closing key event is done: a keypress landing on a refocused button would click it.
      if (before instanceof HTMLElement) setTimeout(() => before.isConnected && before.focus(), 0)
    }
  }, [])
  return (
    <div
      className="absolute inset-0 z-[100] flex items-start justify-center bg-black/60 px-[10px] pt-[56px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-h-[calc(100%-72px)] overflow-y-auto bg-bg-card border border-border rounded p-4 flex flex-col gap-3 wb-pop-in"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            onClose()
            return
          }
          if (e.key !== 'Tab' || !ref.current) return
          const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
          if (items.length === 0) return
          const i = items.indexOf(activeIn(ref.current) as HTMLElement)
          const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
          e.preventDefault()
          items[next].focus()
        }}
      >
        <h2 className="text-accent text-sm font-bold">{title}</h2>
        {children}
        {actions && <div className="flex justify-end gap-2">{actions}</div>}
      </div>
    </div>
  )
}
