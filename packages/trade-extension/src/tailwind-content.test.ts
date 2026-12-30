import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import { expect, it } from 'vitest'

// ThemePresetGrid is the only user of these classes: without it in the config's file list, the
// built sidebar doesn't highlight the selected theme. Storybook scans the whole app, so it can't show that.
it('has the classes of the selected theme button', async () => {
  const config = resolve(__dirname, '../tailwind.config.cjs')
  const { css } = await postcss([tailwindcss({ config })]).process('@tailwind utilities', { from: undefined })
  expect(css).toContain('.aria-pressed\\:bg-accent[aria-pressed="true"]')
  expect(css).toContain('.aria-pressed\\:text-bg-solid[aria-pressed="true"]')
})
