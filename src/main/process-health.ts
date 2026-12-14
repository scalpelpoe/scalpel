import type { App } from 'electron'

/** Short page label for the log. Remote pages keep only their origin: paths and
 *  queries can carry login codes. */
function pageLabel(url: string): string {
  try {
    const { protocol, host, pathname } = new URL(url)
    if (protocol === 'file:') return pathname.split('/').pop() || 'unknown'
    return `${protocol}//${host}`
  } catch {
    return 'unknown'
  }
}

/** Log renderer hangs and crashes, and GPU/utility process failures. None of these
 *  reach the main process's uncaughtException handler, so without this a frozen or
 *  blank window leaves nothing in scalpel.log. Install before any window exists. */
export function installProcessHealthLogging(app: App, log: (line: string) => void): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('unresponsive', () => log(`renderer unresponsive page=${pageLabel(contents.getURL())}`))
    contents.on('responsive', () => log(`renderer responsive again page=${pageLabel(contents.getURL())}`))
    contents.on('render-process-gone', (_e, { reason, exitCode }) => {
      if (reason === 'clean-exit') return
      log(`renderer gone page=${pageLabel(contents.getURL())} reason=${reason} exitCode=${exitCode}`)
    })
  })
  app.on('child-process-gone', (_event, { type, name, reason, exitCode }) => {
    if (reason === 'clean-exit') return
    log(`child process gone type=${type} name=${name ?? ''} reason=${reason} exitCode=${exitCode}`)
  })
}
