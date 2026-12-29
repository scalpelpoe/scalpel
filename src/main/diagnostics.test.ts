import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import type Store from 'electron-store'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '@shared/types'

const HOME = '/home/exile'

const STORE_GET_MOCK = vi.fn().mockReturnValue(null)

const mock = vi.hoisted(() => ({
  crashDumps: '/tmp/userData/no-crashpad',
  getGPUInfo: vi.fn(),
  packaged: true,
  ipcOn: vi.fn(),
  showApp: vi.fn(),
  openDevTools: vi.fn(),
}))

vi.mock('electron', () => ({
  app: {
    isReady: () => true,
    getPath: (key: string) => (key === 'home' ? HOME : key === 'crashDumps' ? mock.crashDumps : '/tmp/userData'),
    getGPUInfo: mock.getGPUInfo,
    getVersion: () => '0.9.9-rc1',
    get isPackaged() {
      return mock.packaged
    },
  },
  ipcMain: { on: mock.ipcOn, handle: vi.fn() },
  shell: { openExternal: vi.fn(), showItemInFolder: vi.fn() },
}))

import {
  _recentLogForTests as recentLog,
  _redactForTests as redact,
  _trimLogToTailForTests as trimLogToTail,
  _environmentSummaryForTests as environmentSummary,
  _settingsSummaryForTests as settingsSummary,
  _githubIssueUrlForTests as githubIssueUrl,
  _runtimeDiagnosticsSummaryForTests as runtimeDiagnosticsSummary,
  createAndOpenBugReport,
  installEarlyDiagnostics,
  recordMainBreadcrumb,
  registerDiagnostics,
} from './diagnostics'

const SETTINGS = {
  filterPath: 'D:\\poe\\filters\\strict.filter',
  filterDir: 'D:\\poe\\filters',
  filterPathPoe2: 'E:\\poe2\\filters\\loot.filter',
} as Partial<AppSettings>

beforeAll(() => {
  ;(process.versions as Record<string, string>).electron = '31.0.0'
  ;(process.versions as Record<string, string>).chrome = '126.0.6478.234'
  registerDiagnostics({
    store: { store: SETTINGS, get: STORE_GET_MOCK } as unknown as Store<AppSettings>,
    getAppWindow: () =>
      ({
        isDestroyed: () => false,
        webContents: { openDevTools: mock.openDevTools, send: vi.fn() },
      }) as unknown as BrowserWindow,
    showAppWindow: mock.showApp,
  })
})

describe('recentLog', () => {
  it('keeps overlay errors in the dev log without raising settings or DevTools over the game', () => {
    const report = mock.ipcOn.mock.calls.find(([channel]) => channel === 'diagnostics:renderer-error')![1]
    const error = { message: 'overlay failure fixture' }
    mock.packaged = false
    try {
      report({}, { source: 'overlay', kind: 'react-boundary', error })
      expect(recentLog()).toContain('[overlay:react-boundary] overlay failure fixture')
      expect(mock.showApp).not.toHaveBeenCalled()
      expect(mock.openDevTools).not.toHaveBeenCalled()
      report({}, { source: 'app', kind: 'react-boundary', error })
      expect(mock.showApp).toHaveBeenCalledOnce()
      expect(mock.openDevTools).toHaveBeenCalledOnce()
    } finally {
      mock.packaged = true
    }
  })

  it('returns the tail of the on-disk diagnostics log', () => {
    recordMainBreadcrumb('scalpel-recent-log-marker')
    expect(recentLog()).toContain('scalpel-recent-log-marker')
  })
})

describe('installEarlyDiagnostics', () => {
  it('ignores a closed terminal but still logs real exceptions', () => {
    const on = vi.spyOn(process, 'on').mockReturnValue(process)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      installEarlyDiagnostics()
      const onUncaught = on.mock.calls.find(([event]) => String(event) === 'uncaughtException')![1]
      // An 'error' event nobody listens to throws, which is what re-entered the handler.
      for (const stream of [process.stdout, process.stderr]) {
        expect(() => stream.emit('error', new Error('write EIO'))).not.toThrow()
      }
      onUncaught(new Error('real exception fixture'))
      expect(recentLog()).toContain('[main:uncaughtException] Error: real exception fixture')
    } finally {
      on.mockRestore()
      consoleError.mockRestore()
    }
  })
})

