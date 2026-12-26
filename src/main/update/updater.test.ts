import { app } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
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
const once = vi.hoisted(() => vi.fn())
const relaunch = vi.hoisted(() => vi.fn())
const resourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getVersion: vi.fn(),
    getAppPath: () => dir,
    getPath: () => join(dir, 'profile'),
    quit: vi.fn(),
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
    once = once
    on(_event: string, handler: (progress: { percent: number }) => void) {
      download.mockImplementation(async () => {
        handler({ percent: 55 })
        return [join(dir, 'downloaded')]
      })
    }
  }
  return { NsisUpdater: Updater, AppImageUpdater: Updater }
})
vi.mock('../diagnostics', () => ({ registerDiagnosticProvider: vi.fn() }))
vi.mock('../relaunch', () => ({ relaunchApp: relaunch }))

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
const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame }
const request = (channel: string, ...args: unknown[]) => HANDLERS.get(channel)?.(event, ...args)
const interval = 15 * 60_000
const checked = (name: string, v = version) => ({
  isUpdateAvailable: true,
  updateInfo: { version: v, files: [{ url: name, sha512: createHash('sha512').update('new').digest('base64') }] },
})

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.stubEnv('ELECTRON_RENDERER_URL', undefined)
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
  if (resourcesPath) Object.defineProperty(process, 'resourcesPath', resourcesPath)
  else Reflect.deleteProperty(process, 'resourcesPath')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  rmSync(dir, { force: true, recursive: true })
})

async function start(channel = 'stable') {
  const updater = await import('./updater')
  updater.initUpdater([() => window], channel)
  await vi.advanceTimersByTimeAsync(5000)
  return updater
}

it.each(['win32', 'linux'] as const)('shows download progress and waits for Restart on %s', async (platform) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  if (platform === 'linux') {
    vi.stubEnv('APPIMAGE', join(dir, 'Scalpel.AppImage'))
    writeFileSync(join(dir, 'Scalpel.AppImage'), 'old')
    writeFileSync(join(dir, 'downloaded'), 'new')
    check.mockResolvedValue(checked('Scalpel.AppImage'))
  }
  await start()
  expect(state()).toMatchObject({ updateVersion: version, requiresInstaller: false, updateReady: false })
  expect(download).not.toHaveBeenCalled()
  await request('download-update')
  expect(feed).toHaveBeenCalledWith(expect.objectContaining({ provider: 'generic', url: base(version) }))
  expect(send).toHaveBeenCalledWith('update-state', expect.objectContaining({ updateProgress: 0 }))
  expect(send).toHaveBeenCalledWith('update-state', expect.objectContaining({ updateProgress: 55 }))
  expect(state()).toMatchObject({ updateReady: true })
  expect(restart).not.toHaveBeenCalled()
  await request('install-update')
  if (platform === 'linux') {
    expect(readFileSync(join(dir, 'Scalpel.AppImage'), 'utf8')).toBe('new')
    expect(relaunch).toHaveBeenCalledOnce()
    expect(app.quit).toHaveBeenCalledOnce()
    expect(restart).not.toHaveBeenCalled()
  } else expect(restart).toHaveBeenCalledWith(true, true)
})

function bridge() {
  writeFileSync(join(profile, 'just-updated.json'), JSON.stringify({ version: '1.1.1' }))
  writeFileSync(
    join(profile, 'install-manifest.json'),
    JSON.stringify({ bridge: true, version: '1.1.1', electronVersion: process.versions.electron, continueTo: version }),
  )
}

it('continues only the exact target selected before the Electron 32 bridge restart', async () => {
  bridge()
  await start()
  expect(restart).toHaveBeenCalledWith(true, true)
})

it.each(['linux', 'darwin'] as const)('keeps the release link on managed or manual %s installs', async (platform) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  vi.stubEnv('APPIMAGE', '/opt/scalpel-poe/Scalpel.AppImage')
  await start()
  expect(send).toHaveBeenCalledWith(
    'update-state',
    expect.objectContaining({ updateVersion: version, requiresInstaller: true }),
  )
  await request('download-update')
  await request('install-update')
  expect(download).not.toHaveBeenCalled()
  expect(restart).not.toHaveBeenCalled()
})

