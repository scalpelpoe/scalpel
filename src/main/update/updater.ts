import { accessSync, constants, existsSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { app, type BrowserWindow, ipcMain } from 'electron'
import { AppImageUpdater, NsisUpdater } from 'electron-updater'
import { GITHUB_RELEASES_API, GITHUB_REPO_URL } from '@shared/endpoints'
import type { InstallManifest } from '@shared/types'
import { compareVersions, findBrickedMatch } from '@shared/version-match'
import { downloadPortable, isPortableFolder, PORTABLE_ZIP, type ReleaseAsset } from './portable'
import { selectListRelease } from './select-release'
import { registerDiagnosticProvider } from '../diagnostics'
import { stopHotkeyListener } from '../hotkeys'

const IS_DEV = !!process.env.ELECTRON_RENDERER_URL
const SETUP = 'Scalpel-Setup.exe'
const APPIMAGE = 'Scalpel.AppImage'
type Release = { tag_name: string; assets: ReleaseAsset[] }
type Install = () => void | Promise<void>
type Download = (signal: AbortSignal, progress: (value: number) => void) => Promise<Install>

let targetWindows: (() => BrowserWindow | null)[] = []
let currentChannel = 'stable'
let checking: symbol | null = null
let continueTo: string | undefined
let failedVersion: string | undefined
let brickedReleaseInfo: { version: string; message: string | null } | null = null
let pending: {
  version: string
  controller: AbortController
  download?: Download
  install?: Install
  progress: number | null
  installing?: boolean
} | null = null

function broadcast(channel: string, ...args: unknown[]): void {
  for (const getWin of targetWindows) {
    const win = getWin()
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'Scalpel-Updater', Accept: 'application/json' },
  })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' fetching ' + url)
  return res.json() as Promise<T>
}

