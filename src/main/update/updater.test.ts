import { app } from 'electron'
import { createHash } from 'node:crypto'
import { GITHUB_REPO_URL } from '@shared/endpoints'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MOCK_USER_DATA = vi.hoisted(() =>
  require('node:path').join(require('node:os').tmpdir(), `scalpel-updater-${Date.now()}`),
)
// IS_DEV is captured at module load and gates every destructive handler off.
vi.hoisted(() => {
  delete process.env.ELECTRON_RENDERER_URL
})

const HANDLERS = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
const SPAWN = vi.hoisted(() =>
  vi.fn(() => ({
    unref: vi.fn(),
    once: (name: string, fn: () => void) => {
      if (name === 'spawn') queueMicrotask(fn)
    },
  })),
)
const APP_EXIT = vi.hoisted(() => vi.fn())

vi.mock('node:child_process', () => ({ spawn: SPAWN, execFileSync: vi.fn() }))
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getPath: vi.fn(() => MOCK_USER_DATA),
    getVersion: vi.fn(() => '1.0.2-rc4'),
    exit: APP_EXIT,
    relaunch: vi.fn(),
  },
  ipcMain: {
    handle: vi.fn((channel: string, fn: (...args: unknown[]) => unknown) => HANDLERS.set(channel, fn)),
    on: vi.fn(),
  },
}))
vi.mock('../diagnostics', () => ({ recordMainBreadcrumb: vi.fn(), registerDiagnosticProvider: vi.fn() }))
vi.mock('../hotkeys', () => ({ stopHotkeyListener: vi.fn() }))

import { initUpdater, setUpdateChannel } from './updater'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const STAGING = join(MOCK_USER_DATA, 'update-staging')
const RESOURCES = join(MOCK_USER_DATA, 'resources')
const BAT_PATH = join(MOCK_USER_DATA, 'apply-update.bat')
const NATIVE = { 'electron-overlay-window': '4.1.0', 'uiohook-napi': '1.5.4' }
const ASSETS = [
  { name: 'manifest.json', browser_download_url: 'legacy' },
  { name: 'manifest-v2.json', browser_download_url: 'current' },
  { name: 'app.asar', browser_download_url: 'app' },
  { name: 'app-v2.asar.unpacked.zip', browser_download_url: 'native' },
]

/** Executables that allocate their own visible console when launched from the detached,
 *  console-less cmd the applier runs in. This list is the whole of #543. */
const CONSOLE_ALLOCATING =
  /\b(ping|timeout|xcopy|robocopy|powershell|pwsh|choice|waitfor|curl|certutil|forfiles|wmic)\b/i

