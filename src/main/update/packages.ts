import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { app } from 'electron'
import { AppImageUpdater, NsisUpdater } from 'electron-updater'
import { downloadPortable, isPortableFolder, PORTABLE_ZIP, type ReleaseAsset } from './portable'
import { installAppImage, writableAppImage } from './appimage'
import { APPIMAGE } from './release'

export type Install = (failed: (error: Error) => void) => void | Promise<void>
export type Download = (signal: AbortSignal, progress: (value: number) => void) => Promise<Install>

// Pin the generic provider to the precise tag chosen by Scalpel's channel rules.
export function packageDownload(version: string, url: string, assets: ReleaseAsset[]): Download | undefined {
  if (!app.isPackaged) return
  const asset = (name: string) => assets.find((a) => a.name === name)
  const windows = process.platform === 'win32'
  const image = process.platform === 'linux' ? writableAppImage() : undefined
  if (windows) {
    const root = dirname(process.execPath)
    if (basename(process.execPath).toLowerCase() !== 'scalpel.exe') return
    if (!existsSync(join(root, 'Uninstall Scalpel.exe'))) {
      const zip = asset(PORTABLE_ZIP)
      const userData = app.getPath('userData')
      if (!zip || !isPortableFolder(root, userData)) return
      return async (signal, progress) => {
        const apply = await downloadPortable(root, userData, zip, signal, progress)
        return async () => {
          await apply()
          // Run before-quit/will-quit so plugins flush before the folder swap.
          app.quit()
        }
      }
    }
  } else if (!image) return

  const name = windows ? 'Scalpel-Setup.exe' : APPIMAGE
  if (!asset(name) || !asset(windows ? 'latest.yml' : 'latest-linux.yml')) return
  return async (signal, progress) => {
    const updater = windows ? new NsisUpdater() : new AppImageUpdater()
    // Older installers removed app-update.yml. Supply the cache configuration inside the bridge.
    if (windows && !existsSync(join(process.resourcesPath, 'app-update.yml'))) {
      updater.updateConfigPath = join(app.getAppPath(), 'scripts', 'bridge-update.yml')
    }
    updater.setFeedURL({ provider: 'generic', url, useMultipleRangeRequest: false })
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.disableWebInstaller = true
    // Scalpel compares rc numbers numerically. Semver alone sees rc10 as older than rc2.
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
    ) {
      throw new Error('Release and update metadata disagree')
    }
    signal.throwIfAborted()
    signal.addEventListener('abort', () => result.cancellationToken?.cancel(), { once: true })
    const files = await updater.downloadUpdate(result.cancellationToken)
    signal.throwIfAborted()
    if (image) return () => installAppImage(image, files[0], info.files[0].sha512)
    return (failed) => {
      // quitAndInstall returns void. BaseUpdater emits installation failures.
      updater.once('error', failed)
      updater.quitAndInstall(true, true)
    }
  }
}
