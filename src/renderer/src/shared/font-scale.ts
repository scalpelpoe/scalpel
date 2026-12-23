/** Inline-style twin of the postcss font-scale rewrite (postcss.config.js): inline
 *  styles never pass through PostCSS, so px font sizes set from JS go through here
 *  to follow the accessibility fontScale setting. */
export function scaledPx(px: number): string {
  const size = px <= 12 ? `var(--ui-${px < 11 ? 'meta' : 'label'}, ${px}px)` : `${px}px`
  return `calc(${size} * var(--font-scale, 1))`
}
