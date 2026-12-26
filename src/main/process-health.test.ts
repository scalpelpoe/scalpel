import { EventEmitter } from 'node:events'
import type { App } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installProcessHealthLogging } from './process-health'

let app: EventEmitter
let lines: string[]

function openPage(url: string): EventEmitter {
  const contents = Object.assign(new EventEmitter(), { getURL: () => url })
  app.emit('web-contents-created', {}, contents)
  return contents
}

beforeEach(() => {
  app = new EventEmitter()
  lines = []
  installProcessHealthLogging(app as unknown as App, (line) => lines.push(line))
})

describe('process health logging', () => {
  it('logs a window that stops responding and its recovery', () => {
    const page = openPage('file:///C:/Users/bob/Scalpel/out/renderer/index.html')
    page.emit('unresponsive')
    page.emit('responsive')
    expect(lines).toEqual(['renderer unresponsive page=index.html', 'renderer responsive again page=index.html'])
  })

  it('logs a crashed renderer with its reason and exit code', () => {
    const page = openPage('file:///C:/Scalpel/out/renderer/app.html#settings')
    page.emit('render-process-gone', {}, { reason: 'oom', exitCode: -536870904 })
    expect(lines).toEqual(['renderer gone page=app.html reason=oom exitCode=-536870904'])
  })

  it('logs only the origin of a remote page, never its path or query', () => {
    const page = openPage('https://www.pathofexile.com/login?code=secret')
    page.emit('unresponsive')
    expect(lines).toEqual(['renderer unresponsive page=https://www.pathofexile.com'])
  })

  it('only collects debug stacks for Scalpel pages and strips file paths', async () => {
    const commandLine = { getSwitchValue: () => 'OtherFeature', appendSwitch: vi.fn() }
    app = Object.assign(new EventEmitter(), { commandLine })
    installProcessHealthLogging(app as unknown as App, (line) => lines.push(line), true)
    expect(commandLine.appendSwitch).toHaveBeenCalledWith(
      'enable-features',
      'OtherFeature,DocumentPolicyIncludeJSCallStacksInCrashReports',
    )
    const onHeadersReceived = vi.fn()
    app.emit('session-created', { webRequest: { onHeadersReceived } })
    const [setPolicy] = onHeadersReceived.mock.calls[0]
    const collectJavaScriptCallStack = vi.fn(async () => 'at draw (file:///C:/Users/bob/Scalpel/draw.js:2:5)')
    for (const url of [
      'https://www.pathofexile.com/login?code=secret',
      new URL('../renderer/index.html', import.meta.url).href,
    ]) {
      const callback = vi.fn()
      setPolicy({ url, resourceType: 'mainFrame' }, callback)
      const page = Object.assign(openPage(url), { mainFrame: { collectJavaScriptCallStack }, isDestroyed: () => false })
      page.emit('unresponsive')
      if (url.startsWith('https:')) {
        expect(callback).toHaveBeenCalledWith({})
        expect(collectJavaScriptCallStack).not.toHaveBeenCalled()
      } else {
        expect(callback).toHaveBeenCalledWith({
          responseHeaders: { 'Document-Policy': ['include-js-call-stacks-in-crash-reports'] },
        })
      }
    }
    await vi.waitFor(() => expect(lines.at(-1)).toBe('renderer stack page=index.html\nat draw (draw.js:2:5)'))
  })

  it('survives a page with no URL yet', () => {
    openPage('').emit('unresponsive')
    expect(lines).toEqual(['renderer unresponsive page=unknown'])
  })

  it('logs a failed GPU process', () => {
    app.emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed', exitCode: -1073741819, name: 'GPU' })
    expect(lines).toEqual(['child process gone type=GPU name=GPU reason=crashed exitCode=-1073741819'])
  })

  it('includes the Windows error code for a failed child process launch', () => {
    app.emit('child-process-gone', {}, { type: 'Utility', reason: 'launch-failed', exitCode: 1, systemErrorCode: 5 })
    expect(lines[0]).toContain('reason=launch-failed exitCode=1 systemErrorCode=5')
  })

  it('ignores processes that exit normally', () => {
    app.emit('child-process-gone', {}, { type: 'Utility', reason: 'clean-exit', exitCode: 0 })
    openPage('file:///C:/x/index.html').emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 })
    expect(lines).toEqual([])
  })
})
