import { type CSSProperties, type RefObject, useLayoutEffect, useMemo, useState } from 'react'

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n))

/** Sizes for a player this tall. The panel keeps to the same share of the picture up to a 1440px player.
 *  On a small one it shrinks a little faster, because the 100px kept clear for the player's controls
 *  doesn't shrink: the gear tab (about 500px * scale) fits without scrolling from 475px up. Item cards
 *  follow at a gentler rate, so their text stays readable on a small player and a long card still fits. */
export function playerScale(height: number): { panel: number; card: number } {
  const panel = clamp(Math.min(height / 600, (height - 100) / 500), 0.75, 2.4)
  const card = Math.max(0.9, 1 + (panel - 1.2) * 0.6)
  return { panel: Math.round(panel * 100) / 100, card: Math.round(card * 100) / 100 }
}

/** The scales as CSS variables, kept current as the player resizes (theatre mode, fullscreen).
 *  Measured on the overlay, which fills the player. Null until measured; styles.css has defaults. */
export function usePlayerScale(inside: RefObject<HTMLElement>): CSSProperties | null {
  const [scale, setScale] = useState<{ panel: number; card: number } | null>(null)
  useLayoutEffect(() => {
    const overlay = inside.current?.parentElement
    if (!overlay) return
    const measure = (): void => {
      if (overlay.clientHeight === 0) return
      const next = playerScale(overlay.clientHeight)
      setScale((now) => (now?.panel === next.panel && now.card === next.card ? now : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(overlay)
    return () => observer.disconnect()
  }, [inside])
  return useMemo(
    () => scale && ({ '--ssv-scale': scale.panel, '--ssv-card-scale': scale.card } as CSSProperties),
    [scale],
  )
}
