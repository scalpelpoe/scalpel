import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import autoprefixer from 'autoprefixer'
import type { Plugin as PostcssPlugin } from 'postcss'
import tailwindcss from 'tailwindcss'
import { defineConfig } from 'wxt'
import { shadowScope } from './postcss-shadow'
import { manifestFor } from './src/manifest-config'

/** Item name -> art URL, both games. Too big for a bundle: the background reads it on demand. */
const ITEM_ICONS = resolve(__dirname, '../../node_modules/@scalpel/item-data')

const FOLDER_ICONS = resolve(__dirname, 'src/assets/folder-icons')

const DATA = resolve(__dirname, 'data')

/**
 * Our CSS lives in Shadow DOM on someone else's page, where `rem` follows the page's root
 * font size. Pin every rem to the 16px Tailwind assumes.
 */
const remToPx = (): PostcssPlugin => ({
  postcssPlugin: 'scalpel-trade-rem-to-px',
  Declaration(decl) {
    if (!decl.value.includes('rem')) return
    decl.value = decl.value.replace(/(-?\d*\.?\d+)rem\b/g, (_, n: string) => `${Number(n) * 16}px`)
  },
})

const ABSOLUTE_SIZE = /^(-?\d*\.?\d+)(px|rem)$/
const fontScale = (): PostcssPlugin => ({
  postcssPlugin: 'scalpel-trade-font-scale',
  Declaration: {
    'font-size': scaleDecl,
    'line-height': scaleDecl,
  },
})
function scaleDecl(decl: { value: string }) {
  const m = ABSOLUTE_SIZE.exec(decl.value.trim())
  if (!m) return
  decl.value = `calc(${m[1]}${m[2]} * var(--font-scale, 1))`
}

export default defineConfig({
  srcDir: 'src',
  // Store builds drop the manifest key, so they must not overwrite the unpacked build (and its id) in `.output/chrome-mv3`.
  outDirTemplate: process.env.SCALPEL_STORE_BUILD
    ? '{{browser}}-mv{{manifestVersion}}-store{{modeSuffix}}'
    : '{{browser}}-mv{{manifestVersion}}{{modeSuffix}}',
  manifest: ({ browser }) => manifestFor(browser, process.env.SCALPEL_STORE_BUILD ? 'store' : 'production'),
  hooks: {
    // Folder icons ship verbatim under their Better Trading keys (`folder-icons/<key>.png`).
    'build:publicAssets': (wxt, files) => {
      for (const game of ['poe1', 'poe2'])
        files.push({ absoluteSrc: resolve(ITEM_ICONS, `${game}.json`), relativeDest: `item-icons/${game}.json` })
      for (const name of readdirSync(FOLDER_ICONS)) {
        if (name.endsWith('.png') || name.endsWith('.md'))
          files.push({ absoluteSrc: resolve(FOLDER_ICONS, name), relativeDest: `folder-icons/${name}` })
      }
      // Dev builds only (the same test as `import.meta.env.DEV`): a release fetches these from the branch mod-data. They
      // aren't in git: `npm run build-mod-pools` writes them. Without them the filter does nothing in a dev build.
      if (wxt.config.mode !== 'production') {
        for (const name of readdirSync(DATA)) {
          if (/^mod-(pools|tiers)-.*\.json$/.test(name))
            files.push({ absoluteSrc: resolve(DATA, name), relativeDest: `mod-pools/${name}` })
        }
      }
    },
  },
  vite: () => ({
    plugins: [react()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: [
        { find: '@renderer', replacement: resolve(__dirname, '../../src/renderer/src') },
        { find: '@shared', replacement: resolve(__dirname, '../../src/shared') },
      ],
    },
    css: {
      postcss: {
        plugins: [
          tailwindcss({ config: resolve(__dirname, 'tailwind.config.cjs') }),
          autoprefixer(),
          remToPx(),
          fontScale(),
          shadowScope({ dropFonts: true }),
        ],
      },
    },
  }),
})
