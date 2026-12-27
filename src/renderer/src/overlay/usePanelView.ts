import { useCallback, useRef, useState } from 'react'
import type { View } from './view'

/** Length of the panel's closing animation. */
const CLOSE_MS = 150

interface PanelView {
  view: View
  /** Switch view from inside the open panel. */
  setView: React.Dispatch<React.SetStateAction<View>>
  /** Show a view from outside the panel (hotkey, radial menu, plugin). Also stops a
   *  close that is still animating, which would otherwise finish on top of it. */
  openView: (view: View) => void
  /** Animate the panel away, then go idle. */
  closeView: (onClosed?: () => void) => void
  closing: boolean
}

export function usePanelView(): PanelView {
  const [view, setView] = useState<View>('idle')
  const [closing, setClosing] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const openView = useCallback((next: View): void => {
    clearTimeout(timer.current)
    setClosing(false)
    setView(next)
  }, [])

  const closeView = useCallback((onClosed?: () => void): void => {
    clearTimeout(timer.current)
    setClosing(true)
    timer.current = setTimeout(() => {
      setClosing(false)
      setView('idle')
      onClosed?.()
    }, CLOSE_MS)
  }, [])

  return { view, setView, openView, closeView, closing }
}
