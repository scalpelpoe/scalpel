import { app } from 'electron'
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { GITHUB_REPO_URL } from '@shared/endpoints'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const dir = vi.hoisted(() => require('node:path').join(require('node:os').tmpdir(), 'scalpel-update-' + process.pid))
const HANDLERS = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
const feed = vi.hoisted(() => vi.fn())
const check = vi.hoisted(() => vi.fn())
const download = vi.hoisted(() => vi.fn())
const restart = vi.hoisted(() => vi.fn())
const send = vi.fn()
vi.hoisted(() => {
  delete process.env.ELECTRON_RENDERER_URL
})
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getVersion: vi.fn(),
    getAppPath: () => dir,
    getPath: () => join(dir, 'profile'),
    exit: vi.fn(),
  },
  ipcMain: {
    handle: (name: string, handler: (...args: unknown[]) => unknown) => HANDLERS.set(name, handler),
    on: vi.fn(),
  },
}))
vi.mock('electron-updater', () => {
  class Updater {
    setFeedURL = feed
    checkForUpdates = check
    downloadUpdate = download
    quitAndInstall = restart
    on(_event: string, handler: (progress: { percent: number }) => void) {
      download.mockImplementation(() => handler({ percent: 55 }))
    }
  }
  return { NsisUpdater: Updater, AppImageUpdater: Updater }
})
vi.mock('../diagnostics', () => ({ registerDiagnosticProvider: vi.fn() }))
vi.mock('../hotkeys', () => ({ stopHotkeyListener: vi.fn() }))

const profile = join(dir, 'profile')
const root = join(dir, 'Scalpel')
const version = '1.1.2'
const base = (v: string) => GITHUB_REPO_URL + '/releases/download/v' + v + '/'
const assets = (v: string) =>
  [
    'latest.yml',
    'Scalpel-Setup.exe',
    'Scalpel-Portable.zip',
    'Scalpel.AppImage',
    'latest-linux.yml',
    'Scalpel-arm64.dmg',
  ].map((name) => ({
    name,
    browser_download_url: base(v) + name,
  }))
const release = { tag_name: 'v' + version, assets: assets(version) }
const state = () => HANDLERS.get('get-update-state')?.()
const window = { isDestroyed: () => false, webContents: { send } } as unknown as Electron.BrowserWindow
const checked = (name: string, v = version) => ({
  isUpdateAvailable: true,
  updateInfo: { version: v, files: [{ url: name, sha512: 'checksum' }] },
})

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.spyOn(process, 'execPath', 'get').mockReturnValue(join(root, 'Scalpel.exe'))
  vi.mocked(app.getVersion).mockReturnValue('1.1.1')
  mkdirSync(profile, { recursive: true })
  mkdirSync(join(root, 'resources', 'app.asar.unpacked'), { recursive: true })
  for (const file of ['Scalpel.exe', 'resources/app.asar', 'Uninstall Scalpel.exe']) writeFileSync(join(root, file), '')
  ;(process as { resourcesPath?: string }).resourcesPath = join(root, 'resources')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(release)))
  check.mockResolvedValue(checked('Scalpel-Setup.exe'))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  rmSync(dir, { force: true, recursive: true })
})

async function start() {
  const updater = await import('./updater')
  updater.initUpdater([() => window], 'stable')
  await vi.advanceTimersByTimeAsync(5000)
  return updater
}

it.each(['win32', 'linux'] as const)('shows download progress and waits for Restart on %s', async (platform) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  if (platform === 'linux') {
    vi.stubEnv('APPIMAGE', join(dir, 'Scalpel.AppImage'))
    writeFileSync(join(dir, 'Scalpel.AppImage'), '')
    check.mockResolvedValue(checked('Scalpel.AppImage'))
  }
  await start()
  expect(state()).toMatchObject({ updateVersion: version, requiresInstaller: false, updateReady: false })
  expect(download).not.toHaveBeenCalled()
  await HANDLERS.get('download-update')?.()
  expect(feed).toHaveBeenCalledWith(expect.objectContaining({ provider: 'generic', url: base(version) }))
  expect(send).toHaveBeenCalledWith('update-download-progress', 55)
  expect(state()).toMatchObject({ updateReady: true })
  expect(restart).not.toHaveBeenCalled()
  await HANDLERS.get('install-update')?.()
  expect(restart).toHaveBeenCalledWith(true, true)
})

