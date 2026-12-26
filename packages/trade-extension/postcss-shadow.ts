import type { Plugin } from 'postcss'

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
      // Shadow roots ignore @property even in browsers that support it on the
      // document. Use Tailwind's own per-element fallback in every browser.
      root.walkAtRules('layer', (layer) => {
        if (layer.params !== 'properties') return
        layer.walkAtRules('supports', (guard) => {
          const defaults = guard.nodes?.[0]
          if (guard.nodes?.length !== 1 || defaults?.type !== 'rule') return
          if (!defaults.selectors.includes('*') || !defaults.selectors.includes('::backdrop')) return
          if (defaults.nodes.every((node) => node.type === 'decl' && node.prop.startsWith('--tw-'))) {
            guard.replaceWith(defaults)
          }
        })
      })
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
