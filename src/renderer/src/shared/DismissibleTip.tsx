import { useState, useEffect } from 'react'
import { m } from '@shared/paraglide/messages.js'
import { Tip } from './Tip'

const TIP_KEY_PREFIX = 'tip.'
const DISMISS_EVENT = 'scalpel:dismissible-tip-dismissed'

interface DismissibleTipProps {
  /** Unique id for this tip; persists dismissal at `tip.<id>.dismissed` in localStorage.
   * Multiple instances sharing the same id all dismiss together when any one is dismissed. */
  id: string
  children: React.ReactNode
  /** When false, the tip has no close button and ignores any persisted dismissal --
   * it always shows. Defaults to true. */
  dismissible?: boolean
}

export function DismissibleTip({ id, children, dismissible = true }: DismissibleTipProps): JSX.Element | null {
  const key = `${TIP_KEY_PREFIX}${id}.dismissed`
  const [dismissed, setDismissed] = useState(() => dismissible && localStorage.getItem(key) === '1')

  // Sync sibling instances with the same id: when one dismisses, the others hide too
  // without needing a remount. Per-instance useState would otherwise keep them visible
  // until reload.
  useEffect(() => {
    if (!dismissible || dismissed) return
    const handler = (e: Event): void => {
      if ((e as CustomEvent<string>).detail === id) setDismissed(true)
    }
    window.addEventListener(DISMISS_EVENT, handler)
    return () => window.removeEventListener(DISMISS_EVENT, handler)
  }, [id, dismissed, dismissible])

  if (dismissed) return null
  const dismiss = (): void => {
    localStorage.setItem(key, '1')
    setDismissed(true)
    window.dispatchEvent(new CustomEvent(DISMISS_EVENT, { detail: id }))
  }
  return (
    <Tip dismissLabel={m.plugin_dismiss()} onDismiss={dismissible ? dismiss : undefined}>
      {children}
    </Tip>
  )
}
