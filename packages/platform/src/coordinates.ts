/** Map positions relative to an origin, rather than scaling desktop-global
 * coordinates. This also works for mixed-DPI monitors left of the primary. */
export function mapPointBetweenRects(
  point: { x: number; y: number },
  from: { x: number; y: number; width: number; height: number },
  to: { x: number; y: number; width: number; height: number },
): { x: number; y: number } | null {
  if (
    ![point.x, point.y, ...Object.values(from), ...Object.values(to)].every(Number.isFinite) ||
    from.width <= 0 ||
    from.height <= 0 ||
    to.width <= 0 ||
    to.height <= 0
  )
    return null
  return {
    x: to.x + ((point.x - from.x) * to.width) / from.width,
    y: to.y + ((point.y - from.y) * to.height) / from.height,
  }
}

/** Map a rectangle between two spaces that share an origin, the same way
 *  mapPointBetweenRects maps a point. */
export function mapRectBetweenRects(
  rect: { x: number; y: number; width: number; height: number },
  from: { x: number; y: number; width: number; height: number },
  to: { x: number; y: number; width: number; height: number },
): { x: number; y: number; width: number; height: number } | null {
  const origin = mapPointBetweenRects({ x: rect.x, y: rect.y }, from, to)
  if (!origin) return null
  return {
    x: origin.x,
    y: origin.y,
    width: (rect.width * to.width) / from.width,
    height: (rect.height * to.height) / from.height,
  }
}
