export type Rect = { left: number; top: number; width: number; height: number }

/** Rects of everything visible that is portalled to <body>: dropdowns, menus,
 *  pickers, tooltips. They are drawn outside the panel, so the overlay window
 *  has to cover them, but they do not all take clicks -- hit testing keeps its
 *  own list. Nodes parked at opacity 0 (the price sparkline) and full-window
 *  click catchers draw nothing. */
export function portalRects(root: Element | null): Rect[] {
  const rects: Rect[] = []
  const add = (el: Element): void => {
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return
    if (r.width >= window.innerWidth && r.height >= window.innerHeight) return
    const style = getComputedStyle(el)
    if (style.opacity === '0' || style.visibility === 'hidden') return
    rects.push({ left: r.left, top: r.top, width: r.width, height: r.height })
  }
  for (const el of document.body.children) if (el !== root) add(el)
  return rects
}

/** Smallest box, in game coordinates, that shows the panels and what floats
 *  over them. Only the panels set its left and top edges: floating nodes sit at
 *  fixed window coordinates, so a window that moved to follow one would carry it
 *  along and chase it to the edge of the screen. */
export function viewportFor(
  game: { gameWidth: number; gameHeight: number; originX: number; originY: number },
  panels: Rect[],
  floating: Rect[],
  margin: number,
): { x: number; y: number; width: number; height: number } | null {
  const drawn = panels.filter((r) => r.width > 0 && r.height > 0)
  if (drawn.length === 0) return null
  const all = [...drawn, ...floating]
  const x = Math.max(0, Math.floor(game.originX + Math.min(...drawn.map((r) => r.left)) - margin))
  const y = Math.max(0, Math.floor(game.originY + Math.min(...drawn.map((r) => r.top)) - margin))
  const right = Math.ceil(game.originX + Math.max(...all.map((r) => r.left + r.width)) + margin)
  const bottom = Math.ceil(game.originY + Math.max(...all.map((r) => r.top + r.height)) + margin)
  return { x, y, width: Math.min(game.gameWidth, right) - x, height: Math.min(game.gameHeight, bottom) - y }
}
