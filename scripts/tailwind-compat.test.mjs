import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { expect, it } from 'vitest'
import desktop from '../postcss.config.js'
import { shadowScope } from '../packages/trade-extension/postcss-shadow.ts'

const source = '@import "tailwindcss" source(none); @source inline("-translate-x-1/2 rotate-45 scale-[1.4] border shadow-lg");'

it('composes desktop utilities with v3 plugin transforms without rewriting unrelated CSS', async () => {
  const { root } = await postcss(desktop.plugins).process(source + '.scale-label { transform: translateX(3px) }', {
    from: 'desktop-test.css',
  })
  const transforms = []
  root.walkDecls('transform', (decl) => {
    if (decl.parent.selector === '.scale-label') expect(decl.value).toBe('translateX(3px)')
    else if (decl.value.includes('--tw-translate-x')) transforms.push(decl.value)
  })
  expect(transforms).toHaveLength(3)
  expect(new Set(transforms).size).toBe(1)
})

it('exposes Tailwind defaults in shadow roots and keeps other feature queries conditional', async () => {
  const other = '@layer properties { @supports (display: grid) { .label { display: grid } } }'
  const { root } = await postcss([tailwind(), shadowScope()]).process(source + other, { from: 'sidebar-test.css' })
  const parents = {}
  root.walkDecls(/^(--tw-border-style|--tw-shadow|display)$/, (decl) => {
    if (decl.parent.selectors?.includes('*') || decl.parent.selector === '.label') {
      parents[decl.prop] = decl.parent.parent.name
    }
  })
  expect(parents).toMatchObject({ '--tw-border-style': 'layer', '--tw-shadow': 'layer', display: 'supports' })
})
