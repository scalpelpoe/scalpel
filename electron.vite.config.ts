import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import pkg from './package.json'
import { paraglideReload } from './scripts/paraglide-reload'

const resolveAlias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@main': resolve(__dirname, 'src/main'),
  '@renderer': resolve(__dirname, 'src/renderer/src'),
}

export default defineConfig({
  main: {
    resolve: { alias: resolveAlias },
    build: {
      target: 'node24.24',
      externalizeDeps: { exclude: ['@scalpel/item-data'] },
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          // utilityProcess child hosting the SMTC natives; forked by
          // handlers/plugin-media.ts (WinRT must stay off the main thread).
          'media-host': resolve(__dirname, 'src/main/handlers/media-host.ts'),
          // worker_thread owning the CapsLock wheel->click mouse hook; started
          // by wheel-click.ts (a blocking Win32 message loop can't share the
          // main thread).
          'wheel-click-worker': resolve(__dirname, 'src/main/wheel-click-worker.ts'),
        },
      },
    },
  },
  preload: {
    resolve: { alias: resolveAlias },
    // Sandboxed preloads can only require Electron's own modules.
    build: { target: 'node24.24', externalizeDeps: false },
  },
  renderer: {
    resolve: { alias: resolveAlias },
    plugins: [react(), paraglideReload(resolve(__dirname, 'src/shared'))],
    // The renderer server also serves transparent, click-through game windows.
    // Keep hot reload and console errors without a full-screen panel over PoE.
    server: { hmr: { overlay: false } },
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    build: {
      target: 'chrome156',
      rollupOptions: {
        input: {
          overlay: resolve(__dirname, 'src/renderer/index.html'),
          app: resolve(__dirname, 'src/renderer/app.html'),
          cheatSheetsGrid: resolve(__dirname, 'src/renderer/cheat-sheets-grid.html'),
          cheatSheetPreview: resolve(__dirname, 'src/renderer/cheat-sheet-preview.html'),
          secondaryOverlayCanvas: resolve(__dirname, 'src/renderer/secondary-overlay-canvas.html'),
          whiteboard: resolve(__dirname, 'src/renderer/whiteboard.html'),
          regexRemote: resolve(__dirname, 'src/renderer/regex-remote.html'),
          pinnedZone: resolve(__dirname, 'src/renderer/pinned-zone.html'),
          liveNotify: resolve(__dirname, 'src/renderer/live-notify.html'),
          pluginOverlay: resolve(__dirname, 'src/renderer/plugin-overlay.html'),
          pluginAnnotationOverlay: resolve(__dirname, 'src/renderer/plugin-annotation-overlay.html'),
          radialMenu: resolve(__dirname, 'src/renderer/radial-menu.html'),
        },
      },
    },
  },
})