function writableAppImage(): boolean {
  const path = process.env.APPIMAGE
  if (!path || !isAbsolute(path) || path.startsWith('/opt/scalpel-poe/')) return false
  try {
    accessSync(dirname(path), constants.W_OK)
    accessSync(path, constants.W_OK)
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

// Pick the tag using Scalpel's channel rules, then pin electron-updater's
// generic provider to that exact release. No second "latest" lookup can
// change the version shown in the overlay or opt a beta user into -exp.
function packageDownload(version: string, assets: ReleaseAsset[]): Download | undefined {
  if (!app.isPackaged || version === failedVersion) return
  const url = GITHUB_REPO_URL + '/releases/download/v' + version + '/'
  const asset = (name: string) => assets.find((a) => a.name === name && a.browser_download_url === url + name)
  const windows = process.platform === 'win32'
  const root = dirname(process.execPath)
  if (windows) {
    if (basename(process.execPath).toLowerCase() !== 'scalpel.exe') return
    if (!existsSync(join(root, 'Uninstall Scalpel.exe'))) {
      const zip = asset(PORTABLE_ZIP)
      const userData = app.getPath('userData')
      if (!zip || !isPortableFolder(root, userData)) return
      return async (signal, progress) => {
        const apply = await downloadPortable(root, userData, zip, signal, progress)
        return async () => {
          await apply()
          stopHotkeyListener()
          app.exit(0)
        }
      }
    }
  } else if (process.platform !== 'linux' || !writableAppImage()) return

  const name = windows ? SETUP : APPIMAGE
  if (!asset(name) || !asset(windows ? 'latest.yml' : 'latest-linux.yml')) return
  return async (signal, progress) => {
    const updater = windows ? new NsisUpdater() : new AppImageUpdater()
    // The pre-bridge installer explicitly removed app-update.yml. Its first
    // app-only update can supply the missing cache configuration inside ASAR.
    if (windows && !existsSync(join(process.resourcesPath, 'app-update.yml'))) {
      updater.updateConfigPath = join(app.getAppPath(), 'scripts', 'bridge-update.yml')
    }
    updater.setFeedURL({ provider: 'generic', url, useMultipleRangeRequest: false })
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.disableWebInstaller = true
    // compareVersions has already established an upgrade. Semver alone sees
    // rc10 as older than rc2. Require the exact tag again before downloading.
    updater.allowDowngrade = true
    updater.on('download-progress', ({ percent }) => progress(Math.floor(percent)))
    const result = await updater.checkForUpdates()
    const info = result?.updateInfo
    if (
      !result?.isUpdateAvailable ||
      info?.version !== version ||
      info.files.length !== 1 ||
      info.files[0].url !== name ||
      !info.files[0].sha512
    )
      throw new Error('Release and update metadata disagree')
    signal.throwIfAborted()
    signal.addEventListener('abort', () => result.cancellationToken?.cancel(), { once: true })
    await updater.downloadUpdate(result.cancellationToken)
    signal.throwIfAborted()
    return () => updater.quitAndInstall(true, true)
  }
}

function rescindUpdate(): void {
  if (!pending && !brickedReleaseInfo) return
  pending?.controller.abort()
  pending = null
  brickedReleaseInfo = null
  broadcast('update-rescinded')
}

function offer(version: string, download?: Download): void {
  rescindUpdate()
  pending = { version, download, controller: new AbortController(), progress: null }
  broadcast('update-available', version, !download)
}

async function checkForUpdates(): Promise<void> {
  if (IS_DEV || checking || pending?.installing) return
  const check = Symbol()
  checking = check
  try {
    const required =
      process.platform === 'darwin' ? 'Scalpel-arm64.dmg' : process.platform === 'linux' ? APPIMAGE : 'latest.yml'
    const release =
      currentChannel === 'beta' || currentChannel === 'experimental'
        ? selectListRelease(
            currentChannel,
            await fetchJson<Release[]>(GITHUB_RELEASES_API.replace('/latest', '')),
            required,
          )
        : await fetchJson<Release>(GITHUB_RELEASES_API)
    if (checking !== check || !release || !release.assets.some((a) => a.name === required)) return
    if (!/^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(release.tag_name)) return
    const version = release.tag_name.slice(1)
    const running = app.getVersion()
    const advisory = release.assets.find((a) => a.name === 'manifest.json')
    if (advisory) {
      const legacy = await fetchJson<InstallManifest>(advisory.browser_download_url)
      if (checking !== check || pending?.installing) return
      if (findBrickedMatch(legacy.brickedReleases, running)) {
        rescindUpdate()
        brickedReleaseInfo = { version: running, message: legacy.brickedMessage ?? null }
        broadcast('bricked-release', brickedReleaseInfo)
        return
      }
    }
    if (brickedReleaseInfo) rescindUpdate()
    if (compareVersions(version, running) <= 0 || pending?.version === version) return
    let download: Download | undefined
    try {
      download = packageDownload(version, release.assets)
    } catch (error) {
      console.warn('[Updater] Could not inspect installation:', error)
    }
    offer(version, download)
    if (continueTo === version && download) {
      continueTo = undefined
      await downloadUpdate(true)
    }
  } catch (error) {
    console.error('[Updater] Check failed:', error)
  } finally {
    if (checking === check) checking = null
  }
}

async function downloadUpdate(resume = false): Promise<void> {
  const update = pending
  if (!update?.download || update.progress !== null || update.install || update.installing) return
  update.progress = 0
  try {
    const install = await update.download(update.controller.signal, (percent) => {
      if (update === pending && update.progress !== percent) {
        update.progress = percent
        broadcast('update-download-progress', percent)
      }
    })
    if (pending !== update) return
    update.install = install
    update.progress = null
    if (resume) await installUpdate()
    else broadcast('update-downloaded')
  } catch (error) {
    if (update !== pending) return
    console.warn('[Updater] Download failed:', error)
    offer(update.version)
  }
}

const dataFile = (name: string) => join(app.getPath('userData'), name)
async function installUpdate(): Promise<void> {
  const update = pending
  if (!update?.install || update.installing) return
  update.installing = true
  try {
    writeFileSync(dataFile('just-updated.json'), JSON.stringify({ version: update.version }))
    await update.install()
  } catch (error) {
    console.warn('[Updater] Installation failed:', error)
    offer(update.version)
  }
}

function readState<T>(name: string, consume = false): T | undefined {
  try {
    const file = dataFile(name)
    const data = readFileSync(file, 'utf8')
    if (consume) unlinkSync(file)
    return JSON.parse(data)
  } catch {
    return undefined
  }
}

export function initUpdater(
  windows: (() => BrowserWindow | null)[],
  channel: string,
  onUpdateApplied?: () => void,
): void {
  targetWindows = windows
  currentChannel = channel
  const updated = readState<{ version: string }>('just-updated.json', true)
  if (updated) {
    if (updated.version !== app.getVersion()) {
      failedVersion = updated.version
    } else {
      const legacy = readState<InstallManifest>('install-manifest.json')
      if (
        process.platform === 'win32' &&
        legacy?.bridge &&
        legacy.version === updated.version &&
        legacy.electronVersion === process.versions.electron
      ) {
        continueTo = legacy.continueTo
      }
      if (!continueTo) {
        const state = readState<Record<string, unknown>>('overlay-state.json', true)
        setTimeout(() => {
          broadcast('update-applied', updated.version, state ?? null)
          onUpdateApplied?.()
        }, 3000)
      }
    }
  }
  if (!IS_DEV) {
    setTimeout(checkForUpdates, 5000)
    setInterval(checkForUpdates, 60000)
  }
}

export function setUpdateChannel(channel: string): void {
  if (channel === currentChannel || pending?.installing) return
  currentChannel = channel
  checking = null
  continueTo = undefined
  rescindUpdate()
  void checkForUpdates()
}

ipcMain.handle('dev-fake-update', (_event, version = '99.99.99') => {
  if (IS_DEV) offer(version)
})
ipcMain.handle('get-update-state', () => ({
  updateVersion: pending?.version ?? null,
  updateReady: !!pending?.install,
  updateProgress: pending?.progress ?? null,
  requiresInstaller: !!pending && !pending.download,
  brickedRelease: brickedReleaseInfo,
}))
ipcMain.handle('download-update', () => downloadUpdate())
ipcMain.handle('install-update', installUpdate)
ipcMain.on('save-overlay-state', (_event, state: Record<string, unknown>) => {
  try {
    writeFileSync(dataFile('overlay-state.json'), JSON.stringify(state))
  } catch {}
})
registerDiagnosticProvider('updateDiagnostics', () => ({
  currentChannel,
  updateAvailableVersion: pending?.version ?? null,
  updateReady: !!pending?.install,
  brickedReleaseVersion: brickedReleaseInfo?.version ?? null,
  failedVersion,
}))
