import { useEffect, useState } from 'react'

/** False while the overlay is closed or hidden by an alt-tab. The page can't tell by itself: the window only
 *  turns transparent. True on mount, because a view only mounts when the overlay opens it. */
export function useOverlayOnScreen(): boolean {
  const [onScreen, setOnScreen] = useState(true)
  useEffect(() => window.api.onOverlayOnScreen(setOnScreen), [])
  return onScreen
}
