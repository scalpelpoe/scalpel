import { watch } from 'node:fs'
import { resolve, sep } from 'node:path'
import type { Plugin } from 'vite'

const SETTLE_MS = 400

/** Compiling Paraglide deletes and rewrites all 1200+ message modules. Vite sends
 *  every open window a full reload per module, which hangs the running dev app.
 *  Keep those files away from Vite's watcher and reload once when they settle. */
export function paraglideReload(sharedDir: string): Plugin {
  return {
    name: 'scalpel:paraglide-reload',
    apply: 'serve',
    // A regex, not a glob: globs skip dot folders, and worktrees live in .claude.
    config: () => ({ server: { watch: { ignored: [/[\\/]src[\\/]shared[\\/]paraglide([\\/]|$)/] } } }),
    configureServer(server) {
      let timer: NodeJS.Timeout | undefined
      // Watch the parent, because the compiler removes the output folder itself.
      const watcher = watch(resolve(sharedDir), { recursive: true }, (_event, file) => {
        if (file?.split(sep)[0] !== 'paraglide') return
        clearTimeout(timer)
        timer = setTimeout(() => {
          server.moduleGraph.invalidateAll()
          server.config.logger.info('translations recompiled, reloading', { timestamp: true })
          server.hot.send({ type: 'full-reload', path: '*' })
        }, SETTLE_MS)
      })
      watcher.on('error', (err) => server.config.logger.warn(`[paraglide-reload] ${String(err)}`))
      server.httpServer?.once('close', () => {
        clearTimeout(timer)
        watcher.close()
      })
    },
  }
}
