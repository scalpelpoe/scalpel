// Accessibility font scale: every absolute font-size / line-height (px or rem) in the
// renderer's CSS - Tailwind's text-[11px] / text-xs / leading-* utilities and
// styles.css alike - is multiplied by --font-scale, which apply-theme.ts sets on :root
// from the fontScale setting. Relative units (em, %, unitless line-height) already
// follow the scaled parent, so they are left alone.
const ABSOLUTE = /^(-?\d*\.?\d+)(px|rem)$/
const fontScale = () => ({
  postcssPlugin: 'scalpel-font-scale',
  Declaration(decl) {
    // Tailwind 4 puts named font sizes in theme variables and derives
    // numbered leading utilities from the same spacing scale as margins.
    if (/^--text-\w+$/.test(decl.prop) || ['font-size', 'line-height', '--tw-leading'].includes(decl.prop)) {
      scaleDecl(decl)
    }
  },
})
fontScale.postcss = true

function scaleDecl(decl) {
  if (/^calc\(var\(--spacing\) \* [\d.]+\)$/.test(decl.value)) {
    decl.value = `calc(${decl.value} * var(--font-scale, 1))`
    return
  }
  const m = ABSOLUTE.exec(decl.value.trim())
  if (!m) return
  decl.value = `calc(${m[1]}${m[2]} * var(--font-scale, 1))`
}

module.exports = {
  plugins: [require('@tailwindcss/postcss')(), fontScale],
}
