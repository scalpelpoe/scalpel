import type { Plugin } from 'postcss'

/**
 * Our CSS lives in Shadow DOM on someone else's page, where `rem` follows the page's root
 * font size. Pin every rem to the 16px Tailwind assumes.
 */
export function remToPx(): Plugin {
  return {
    postcssPlugin: 'scalpel-trade-rem-to-px',
    Declaration(decl) {
      if (!decl.value.includes('rem')) return
      decl.value = decl.value.replace(/(-?\d*\.?\d+)rem\b/g, (_, n: string) => `${Number(n) * 16}px`)
    },
  }
}

const ABSOLUTE_SIZE = /^(-?\d*\.?\d+)(px|rem)$/
function scaleDecl(decl: { value: string }) {
  const m = ABSOLUTE_SIZE.exec(decl.value.trim())
  if (!m) return
  decl.value = `calc(${m[1]}${m[2]} * var(--font-scale, 1))`
}

/**
 * Multiplies absolute font-size and line-height values by `--font-scale` (default 1).
 * Mirrors root `postcss.config.js`; unitless line-heights follow the scaled font automatically.
 */
export function fontScale(): Plugin {
  return {
    postcssPlugin: 'scalpel-trade-font-scale',
    Declaration: {
      'font-size': scaleDecl,
      'line-height': scaleDecl,
    },
  }
}

/**
 * Lets Scalpel's own stylesheets (src/renderer/src/styles.css, src/plugin-sdk/tokens.css) style a
 * shadow root. `:root`, `html` and `body` match nothing in there, so each such selector also
 * targets the host or the sidebar's root element. The document selectors stay, so the popup (a normal
 * page) uses the same sheets. `dropFonts` removes @font-face: the panel uses no web font, and
 * shadow roots ignore the rule anyway.
 */
export function shadowScope({ dropFonts = false } = {}): Plugin {
  return {
    postcssPlugin: 'scalpel-trade-shadow-scope',
    // List it after Tailwind (Once runs in plugin order), so the base styles it emits are covered too.
    Once(root) {
      if (dropFonts) root.walkAtRules('font-face', (r) => void r.remove())
      root.walkRules((rule) => {
        const extra = rule.selectors.flatMap((s) => {
          const host = s.replace(/^:root\b/, ':host')
          if (host !== s) return [host]
          const el = s.replace(/^(?:html|body)(?![\w-])/, '.st-sidebar-root')
          return el !== s ? [el] : []
        })
        const added = [...new Set(extra)].filter((s) => !rule.selectors.includes(s))
        if (added.length > 0) rule.selectors = [...rule.selectors, ...added]
      })
    },
  }
}