describe('redact', () => {
  it('scrubs the POESESSID cookie value', () => {
    const out = redact('POESESSID=abc123secret')
    expect(out).toBe('POESESSID=<redacted>')
  })

  it('scrubs a POESESSID embedded in a Cookie header', () => {
    const out = redact('Cookie: POESESSID=abc123secret; theme=dark')
    expect(out).not.toContain('abc123secret')
  })

  it('scrubs bearer tokens behind an authorization keyword', () => {
    const out = redact('authorization: Bearer eyJhbGci.secret.signature')
    expect(out).toContain('authorization: <redacted>')
    expect(out).not.toContain('eyJhbGci')
  })

  it('scrubs session/token/cookie key-value pairs', () => {
    expect(redact('token=xyz789')).toBe('token=<redacted>')
    expect(redact('session: "deadbeef"')).not.toContain('deadbeef')
  })

  it('replaces the user home directory with <home>', () => {
    expect(redact(`${HOME}/.config/scalpel/scalpel.log`)).toBe('<home>/.config/scalpel/scalpel.log')
  })

  it('replaces Windows user paths with <home>', () => {
    const out = redact('C:\\Users\\bob\\AppData\\Roaming\\Scalpel\\error.txt')
    expect(out).not.toContain('bob')
    expect(out).toContain('<home>')
  })

  it('replaces configured filter paths with <path>', () => {
    expect(redact('failed to read D:\\poe\\filters\\strict.filter')).toBe('failed to read <path>')
    expect(redact('loaded E:\\poe2\\filters\\loot.filter')).toContain('<path>')
  })

  it('leaves non-sensitive text untouched', () => {
    const line = 'overlay attached to game window 12345'
    expect(redact(line)).toBe(line)
  })
})

describe('trimLogToTail', () => {
  it('leaves a file under the cap untouched', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'scalpel-log-')), 'scalpel.log')
    const content = 'line-0\nline-1\nline-2\n'
    writeFileSync(path, content)
    trimLogToTail(path, 500)
    expect(readFileSync(path, 'utf-8')).toBe(content)
  })

  it('caps an oversized file to its most recent tail at a line boundary', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'scalpel-log-')), 'scalpel.log')
    writeFileSync(path, `${Array.from({ length: 500 }, (_, i) => `line-${i}`).join('\n')}\n`)
    trimLogToTail(path, 500)
    const result = readFileSync(path, 'utf-8')
    expect(Buffer.byteLength(result)).toBeLessThanOrEqual(500)
    expect(result.startsWith('line-')).toBe(true) // no partial leading line
    expect(result).toContain('line-499') // most recent content retained
  })

  it('is a no-op when the file does not exist', () => {
    expect(() => trimLogToTail(join(tmpdir(), 'scalpel-missing.log'), 500)).not.toThrow()
  })
})

describe('environmentSummary', () => {
  it('returns expected environment keys', () => {
    const env = environmentSummary()
    expect(env).toHaveProperty('appVersion')
    expect(env).toHaveProperty('electron')
    expect(env).toHaveProperty('chrome')
    expect(env).toHaveProperty('node')
    expect(env).toHaveProperty('platform')
    expect(env).toHaveProperty('arch')
    expect(env).toHaveProperty('osRelease')
    expect(env).toHaveProperty('packaged')
    expect(env).toHaveProperty('devRuntime')
  })

  it('returns truthy version strings', () => {
    const env = environmentSummary() as unknown as Record<string, string>
    expect(typeof env.appVersion).toBe('string')
    expect(env.appVersion.length).toBeGreaterThan(0)
    expect(typeof env.electron).toBe('string')
    expect(env.electron.length).toBeGreaterThan(0)
    expect(typeof env.chrome).toBe('string')
    expect(env.chrome.length).toBeGreaterThan(0)
    expect(typeof env.node).toBe('string')
    expect(env.node.length).toBeGreaterThan(0)
  })
})

describe('settingsSummary', () => {
  it('includes the league field (not a configure boolean)', () => {
    const summary = settingsSummary()
    expect(summary).toHaveProperty('league')
    expect(summary).not.toHaveProperty('leagueConfigured')
  })

  it('does not expose raw configured filter paths', () => {
    const summary = settingsSummary()
    expect(typeof summary.filterConfigured).toBe('boolean')
    expect(typeof summary.filterDirConfigured).toBe('boolean')
    expect(JSON.stringify(summary)).not.toContain('D:\\\\poe\\\\filters')
    expect(JSON.stringify(summary)).not.toContain('E:\\\\poe2\\\\filters')
  })
})

