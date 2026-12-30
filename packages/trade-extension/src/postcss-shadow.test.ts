import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import { fontScale, remToPx } from '../postcss-shadow'

describe('remToPx and fontScale PostCSS plugins', () => {
  it('converts rem to px and wraps absolute font-size/line-height in var(--font-scale, 1)', async () => {
    const input = '.a { font-size: 0.75rem; line-height: 1rem; } .b { font-size: 11px; line-height: 1.5; }'
    const result = await postcss([remToPx(), fontScale()]).process(input, { from: undefined })
    expect(result.css).toContain('font-size: calc(12px * var(--font-scale, 1))')
    expect(result.css).toContain('line-height: calc(16px * var(--font-scale, 1))')
    expect(result.css).toContain('font-size: calc(11px * var(--font-scale, 1))')
    expect(result.css).toContain('line-height: 1.5')
  })
})