/** Quoted paths are data, not commands, and a user's directory could contain any word. */
const commandsOnly = (bat: string): string[] => bat.split('\r\n').map((l) => l.replace(/"[^"]*"/g, '""'))

function stage({ installedNative = NATIVE }: { installedNative?: Record<string, string> } = {}): void {
  rmSync(MOCK_USER_DATA, { recursive: true, force: true })
  mkdirSync(STAGING, { recursive: true })
  mkdirSync(join(STAGING, 'app.asar.unpacked'), { recursive: true })
  mkdirSync(join(RESOURCES, 'app.asar.unpacked'), { recursive: true })
  writeFileSync(join(STAGING, 'app.asar.new'), 'asar bytes')
  writeFileSync(
    join(STAGING, 'manifest.pending.json'),
    JSON.stringify({ version: '1.0.2-rc5', electronVersion: process.versions.electron, nativeModules: NATIVE }),
  )
  writeFileSync(
    join(MOCK_USER_DATA, 'install-manifest.json'),
    JSON.stringify({ version: '1.0.2-rc4', nativeModules: installedNative }),
  )
  // The handler derives the install layout from resourcesPath; point it at the temp tree
  // so the unpacked-dir comparison has something real to look at.
  ;(process as { resourcesPath?: string }).resourcesPath = RESOURCES
}

describe('install-update', () => {
  beforeEach(() => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    SPAWN.mockClear()
    APP_EXIT.mockClear()
    stage()
  })

  it('spawns the apply batch detached so it outlives app.exit', () => {
    HANDLERS.get('install-update')?.()

    // Regression guard for the rc4/rc5 dead-update bug: libuv puts every non-detached
    // child into a job object with JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, so dropping
    // `detached` means Windows kills the batch the moment app.exit() runs and no update
    // ever applies. `.unref()` does not substitute for it.
    expect(SPAWN).toHaveBeenCalledTimes(1)
    const [command, args, options] = SPAWN.mock.calls[0] as unknown as [string, string[], Record<string, unknown>]
    expect(command).toBe('cmd.exe')
    expect(args).toEqual(['/c', BAT_PATH])
    expect(options.detached).toBe(true)
    expect(options.stdio).toBe('ignore')
    expect(options.windowsHide).toBe(true)
  })

  it('ignores a staged ASAR from a different Electron runtime after reinstalling', () => {
    writeFileSync(join(STAGING, 'manifest.pending.json'), JSON.stringify({ electronVersion: '32.3.3' }))
    HANDLERS.get('install-update')?.()
    expect(SPAWN).not.toHaveBeenCalled()
    expect(APP_EXIT).not.toHaveBeenCalled()
  })

  it('uses only cmd built-ins, so nothing flashes a console', () => {
    HANDLERS.get('install-update')?.()

    // The batch runs detached and so has no console of its own; any external executable
    // it launches gets a fresh visible one (#543). Restoring `detached` made that the
    // cost of a working update, and this is what keeps the cost at zero.
    const offenders = commandsOnly(readFileSync(BAT_PATH, 'utf8')).filter((l) => CONSOLE_ALLOCATING.test(l))
    expect(offenders).toEqual([])
  })

  it('retries the asar copy instead of sleeping, since the old process still holds it', () => {
    HANDLERS.get('install-update')?.()

    const bat = readFileSync(BAT_PATH, 'utf8')
    expect(bat).toContain(join(STAGING, 'app.asar.new'))
    expect(bat).toMatch(/goto asar_retry/)
    // A dead end here would leave the user on an install that never comes back.
    expect(bat).toContain(':giveup')
    expect(APP_EXIT).toHaveBeenCalledWith(0)
  })

  it('skips the native-module copy when nothing about them changed', () => {
    HANDLERS.get('install-update')?.()

    expect(readFileSync(BAT_PATH, 'utf8')).not.toContain('xcopy')
  })

  it('copies native modules when a version moved', () => {
    stage({ installedNative: { 'electron-overlay-window': '4.0.0', 'uiohook-napi': '1.5.4' } })
    HANDLERS.get('install-update')?.()

    expect(readFileSync(BAT_PATH, 'utf8')).toContain('xcopy')
  })

  it('records the pending version so the post-update banner can name it', () => {
    HANDLERS.get('install-update')?.()

    const justUpdated = JSON.parse(readFileSync(join(MOCK_USER_DATA, 'just-updated.json'), 'utf8'))
    expect(justUpdated.version).toBe('1.0.2-rc5')
  })
})

it('offers the Windows installer for the selected channel and ignores a late stable check', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.useFakeTimers()
  stage()
  let resolveStable!: (response: Response) => void
  const stable = new Promise<Response>((resolve) => {
    resolveStable = resolve
  })
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ tag_name: 'v1.1.1', assets: ASSETS }))
    .mockReturnValueOnce(stable)
    .mockResolvedValueOnce(Response.json([{ tag_name: 'v1.2.0-rc1', assets: ASSETS }]))
    .mockResolvedValueOnce(Response.json({ version: '1.2.0-rc1', electronVersion: '45.8.2', nativeModules: NATIVE }))
  vi.stubGlobal('fetch', fetchMock)
  initUpdater([], MOCK_USER_DATA, 'stable')
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetchMock.mock.calls[1][0]).toBe('current')
  setUpdateChannel('beta')
  await vi.advanceTimersByTimeAsync(0)
  resolveStable(Response.json({ version: '1.1.1', electronVersion: '45.8.2', nativeModules: NATIVE }))
  await vi.advanceTimersByTimeAsync(0)
  expect(HANDLERS.get('get-update-state')?.()).toMatchObject({
    updateVersion: '1.2.0-rc1',
    requiresInstaller: true,
    brickedRelease: null,
  })
  await HANDLERS.get('download-update')?.()
  expect(fetchMock).toHaveBeenCalledTimes(4)
  fetchMock.mockResolvedValueOnce(Response.json([]))
  setUpdateChannel('experimental')
  await vi.advanceTimersByTimeAsync(0)
  expect(HANDLERS.get('get-update-state')?.()).toMatchObject({ updateVersion: null, requiresInstaller: false })
})

