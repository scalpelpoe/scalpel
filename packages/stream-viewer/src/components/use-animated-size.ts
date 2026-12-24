import { type RefObject, useLayoutEffect, useRef } from 'react'

const RESIZE: KeyframeAnimationOptions = { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' }

interface Size {
  width: string
  height: string
}

/** Local pixels, so a zoomed player measures right. */
function sizeOf(el: HTMLElement): Size {
  const { width, height } = getComputedStyle(el)
  return { width, height }
}

/** Grows or shrinks the panel when `tab` changes. CSS transitions can't: the height is automatic on most tabs,
 *  and they would start from the new tab's natural height rather than the one on screen. Call the returned
 *  function right before the switch, while the old size can still be measured. */
export function useAnimatedSize(panel: RefObject<HTMLElement>, tab: string): () => void {
  const before = useRef<Size | null>(null)
  const running = useRef<Animation[]>([])

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on the switch only.
  useLayoutEffect(() => {
    const el = panel.current
    const from = before.current
    before.current = null
    for (const animation of running.current) animation.cancel()
    running.current = []
    if (!el?.animate || !from || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const to = sizeOf(el)
    if (to.width === from.width && to.height === from.height) return
    const fixed = { flex: 'none' }
    running.current = [el.animate([{ ...from, ...fixed }, { ...to, ...fixed }], RESIZE)]
    // No scrollbar while the content is briefly taller than the panel.
    const body = el.querySelector('.ssv-panel-body')
    if (body) running.current.push(body.animate([{ overflow: 'hidden' }, { overflow: 'hidden' }], RESIZE))
  }, [tab])

  return () => {
    before.current = panel.current && sizeOf(panel.current)
  }
}
