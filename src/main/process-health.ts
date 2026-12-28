import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import type { App, WebContents } from 'electron'

const devServer = process.env.ELECTRON_RENDERER_URL?.replace(/\/$/, '')

/** Short page label for the log. Remote pages keep only their origin: paths and
 *  queries can carry login codes. */
function pageLabel(url: string): string {
  try {
    const { protocol, host, pathname } = new URL(url)
    if (protocol === 'file:' || (devServer && url.startsWith(devServer + '/')))
      return pathname.split('/').pop() || 'unknown'
    return `${protocol}//${host}`
  } catch {
    return 'unknown'
  }
}

// Only Scalpel's bundled pages and its Vite dev server opt in. The trade login
// window shares the default session and must never be sampled.
function enableHangStacks(app: App): string {
  const base = (devServer || pathToFileURL(join(__dirname, '../renderer')).href) + '/'
  const features = app.commandLine.getSwitchValue('enable-features')
  app.commandLine.appendSwitch(
    'enable-features',
    [features, 'DocumentPolicyIncludeJSCallStacksInCrashReports'].filter(Boolean).join(','),
  )
  app.on('session-created', (session) => {
    session.webRequest.onHeadersReceived(({ resourceType, url, responseHeaders }, callback) => {
      if (resourceType !== 'mainFrame' || !url.startsWith(base)) return callback({})
      callback({
        responseHeaders: { ...responseHeaders, 'Document-Policy': ['include-js-call-stacks-in-crash-reports'] },
      })
    })
  })
  return base
}

async function logHangStack(contents: WebContents, url: string, log: (line: string) => void): Promise<void> {
  try {
    // The V8 interrupt may never run if the hang isn't in JavaScript.
    const stack = await Promise.race([
      contents.mainFrame.collectJavaScriptCallStack(),
      delay(2000, undefined, { ref: false }),
    ])
    if (!stack || contents.isDestroyed() || contents.getURL() !== url) return
    const safeStack = stack.slice(0, 8192).replace(/(?:file|https?):\/\/[^\s)]+/g, pageLabel)
    log(`renderer stack page=${pageLabel(url)}\n${safeStack}`)
  } catch {
    // Experimental API. The frame may already be gone.
  }
}

/** Log renderer hangs and crashes, and GPU/utility process failures. None of these
 *  reach the main process's uncaughtException handler, so without this a frozen or
 *  blank window leaves nothing in scalpel.log. Install before any window exists. */
export function installProcessHealthLogging(app: App, log: (line: string) => void, debug = false): void {
  const rendererBase = debug ? enableHangStacks(app) : undefined
  app.on('web-contents-created', (_event, contents) => {
    contents.on('unresponsive', () => {
      const url = contents.getURL()
      log(`renderer unresponsive page=${pageLabel(url)}`)
      if (rendererBase && url.startsWith(rendererBase)) void logHangStack(contents, url, log)
    })
    contents.on('responsive', () => log(`renderer responsive again page=${pageLabel(contents.getURL())}`))
    contents.on('render-process-gone', (_e, { reason, exitCode }) => {
      if (reason === 'clean-exit') return
      log(`renderer gone page=${pageLabel(contents.getURL())} reason=${reason} exitCode=${exitCode}`)
    })
  })
  app.on('child-process-gone', (_event, { type, name, reason, exitCode, systemErrorCode }) => {
    if (reason === 'clean-exit') return
    const systemError = systemErrorCode == null ? '' : ` systemErrorCode=${systemErrorCode}`
    log(`child process gone type=${type} name=${name ?? ''} reason=${reason} exitCode=${exitCode}${systemError}`)
  })
}
