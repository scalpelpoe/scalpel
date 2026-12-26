import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { StorybookConfig } from '@storybook/react-vite'
import type { AcceptedPlugin } from 'postcss'
import { shadowScope } from '../packages/trade-extension/postcss-shadow.ts'

// Read rather than import: Storybook evaluates this file through an ESM loader
// that rejects JSON imports without an import attribute.
const appVersion = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string })
  .version

// The stream viewer's hosted tree files, once `npm run sync:tree` has fetched them.
const tree = resolve(process.cwd(), 'packages/stream-viewer/web/public/tree')

/** Storybook config for the renderer. Stories live next to the components they
 *  document so they get picked up by IDE refactors automatically. The catalog
 *  stays small and curated -- not every component needs a story, only the ones
 *  whose visual state we want to iterate on without spinning up the full overlay
 *  flow. */
const config: StorybookConfig = {
  stories: [
    '../src/renderer/src/**/*.stories.@(ts|tsx)',
    '../packages/stream-viewer/src/**/*.stories.@(ts|tsx)',
    '../packages/trade-extension/src/**/*.stories.@(ts|tsx)',
  ],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  addons: [],
  staticDirs: existsSync(tree) ? [{ from: tree, to: '/tree' }] : [],
  /** Dedupe react/react-dom so Storybook's prebundled deps (including zustand,
   *  which calls React hooks via useSyncExternalStore) resolve to the same
   *  React instance the stories' components use. Without this, zustand picks
   *  up a separate React copy from the optimizeDeps cache and every hook call
   *  fails with "Cannot read properties of null (reading 'useRef')." */
  viteFinal: async (config) => {
    config.resolve = config.resolve ?? {}
    const dedupe = new Set([...(config.resolve.dedupe ?? []), 'react', 'react-dom'])
    config.resolve.dedupe = Array.from(dedupe)
    // Mirror electron.vite.config.ts's path aliases; without them any story that
    // (transitively) imports via @renderer/@shared/@main breaks Vite's dep scan
    // and Storybook renders "No Preview" for every story.
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      '@shared': resolve(process.cwd(), 'src/shared'),
      '@main': resolve(process.cwd(), 'src/main'),
      '@renderer': resolve(process.cwd(), 'src/renderer/src'),
    }
    // Mirror electron.vite.config.ts's define so components that print the app
    // version (TitleBar's brand block) don't blow up on a missing global.
    config.define = {
      ...(config.define ?? {}),
      __APP_VERSION__: JSON.stringify(appVersion),
    }
    // The app's PostCSS chain, plus the trade extension's shadow-root mapping of the same stylesheet.
    const { plugins } = createRequire(import.meta.url)('../postcss.config.js') as { plugins: AcceptedPlugin[] }
    config.css = { ...(config.css ?? {}), postcss: { plugins: [...plugins, shadowScope()] } }
    return config
  },
}

export default config