it.each(['archive', 'checksum'])('skips an incomplete Windows release missing the native %s', async (missing) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.useFakeTimers()
  stage()
  const assets = ASSETS.filter((a) => missing !== 'archive' || a.name !== 'app-v2.asar.unpacked.zip')
  const remote = {
    version: '1.1.1',
    electronVersion: process.versions.electron,
    nativeModules: NATIVE,
    asarSha512: 'asar-hash',
    unpackedSha512: missing === 'checksum' ? undefined : 'native-hash',
  }
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ tag_name: 'v1.1.1', assets }))
    .mockResolvedValueOnce(Response.json(remote))
  vi.stubGlobal('fetch', fetchMock)
  initUpdater([], MOCK_USER_DATA, 'stable')
  await vi.advanceTimersByTimeAsync(5000)
  await HANDLERS.get('download-update')?.()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(HANDLERS.get('get-update-state')?.()).toMatchObject({ updateVersion: null, updateReady: false })
})

describe('Linux manual updates', () => {
  beforeEach(() => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
    SPAWN.mockClear()
    APP_EXIT.mockClear()
    stage()
  })

  it('does not apply staged updates or exit the app', () => {
    HANDLERS.get('install-update')?.()
    expect(SPAWN).not.toHaveBeenCalled()
    expect(APP_EXIT).not.toHaveBeenCalled()
    expect(existsSync(BAT_PATH)).toBe(false)
    expect(existsSync(join(STAGING, 'app.asar.new'))).toBe(true)
  })

  it('still announces releases but refuses the in-app download', async () => {
    vi.useFakeTimers()
    const remote = {
      version: '1.0.2-rc5',
      electronVersion: process.versions.electron,
      nativeModules: NATIVE,
    }
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tag_name: 'v1.0.2-rc5',
          assets: [
            { name: 'manifest.json', browser_download_url: 'https://example.com/manifest.json' },
            { name: 'manifest-v2.json', browser_download_url: 'https://example.com/manifest-v2.json' },
            { name: 'app.asar', browser_download_url: 'https://example.com/app.asar' },
          ],
        }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => remote })
    vi.stubGlobal('fetch', fetchMock)
    const send = vi.fn()
    const win = { isDestroyed: () => false, webContents: { send } }
    initUpdater([() => win as unknown as Electron.BrowserWindow], MOCK_USER_DATA, 'stable')
    await vi.advanceTimersByTimeAsync(5000)
    expect(send).toHaveBeenCalledWith('update-available', remote.version)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await HANDLERS.get('download-update')?.()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(SPAWN).not.toHaveBeenCalled()
  })
})

