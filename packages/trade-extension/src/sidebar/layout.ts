export type SidebarSide = 'left' | 'right'

/** Width of the collapsed sidebar: the icon rail stays visible and keeps its space. */
export const RAIL_WIDTH = 44
export const MIN_WIDTH = 280
export const MAX_WIDTH = 560

export function clampSidebarWidth(w: number): number {
  if (!Number.isFinite(w)) return MIN_WIDTH
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w)))
}

/** Space the page gives up on the docked side. */
export function offsetFor(width: number, collapsed: boolean): number {
  return collapsed ? RAIL_WIDTH : clampSidebarWidth(width)
}

const PROP: Record<SidebarSide, 'margin-left' | 'margin-right'> = { left: 'margin-left', right: 'margin-right' }

/**
 * Docks the sidebar by giving the page a margin on that side (the page reflows narrower,
 * the panel never covers it). The margin goes on <body>, the one container all three
 * trade sites share. Returns an undo that restores exactly the inline value and priority
 * that were there before, and leaves any other inline change the page made alone.
 */
export function applyPageOffset(doc: Document, side: SidebarSide, width: number, collapsed: boolean): () => void {
  const el = doc.body
  if (!el) return () => {}
  const prop = PROP[side]
  const prevAttr = el.getAttribute('style')
  const prevValue = el.style.getPropertyValue(prop)
  const prevPriority = el.style.getPropertyPriority(prop)
  el.style.setProperty(prop, `${offsetFor(width, collapsed)}px`, 'important')
  const ours = el.getAttribute('style')
  let done = false
  return () => {
    if (done) return
    done = true
    // Untouched since we set it: put the attribute back byte for byte.
    if (el.getAttribute('style') === ours) {
      if (prevAttr === null) el.removeAttribute('style')
      else el.setAttribute('style', prevAttr)
      return
    }
    // The page changed other inline styles meanwhile: restore just our property.
    if (prevValue) el.style.setProperty(prop, prevValue, prevPriority)
    else el.style.removeProperty(prop)
    if (prevAttr === null && el.style.length === 0) el.removeAttribute('style')
  }
}
