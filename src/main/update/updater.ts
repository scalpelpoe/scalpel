import { dirname } from 'node:path'
import { app, type BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { UpdateOverlayState, UpdateState } from '@shared/contracts/updates'
import { compareVersions, findBrickedMatch } from '@shared/version-match'
import { registerDiagnosticProvider } from '../diagnostics'
import { discard, saveHandoff, takeHandoff } from './handoff'
import { type Download, type Install, packageDownload } from './packages'
import { cleanupPortable } from './portable'
import { getRelease } from './release'

const IS_DEV = !!process.env.ELECTRON_RENDERER_URL
const CHECK_INTERVAL = 15 * 60_000
const channels = IPC_CHANNELS.UPDATES

let targetWindows: (() => BrowserWindow | null)[] = []
let currentChannel = 'stable'
let checking: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let failedVersion: string | undefined
let brickedRelease: UpdateState['brickedRelease'] = null
let pending:
  | {
      version: string
      controller: AbortController
      download?: Download
      install?: Install
      progress: number | null
      installing?: boolean
    }
  | undefined

function broadcast(channel: string, ...args: unknown[]): void {
  for (const getWin of targetWindows) {
    const win = getWin()
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

function state(): UpdateState {
  return {
    updateVersion: pending?.version ?? null,
    updateReady: !!pending?.install,
    updateProgress: pending?.progress ?? null,
    requiresInstaller: !!pending && !pending.download,
    installing: !!pending?.installing,
    brickedRelease,
  }
}

function notify(): void {
  broadcast(channels.STATE_EVENT, state())
}

function clear(): void {
  pending?.controller.abort()
  pending = undefined
  brickedRelease = null
}

function offer(version: string, download?: Download): void {
  clear()
  pending = { version, download, controller: new AbortController(), progress: null }
  notify()
}

async function checkForUpdates(resume?: ReturnType<typeof takeHandoff>, delay = CHECK_INTERVAL): Promise<void> {
  if (IS_DEV || checking) return
  const check = new AbortController()
  checking = check
  let next = CHECK_INTERVAL
  try {
    if (pending?.installing) return
    const signal = AbortSignal.any([check.signal, AbortSignal.timeout(30_000)])
    const release = await getRelease(currentChannel, signal)
    if (check.signal.aborted || pending?.installing) return
    const running = app.getVersion()
    if (release && findBrickedMatch(release.brickedReleases, running)) {
      clear()
      brickedRelease = { version: running, message: release.brickedMessage ?? null }
      notify()
      return
    }
    // A successful check is authoritative, including a withdrawn release.
    // On network errors keep the previous state and back off instead.
    if (!release || compareVersions(release.version, running) <= 0) {
      if (pending || brickedRelease) {
        clear()
        notify()
      }
      return
    }
    const { version, url, assets } = release
    let download: Download | undefined
    try {
      if (version !== failedVersion) download = packageDownload(version, url, assets)
    } catch (error) {
      console.warn('[Updater] Could not inspect installation:', error)
    }
    // Re-evaluate the package when a partial upload completes or a download failed.
    if (pending?.version === version && !!pending.download === !!download) return
    offer(version, download)
    if (resume?.continueTo === version && download) await downloadUpdate(resume)
  } catch (error) {
    if (!check.signal.aborted) {
      console.warn('[Updater] Check failed:', error)
      next = Math.min(delay * 2, 4 * CHECK_INTERVAL)
    }
  } finally {
    if (checking === check) {
      checking = undefined
      // Only the first check after the bridge launch may continue automatically.
      timer = setTimeout(() => checkForUpdates(undefined, next), next)
    }
  }
}

async function downloadUpdate(resume?: ReturnType<typeof takeHandoff>): Promise<void> {
  const update = pending
  if (!update?.download || update.progress !== null || update.install || update.installing) return
  update.progress = 0
  notify()
  try {
    const install = await update.download(update.controller.signal, (percent) => {
      if (update === pending && update.progress !== percent) {
        update.progress = percent
        notify()
      }
    })
    if (pending !== update) return
    update.install = install
    update.progress = null
    if (resume) await installUpdate(resume.state)
    else notify()
  } catch (error) {
    if (update !== pending) return
    console.warn('[Updater] Download failed:', error)
    offer(update.version)
  }
}

async function installUpdate(overlay?: unknown): Promise<void> {
  const update = pending
  if (!update?.install || update.installing) return
  update.installing = true
  notify()
  const failed = (error: unknown): void => {
    if (pending !== update) return
    console.warn('[Updater] Installation failed:', error)
    discard()
    offer(update.version)
  }
  try {
    saveHandoff(update.version, overlay)
    await update.install(failed)
  } catch (error) {
    failed(error)
  }
}

export function initUpdater(
  windows: (() => BrowserWindow | null)[],
  channel: string,
  onUpdateApplied?: () => void,
): void {
  targetWindows = windows
  currentChannel = channel
  if (IS_DEV) return
  if (process.platform === 'win32' && app.isPackaged) {
    void cleanupPortable(dirname(process.execPath))
  }
  const updated = takeHandoff()
  if (updated && updated.version !== app.getVersion()) {
    failedVersion = updated.version
  } else if (updated && !updated.continueTo) {
    setTimeout(() => {
      broadcast(channels.APPLIED_EVENT, updated.version, updated.state ?? null)
      onUpdateApplied?.()
    }, 3000)
  }
  timer = setTimeout(() => checkForUpdates(failedVersion ? undefined : updated), 5000)
}

export function setUpdateChannel(channel: string): void {
  if (channel === currentChannel || pending?.installing) return
  currentChannel = channel
  clearTimeout(timer)
  checking?.abort()
  checking = undefined
  clear()
  notify()
  void checkForUpdates()
}

function isUpdateWindow(event: IpcMainInvokeEvent): boolean {
  return (
    event.senderFrame === event.sender.mainFrame &&
    targetWindows.some((getWin) => getWin()?.webContents === event.sender)
  )
}

ipcMain.handle(channels.DEV_FAKE_UPDATE, (event, version = '99.99.99') => {
  if (IS_DEV && isUpdateWindow(event) && typeof version === 'string') offer(version)
})
ipcMain.handle(channels.GET_STATE, state)
ipcMain.handle(channels.DOWNLOAD, (event) => {
  if (isUpdateWindow(event)) return downloadUpdate()
})
ipcMain.handle(channels.INSTALL, (event, overlay?: UpdateOverlayState) => {
  if (isUpdateWindow(event)) return installUpdate(overlay)
})
registerDiagnosticProvider('updateDiagnostics', () => ({
  currentChannel,
  updateAvailableVersion: pending?.version ?? null,
  updateReady: !!pending?.install,
  brickedReleaseVersion: brickedRelease?.version ?? null,
  failedVersion,
}))