describe('Windows runtime changes', () => {
  const version = '1.2.0'
  const bytes = 'test Windows package'
  const pkg = { size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64') }

  async function check(name: string, body: string, resume = false) {
    vi.useFakeTimers()
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    vi.spyOn(process, 'execPath', 'get').mockReturnValue(join(MOCK_USER_DATA, 'Scalpel.exe'))
    vi.mocked(app.getVersion).mockReturnValue('1.1.1')
    stage()
    SPAWN.mockClear()
    APP_EXIT.mockClear()
    if (name.endsWith('.exe')) writeFileSync(join(MOCK_USER_DATA, 'Uninstall Scalpel.exe'), '')
    if (resume) {
      writeFileSync(join(MOCK_USER_DATA, 'just-updated.json'), JSON.stringify({ version: '1.1.1' }))
      writeFileSync(
        join(MOCK_USER_DATA, 'install-manifest.json'),
        JSON.stringify({
          version: '1.1.1',
          electronVersion: process.versions.electron,
          continueTo: version,
        }),
      )
    }
    const url = `${GITHUB_REPO_URL}/releases/download/v${version}/${name}`
    const assets = [...ASSETS, { name, browser_download_url: url }]
    const remote = { version, electronVersion: '45.8.2', windows: { installer: pkg, portable: pkg } }
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ tag_name: 'v' + version, assets }))
        .mockResolvedValueOnce(Response.json(remote))
        .mockResolvedValueOnce(new Response(body)),
    )
    vi.resetModules()
    const { initUpdater: init } = await import('./updater')
    init([], MOCK_USER_DATA, 'stable')
    await vi.advanceTimersByTimeAsync(5000)
    if (!resume) await HANDLERS.get('download-update')?.()
    expect(fetch).toHaveBeenLastCalledWith(url, expect.anything())
  }

  it('continues the exact release chosen before the bridge restart through Setup', async () => {
    await check('Scalpel-Setup.exe', bytes, true)
    await vi.waitFor(() => expect(APP_EXIT).toHaveBeenCalledWith(0))
    expect(SPAWN).toHaveBeenCalledWith(
      'cmd.exe',
      ['/d', '/c', expect.stringContaining('$env:SCALPEL_HELPER')],
      expect.objectContaining({
        detached: true,
        windowsVerbatimArguments: true,
        env: expect.objectContaining({ SCALPEL_HELPER: expect.stringContaining('Test-ScalpelPackage') }),
      }),
    )
    expect(existsSync(BAT_PATH)).toBe(false)
  })

  it('waits for Restart on a normal portable update and downloads only the ZIP', async () => {
    await check('Scalpel-Portable.zip', bytes)
    expect(SPAWN).not.toHaveBeenCalled()
    expect(HANDLERS.get('get-update-state')?.()).toMatchObject({ updateReady: true })
    await HANDLERS.get('install-update')?.()
    expect(APP_EXIT).toHaveBeenCalledWith(0)
    expect(existsSync(BAT_PATH)).toBe(false)
  })

  it('keeps the existing app running and offers the release page on a hash mismatch', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await check('Scalpel-Setup.exe', bytes.toUpperCase())
    expect(HANDLERS.get('get-update-state')?.()).toMatchObject({ updateReady: false, requiresInstaller: true })
    expect(SPAWN).not.toHaveBeenCalled()
    expect(APP_EXIT).not.toHaveBeenCalled()
  })
})

describe.each(['stable', 'beta', 'experimental'])('%s update version ordering', (channel) => {
  it.each([
    ['1.0.5-rc2', '1.0.4', false],
    ['1.0.5-rc2', '1.0.5-rc1', false],
    ['1.0.5-rc2', '1.0.5-rc2', false],
    ['1.0.5-rc2', '1.0.5-rc3', true],
    ['1.0.5-rc2', '1.0.5-rc10', true],
    ['1.0.5-rc10', '1.0.5-rc2', false],
    ['1.0.5-rc2', '1.0.5', true],
    ['1.0.5', '1.0.5-rc2', false],
    ['1.0.5-rc2', '1.0.6-rc1', true],
  ])('running %s, remote %s: notify=%s', async (running, remoteVersion, notify) => {
    vi.useFakeTimers()
    stage()
    vi.mocked(app.getVersion).mockReturnValue(running)
    const release = {
      tag_name: `v${remoteVersion}`,
      assets: ASSETS,
    }
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => (channel === 'stable' ? release : [release]) })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            version: remoteVersion,
            electronVersion: process.versions.electron,
            asarSha512: 'asar-hash',
            unpackedSha512: 'native-hash',
            nativeModules: NATIVE,
          }),
        }),
    )
    // Each case represents a fresh app launch, with no pending update from another case.
    vi.resetModules()
    const { initUpdater: init } = await import('./updater')
    const send = vi.fn()
    const win = { isDestroyed: () => false, webContents: { send } }
    init([() => win as unknown as Electron.BrowserWindow], MOCK_USER_DATA, channel)
    await vi.advanceTimersByTimeAsync(5000)
    if (notify) {
      expect(send).toHaveBeenCalledWith('update-available', remoteVersion)
    } else {
      expect(send).not.toHaveBeenCalledWith('update-available', expect.anything())
    }
    expect(HANDLERS.get('get-update-state')?.()).toMatchObject({
      updateVersion: notify ? remoteVersion : null,
      updateReady: false,
    })
  })
})
