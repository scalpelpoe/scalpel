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

// Desktop plugins inject unprefixed Tailwind 3 CSS into the host document.
// Both sheets must compose the same transform, in either load order. Otherwise
// a shared class applies v4's individual translate/rotate/scale AND v3's transform.
const pluginTransform =
  'translate(var(--tw-translate-x), var(--tw-translate-y)) rotate(var(--tw-rotate)) ' +
  'skewX(var(--tw-skew-x)) skewY(var(--tw-skew-y)) scaleX(var(--tw-scale-x)) scaleY(var(--tw-scale-y))'
const pluginTransforms = {
  postcssPlugin: 'scalpel-plugin-transforms',
  Once(root) {
    root.walkDecls(/^(translate|rotate|scale|transform)$/, (decl) => {
      const selector = decl.parent.selector
      if (!selector) return
      // Match the generated declaration as well as the utility. A custom class
      // such as .scale-label can have an unrelated transform of its own.
      if (decl.prop === 'translate' && !decl.value.startsWith('var(--tw-translate-x)')) return
      if (decl.prop === 'transform' && (selector !== '.transform' || !decl.value.startsWith('var(--tw-rotate-x,'))) return
      if (decl.prop === 'rotate') {
        if (!/(?:^\.|\\:)-?rotate-(?:\d+|\\\[.+\\\])(?:$|:)/.test(selector)) return
        decl.cloneBefore({ prop: '--tw-rotate' })
      }
      if (decl.prop === 'scale' && !decl.value.startsWith('var(--tw-scale-x)')) {
        if (!/(?:^\.|\\:)-?scale-\\\[.+\\\](?:$|:)/.test(selector)) return
        decl.cloneBefore({ prop: '--tw-scale-x' })
        decl.cloneBefore({ prop: '--tw-scale-y' })
      }
      decl.prop = 'transform'
      decl.value = pluginTransform
    })
  },
}

module.exports = {
  plugins: [require('@tailwindcss/postcss')(), pluginTransforms, fontScale],
}