it('continues only the exact target selected before the Electron 32 bridge restart', async () => {
  writeFileSync(join(profile, 'just-updated.json'), JSON.stringify({ version: '1.1.1' }))
  writeFileSync(
    join(profile, 'install-manifest.json'),
    JSON.stringify({ bridge: true, version: '1.1.1', electronVersion: process.versions.electron, continueTo: version }),
  )
  await start()
  expect(restart).toHaveBeenCalledWith(true, true)
})

it.each(['linux', 'darwin'] as const)('keeps the release link on managed or manual %s installs', async (platform) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  vi.stubEnv('APPIMAGE', '/opt/scalpel-poe/Scalpel.AppImage')
  await start()
  expect(send).toHaveBeenCalledWith('update-available', version, true)
  await HANDLERS.get('download-update')?.()
  await HANDLERS.get('install-update')?.()
  expect(download).not.toHaveBeenCalled()
  expect(restart).not.toHaveBeenCalled()
})

it('rejects metadata for a different version before downloading', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  check.mockResolvedValue(checked('Scalpel-Setup.exe', '1.1.3'))
  await start()
  await HANDLERS.get('download-update')?.()
  expect(download).not.toHaveBeenCalled()
  expect(state()).toMatchObject({ requiresInstaller: true, updateReady: false })
})

it('ignores a late check after switching channels', async () => {
  let resolveStable!: (value: Response) => void
  const fetchMock = vi
    .fn()
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveStable = resolve
      }),
    )
    .mockResolvedValueOnce(Response.json([{ ...release, tag_name: 'v1.1.3-rc1', assets: assets('1.1.3-rc1') }]))
  vi.stubGlobal('fetch', fetchMock)
  const updater = await start()
  updater.setUpdateChannel('beta')
  await vi.advanceTimersByTimeAsync(0)
  resolveStable(Response.json(release))
  await vi.advanceTimersByTimeAsync(0)
  expect(state()).toMatchObject({ updateVersion: '1.1.3-rc1' })
})

it('blocks downloads when there is a release advisory', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          ...release,
          assets: [...release.assets, { name: 'manifest.json', browser_download_url: 'legacy' }],
        }),
      )
      .mockResolvedValueOnce(Response.json({ brickedReleases: ['1.1.1'] })),
  )
  await start()
  expect(state()).toMatchObject({ updateVersion: null, brickedRelease: { version: '1.1.1' } })
})

it('rejects a corrupt portable download and keeps the original app running', async () => {
  vi.useRealTimers()
  const { downloadPortable, isPortableFolder } = await import('./portable')
  rmSync(join(root, 'Uninstall Scalpel.exe'))
  expect(isPortableFolder(root, profile)).toBe(true)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('wrong')))
  await expect(
    downloadPortable(
      root,
      profile,
      {
        name: 'Scalpel-Portable.zip',
        browser_download_url: 'zip',
        size: 5,
        digest: 'sha256:' + createHash('sha256').update('right').digest('hex'),
      },
      new AbortController().signal,
      vi.fn(),
    ),
  ).rejects.toThrow('checksum mismatch')
  expect(app.exit).not.toHaveBeenCalled()
  writeFileSync(join(root, 'notes.txt'), '')
  expect(isPortableFolder(root, profile)).toBe(false)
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
    vi.mocked(app.getVersion).mockReturnValue(running)
    const release = {
      tag_name: `v${remoteVersion}`,
      assets: assets(remoteVersion),
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(channel === 'stable' ? release : [release])))
    // Each case represents a fresh app launch, with no pending update from another case.
    vi.resetModules()
    const { initUpdater: init } = await import('./updater')
    const send = vi.fn()
    const win = { isDestroyed: () => false, webContents: { send } }
    init([() => win as unknown as Electron.BrowserWindow], channel)
    await vi.advanceTimersByTimeAsync(5000)
    if (notify) {
      expect(send).toHaveBeenCalledWith('update-available', remoteVersion, expect.any(Boolean))
    } else {
      expect(send).not.toHaveBeenCalled()
    }
    expect(HANDLERS.get('get-update-state')?.()).toMatchObject({
      updateVersion: notify ? remoteVersion : null,
      updateReady: false,
    })
  })
})