it('rejects metadata for a different version before downloading', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  check.mockResolvedValue(checked('Scalpel-Setup.exe', '1.1.3'))
  await start()
  await request('download-update')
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
          assets: [...release.assets, { name: 'manifest.json', browser_download_url: base(version) + 'manifest.json' }],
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
  expect(app.quit).not.toHaveBeenCalled()
  for (const file of ['notes.txt', 'data.bin', 'my-tools.dll', 'archive.pak', 'resources/unrelated.txt']) {
    writeFileSync(join(root, file), '')
    expect(isPortableFolder(root, profile)).toBe(false)
    rmSync(join(root, file))
  }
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
    vi.mocked(app.getVersion).mockReturnValue(running)
    const release = {
      tag_name: `v${remoteVersion}`,
      assets: assets(remoteVersion),
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(channel === 'stable' ? release : [release])))
    await start(channel)
    if (notify)
      expect(send).toHaveBeenCalledWith('update-state', expect.objectContaining({ updateVersion: remoteVersion }))
    else expect(send).not.toHaveBeenCalled()
    expect(state()).toMatchObject({
      updateVersion: notify ? remoteVersion : null,
      updateReady: false,
    })
  })
})

it('withdraws a ready update on the next 15-minute check', async () => {
  await start()
  await request('download-update')
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...release, tag_name: 'v1.1.1' }))
  await vi.advanceTimersByTimeAsync(interval - 1)
  expect(fetch).toHaveBeenCalledOnce()
  expect(state()).toMatchObject({ updateReady: true })
  await vi.advanceTimersByTimeAsync(1)
  expect(state()).toMatchObject({ updateReady: false, updateVersion: null })
  await request('install-update')
  expect(restart).not.toHaveBeenCalled()
})

it('recovers from a partial upload without restarting a bridge during later polls', async () => {
  bridge()
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ...release, assets: release.assets.slice(0, 1) }))
      .mockResolvedValueOnce(Response.json(release)),
  )
  await start()
  expect(state()).toMatchObject({ requiresInstaller: true })
  await vi.advanceTimersByTimeAsync(interval)
  expect(state()).toMatchObject({ requiresInstaller: false, updateVersion: version })
  expect(download).not.toHaveBeenCalled()
  expect(restart).not.toHaveBeenCalled()
})

it('clears the restart marker on emitted installation errors and permits retry', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await start()
  await request('download-update')
  const marker = join(profile, 'just-updated.json')
  await request('install-update', { view: 'item' })
  expect(JSON.parse(readFileSync(marker, 'utf8'))).toMatchObject({ version, state: { view: 'item' } })
  expect(once).toHaveBeenCalledWith('error', expect.any(Function))
  once.mock.calls[0][1](new Error('install failed'))
  expect(existsSync(marker)).toBe(false)
  expect(state()).toMatchObject({ requiresInstaller: true, installing: false, updateReady: false })
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(release))
  await vi.advanceTimersByTimeAsync(interval)
  await request('download-update')
  expect(state()).toMatchObject({ requiresInstaller: false, updateReady: true })
})

it('leaves the running AppImage intact if staging fails', async () => {
  vi.useRealTimers()
  const path = join(dir, 'Scalpel-1.1.1.AppImage')
  vi.stubEnv('APPIMAGE', path)
  writeFileSync(path, 'previous')
  const { installAppImage } = await import('./appimage')
  writeFileSync(join(dir, 'downloaded'), 'corrupt')
  await expect(installAppImage(path, join(dir, 'downloaded'), 'expected')).rejects.toThrow('checksum mismatch')
  expect(readFileSync(path, 'utf8')).toBe('previous')
  expect(relaunch).not.toHaveBeenCalled()
})

it('only cleans up staging marked for this installation', async () => {
  vi.useRealTimers()
  const { cleanupPortable } = await import('./portable')
  const stage = root + '.update-scalpel'
  mkdirSync(stage)
  await cleanupPortable(root)
  expect(existsSync(stage)).toBe(true)
  writeFileSync(join(stage, '.scalpel-update'), root)
  await cleanupPortable(root)
  expect(existsSync(stage)).toBe(false)
})

it('ignores a download request outside the app and overlay', async () => {
  await start()
  await HANDLERS.get('download-update')?.({ sender: {} })
  expect(download).not.toHaveBeenCalled()
})