describe('githubIssueUrl', () => {
  const fakePath = '/tmp/scalpel-report.txt'

  it('includes environment fields in the body', () => {
    const url = githubIssueUrl(fakePath)
    const body = decodeURIComponent(url)
    expect(body).toContain('Environment:')
    expect(body).toContain('appVersion')
    expect(body).toContain('electron')
    expect(body).toContain('node')
    expect(body).toContain('platform')
    expect(body).toContain('arch')
    expect(body).toContain('osRelease')
  })

  it('says nothing is uploaded automatically', () => {
    const url = githubIssueUrl(fakePath)
    const body = decodeURIComponent(url)
    expect(body).toContain('It is not uploaded automatically')
  })

  it('does not include raw configured filter paths', () => {
    const url = githubIssueUrl(fakePath)
    const body = decodeURIComponent(url)
    expect(body).not.toContain('strict.filter')
    expect(body).not.toContain('loot.filter')
  })

  it('includes league field in settings summary', () => {
    const url = githubIssueUrl(fakePath)
    const body = decodeURIComponent(url)
    expect(body).toContain('"league"')
  })

  it('includes Runtime diagnostics section', () => {
    const url = githubIssueUrl(fakePath)
    const body = decodeURIComponent(url)
    expect(body).toContain('Runtime diagnostics:')
    expect(body).toContain('platformDiagnostics')
    expect(body).toContain('logDiagnostics')
  })

  it('does not include raw configured filter paths in Runtime diagnostics', () => {
    const url = githubIssueUrl(fakePath)
    const body = decodeURIComponent(url)
    // The Runtime diagnostics section is JSON after the Settings summary block.
    // Filter paths should not appear anywhere in the body.
    expect(body).not.toContain('strict.filter')
    expect(body).not.toContain('loot.filter')
  })
})

describe('runtimeDiagnosticsSummary', () => {
  it('returns an object with registered provider keys', () => {
    const summary = runtimeDiagnosticsSummary()
    expect(summary).toHaveProperty('platformDiagnostics')
    expect(summary).toHaveProperty('logDiagnostics')
  })

  it('logDiagnostics reports crash upload as disabled', () => {
    const summary = runtimeDiagnosticsSummary()
    const logDiag = summary.logDiagnostics as Record<string, unknown>
    expect(logDiag.crashReporterUploadEnabled).toBe(false)
  })

  it('logDiagnostics includes the expected shape', () => {
    const summary = runtimeDiagnosticsSummary()
    const logDiag = summary.logDiagnostics as Record<string, unknown>
    expect(logDiag).toHaveProperty('logFileBytes')
    expect(logDiag).toHaveProperty('logTailBytesIncluded')
    expect(logDiag).toHaveProperty('logTruncatedInReport')
  })
})

describe('crash dump count', () => {
  const countDumps = (files: string[]): unknown => {
    mock.crashDumps = mkdtempSync(join(tmpdir(), 'scalpel-crashpad-'))
    for (const dir of ['reports', 'pending', 'completed']) mkdirSync(join(mock.crashDumps, dir))
    for (const file of files) writeFileSync(join(mock.crashDumps, file), '')
    return (runtimeDiagnosticsSummary().logDiagnostics as Record<string, unknown>).recentCrashDumpCount
  }

  it('counts the dumps Crashpad writes to reports/ on Windows', () => {
    expect(countDumps(['reports/a.dmp', 'reports/b.dmp', 'reports/metadata', 'settings.dat'])).toBe(2)
  })

  it('counts pending and completed dumps on Linux', () => {
    expect(countDumps(['pending/a.dmp', 'completed/b.dmp', 'completed/b.meta'])).toBe(2)
  })

  it('reports zero when there are no dumps', () => {
    expect(countDumps([])).toBe(0)
  })
})

describe('GPU details in the bug report', () => {
  const COMPLETE = {
    gpuDevice: [
      { active: true, vendorId: 4098, deviceId: 30032, driverVersion: '32.0.31044.16', subSysId: 607458444 },
      { active: false, vendorId: 4318, deviceId: 140, driverVersion: '10.0.1' },
    ],
    auxAttributes: { glRenderer: 'ANGLE (AMD, AMD Radeon RX 9070 XT, D3D11)' },
  }
  const reportText = async (): Promise<string> => readFileSync((await createAndOpenBugReport()).reportPath, 'utf-8')

  afterEach(() => {
    vi.useRealTimers()
    mock.getGPUInfo.mockReset()
  })

  it('lists the model and each GPU with hex ids and driver version', async () => {
    mock.getGPUInfo.mockResolvedValue(COMPLETE)
    const gpu = JSON.parse((await reportText()).split('GPU:\n')[1].split('\n\n')[0])
    expect(gpu).toEqual({
      renderer: 'ANGLE (AMD, AMD Radeon RX 9070 XT, D3D11)',
      devices: [
        { active: true, vendorId: '0x1002', deviceId: '0x7550', driverVersion: '32.0.31044.16' },
        { active: false, vendorId: '0x10de', deviceId: '0x008c', driverVersion: '10.0.1' },
      ],
    })
  })

  it('falls back to basic info when the GPU process never answers', async () => {
    vi.useFakeTimers()
    mock.getGPUInfo.mockImplementation((level: string) =>
      level === 'basic' ? Promise.resolve({ gpuDevice: COMPLETE.gpuDevice }) : new Promise(() => {}),
    )
    const text = reportText()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await text).toContain('"deviceId": "0x7550"')
  })

  it('still writes the report when no GPU info is available', async () => {
    mock.getGPUInfo.mockRejectedValue(new Error('GPU access not allowed'))
    expect(await reportText()).toContain('GPU:\n"unavailable"')
  })
})
