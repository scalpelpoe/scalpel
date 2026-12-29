import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify('0.0.0-test') },
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src'),
      '@main': resolve(__dirname, 'src/main'),
      '@platform': resolve(__dirname, 'packages/platform/src'),
    },
  },
  test: {
    globals: true,
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'scripts/**/*.test.mjs',
      'packages/platform/src/**/*.test.ts',
      'packages/stream-contract/src/**/*.test.ts',
      'packages/stream-viewer/src/**/*.test.ts',
      'packages/stream-viewer/src/**/*.test.tsx',
      'packages/trade-extension/src/**/*.test.ts',
      'packages/trade-extension/src/**/*.test.tsx',
    ],
    exclude: ['node_modules', 'out', 'dist'],
    passWithNoTests: true,
    environmentMatchGlobs: [
      ['src/renderer/**/*.test.tsx', 'jsdom'],
      ['packages/trade-extension/src/**/*.test.tsx', 'jsdom'],
      ['src/**/*.test.ts', 'node'],
      ['scripts/**/*.test.mjs', 'node'],
    ],
    // The icon barrel re-exports ~2,650 one-icon files, and every isolated jsdom test
    // file that touches it reads them all again. Pre-bundling makes that one file.
    deps: { optimizer: { client: { enabled: true, include: ['@icon-park/react'] } } },
    setupFiles: ['src/renderer/test-setup.ts'],
  },
  assetsInclude: ['**/*.png', '**/*.jpg', '**/*.svg'],
})
