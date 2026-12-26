import { createHash, randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { app, type BrowserWindow, ipcMain } from 'electron'
import { GITHUB_RELEASES_API } from '@shared/endpoints'
import type { InstallManifest } from '@shared/types'
import { compareVersions, findBrickedMatch } from '@shared/version-match'
import { selectListRelease, UPDATE_MANIFEST } from './select-release'
import { downloadPackage, type PackageUpdate, selectPackage, startPackageUpdate } from './windows-package'
import { recordMainBreadcrumb, registerDiagnosticProvider } from '../diagnostics'
import { stopHotkeyListener } from '../hotkeys'
import { relaunchApp } from '../relaunch'

const CHECK_DELAY = 5000
const CHECK_INTERVAL = 60_000
const MAX_RETRIES = 3
// Sentinel version broadcast by the dev-fake-update IPC. Comically high so it
// can't ever collide with a real release version comparison.
const DEV_FAKE_VERSION = '99.99.99'
// Detects the dev server (`npm run dev`). Used to skip the periodic GitHub poll
// and the destructive download/install handlers so a dev session doesn't pull a
// packaged ASAR over the working source tree. Matches the inline check pattern
// used in app-window.ts, overlay.ts, and index.ts.
const IS_DEV = !!process.env.ELECTRON_RENDERER_URL

let targetWindows: (() => BrowserWindow | null)[] = []
let installDir: string = ''
let checking: symbol | null = null
let currentChannel: string = 'stable'
let pendingRemote: { manifest: InstallManifest; asarUrl: string; unpackedZipUrl: string } | null = null
let runtimeUpdate: {
  file: PackageUpdate
  manifest: InstallManifest
  dir: string
  controller: AbortController
  started: boolean
} | null = null
let continueTo: string | undefined
let failedVersion: string | undefined
// Cached state so the app window can pull current status on mount (events fired before
// the window opened would otherwise be missed).
let updateAvailableVersion: string | null = null
let updateReady = false
let requiresInstaller = false
let brickedReleaseInfo: { version: string; message: string | null } | null = null
let updaterInitialized = false

function broadcast(channel: string, ...args: unknown[]): void {
  for (const getWin of targetWindows) {
    const win = getWin()
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

/** User-writable directory for staging downloads before applying */
function getStagingDir(): string {
  return join(app.getPath('userData'), 'update-staging')
}

function readLocalManifest(): InstallManifest | null {
  // Check userData first (writable location), then installDir (legacy/bootstrapper)
  const userDataManifest = join(app.getPath('userData'), 'install-manifest.json')
  const installManifest = join(installDir, 'install-manifest.json')

  for (const p of [userDataManifest, installManifest]) {
    if (existsSync(p)) {
      try {
        return JSON.parse(readFileSync(p, 'utf8'))
      } catch {
        /* try next */
      }
    }
  }
  return null
}

function writeLocalManifest(manifest: InstallManifest): void {
  // Always write to userData (guaranteed writable)
  const manifestPath = join(app.getPath('userData'), 'install-manifest.json')
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Cache-Control': 'no-cache',
      'User-Agent': 'Scalpel-Updater',
      Accept: 'application/json',
    },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`)
  return res.json() as Promise<T>
}

async function downloadFile(
  url: string,
  dest: string,
  expectedSize: number,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} fetching ${url}`)

  const fileStream = createWriteStream(dest)
  const reader = res.body.getReader()
  let received = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    fileStream.write(Buffer.from(value))
    received += value.byteLength
    if (onProgress && expectedSize > 0) {
      onProgress(Math.round((received / expectedSize) * 100))
    }
  }

  await new Promise<void>((resolve, reject) => {
    fileStream.end(() => resolve())
    fileStream.on('error', reject)
  })
}

function computeSha512(filePath: string): string {
  const data = readFileSync(filePath)
  return createHash('sha512').update(data).digest('base64')
}

async function checkForUpdates(channel: string): Promise<void> {
  if (checking) return
  const check = Symbol(channel)
  checking = check

  try {
    // Fetch release from GitHub API.
    // Beta/experimental: fetch all releases (including pre-releases) and let
    // selectListRelease pick (experimental = newest installable of any kind;
    // beta = same but excludes `-exp`-tagged builds).
    // Stable channel: fetch only the latest non-pre-release.
    let release: { tag_name: string; assets: Array<{ name: string; browser_download_url: string }> }
    if (channel === 'beta' || channel === 'experimental') {
      const releases = await fetchJson<
        Array<{ tag_name: string; prerelease: boolean; assets: Array<{ name: string; browser_download_url: string }> }>
      >(GITHUB_RELEASES_API.replace('/latest', ''))
      const candidate = selectListRelease(channel, releases)
      if (!candidate) return
      release = candidate
    } else {
      release = await fetchJson<{
        tag_name: string
        assets: Array<{ name: string; browser_download_url: string }>
      }>(GITHUB_RELEASES_API)
    }

    if (checking !== check) return
    const asset = (name: string) => release.assets.find((a) => a.name === name)?.browser_download_url
    const manifestUrl = asset(UPDATE_MANIFEST)
    if (!manifestUrl) return
    const remote = await fetchJson<InstallManifest>(manifestUrl)
    if (checking !== check || release.tag_name !== `v${remote.version}`) return
    const local = readLocalManifest()
    const runningVersion = app.getVersion()

    const newer = compareVersions(remote.version, runningVersion) > 0
    if (findBrickedMatch(remote.brickedReleases, runningVersion)) {
      if (updateAvailableVersion || updateReady || pendingRemote) rescindUpdate()
      brickedReleaseInfo = { version: runningVersion, message: remote.brickedMessage ?? null }
      broadcast('bricked-release', brickedReleaseInfo)
      return
    }
    // Never hand the ASAR applier an update built for a different Electron ABI.
    if (process.platform === 'win32' && newer && remote.electronVersion !== process.versions.electron) {
      if (
        runtimeUpdate?.file.version === remote.version ||
        (requiresInstaller && updateAvailableVersion === remote.version)
      )
        return
      rescindUpdate()
      const file = app.isPackaged && failedVersion !== remote.version && selectPackage(remote, asset, process.execPath)
      if (!file) return offerManualInstall(remote.version)
      runtimeUpdate = {
        manifest: remote,
        file,
        dir: join(getStagingDir(), randomUUID()),
        controller: new AbortController(),
        started: false,
      }
      updateAvailableVersion = remote.version
      broadcast('update-available', remote.version)
      // The old updater already asked for Update + Restart. Only continue
      // that exact release on this first launch of the compatibility build.
      if (continueTo === remote.version) {
        continueTo = undefined
        await downloadRuntimeUpdate(true)
      }
      return
    }
    if (brickedReleaseInfo || requiresInstaller || runtimeUpdate) rescindUpdate()

    // If no local manifest, write one from current running versions
    if (!local) {
      const baseline: InstallManifest = {
        version: runningVersion,
        electronVersion: process.versions.electron,
        asarUrl: '',
        asarSha512: '',
        asarSize: 0,
        nativeModules: remote.nativeModules,
      }
      writeLocalManifest(baseline)
    } else if (local.version !== runningVersion) {
      // Manifest is stale (e.g. user manually reinstalled a newer version).
      // Sync it to the running version so we don't re-download what we already have.
      local.version = runningVersion
      local.electronVersion = process.versions.electron
      writeLocalManifest(local)
    }

    if (!newer || updateReady || pendingRemote?.manifest.version === remote.version) return
    if (process.platform === 'win32') {
      // The Windows release always ships both archives. Don't offer a partial
      // upload or allow a missing checksum to turn off verification.
      const asarUrl = asset(remote.asarUrl?.endsWith('/app-v2.asar') ? 'app-v2.asar' : 'app.asar')
      const unpackedZipUrl = asset('app-v2.asar.unpacked.zip')
      if (!asarUrl || !unpackedZipUrl || !remote.asarSha512 || !remote.unpackedSha512) return
      pendingRemote = { manifest: remote, asarUrl, unpackedZipUrl }
    }
    updateAvailableVersion = remote.version
    broadcast('update-available', remote.version)
  } catch (err) {
    console.error('[Updater] Check failed:', (err as Error).message)
  } finally {
    if (checking === check) checking = null
  }
}

function offerManualInstall(version: string): void {
  rescindUpdate()
  requiresInstaller = true
  updateAvailableVersion = version
  broadcast('update-available', version, true)
}

async function downloadRuntimeUpdate(resume: boolean): Promise<void> {
  const pending = runtimeUpdate
  if (!pending || pending.started) return
  pending.started = true
  try {
    await downloadPackage(pending.file, pending.dir, pending.controller.signal, (percent) => {
      if (pending === runtimeUpdate) broadcast('update-download-progress', percent)
    })
    if (pending !== runtimeUpdate) return
    updateReady = true
    if (resume) await installRuntimeUpdate()
    else broadcast('update-downloaded')
  } catch (error) {
    if (pending !== runtimeUpdate) return
    console.error('[Updater] Windows package download failed:', (error as Error).message)
    offerManualInstall(pending.file.version)
  }
}

async function installRuntimeUpdate(): Promise<void> {
  const pending = runtimeUpdate
  if (!pending || !updateReady) return
  updateReady = false
  const userData = app.getPath('userData')
  try {
    writeFileSync(join(userData, 'runtime-update.json'), JSON.stringify(pending.manifest))
    await startPackageUpdate(pending.file, pending.dir, userData)
  } catch (error) {
    console.error('[Updater] Windows package handoff failed:', (error as Error).message)
    offerManualInstall(pending.file.version)
    return
  }
  stopHotkeyListener()
  app.exit(0)
}

async function downloadAsarUpdate(): Promise<void> {
  if (!pendingRemote) return

  const pending = pendingRemote
  const { manifest: remote, asarUrl, unpackedZipUrl } = pending
  const stagingDir = getStagingDir()
  mkdirSync(stagingDir, { recursive: true })
  const asarNewPath = join(stagingDir, 'app.asar.new')
  let lastError: Error | null = null
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      await downloadFile(asarUrl, asarNewPath, remote.asarSize, (percent) => {
        if (pending === pendingRemote) broadcast('update-download-progress', percent)
      })
      if (pending !== pendingRemote) return

      const hash = computeSha512(asarNewPath)
      if (hash !== remote.asarSha512) {
        throw new Error(`Hash mismatch: expected ${remote.asarSha512}, got ${hash}`)
      }

      const unpackedZipPath = join(stagingDir, 'app.asar.unpacked.zip')
      await downloadFile(unpackedZipUrl, unpackedZipPath, remote.unpackedSize || 0)
      if (pending !== pendingRemote) return
      if (computeSha512(unpackedZipPath) !== remote.unpackedSha512) {
        throw new Error('Native module archive hash mismatch')
      }

      // Extract into an empty staging directory. Pass paths as data so
      // apostrophes and wildcard characters in profile names are literal.
      const unpackedDir = join(stagingDir, 'app.asar.unpacked')
      rmSync(unpackedDir, { recursive: true, force: true })
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:SCALPEL_ZIP, $env:SCALPEL_DEST)',
        ],
        {
          stdio: 'ignore',
          windowsHide: true,
          env: { ...process.env, SCALPEL_ZIP: unpackedZipPath, SCALPEL_DEST: unpackedDir },
        },
      )
      unlinkSync(unpackedZipPath)

      // Write pending manifest to staging
      writeFileSync(join(stagingDir, 'manifest.pending.json'), JSON.stringify(remote, null, 2))

      updateReady = true
      broadcast('update-downloaded')
      pendingRemote = null
      return
    } catch (err) {
      if (pending !== pendingRemote) return
      lastError = err as Error
      console.error(`[Updater] Download attempt ${attempt} failed:`, lastError.message)
      try {
        if (existsSync(asarNewPath)) unlinkSync(asarNewPath)
      } catch {
        /* ignore cleanup errors */
      }
    }
  }

  console.error('[Updater] All download attempts failed:', lastError?.message)
}

export function initUpdater(
  windows: Array<() => BrowserWindow | null>,
  dir: string,
  channel: string,
  onUpdateApplied?: () => void,
): void {
  targetWindows = windows
  installDir = dir
  currentChannel = channel
  updaterInitialized = true

  // Older versions wrote a VBS wrapper here and never cleaned it up; AV scanners
  // flag it at rest (#448). Best-effort delete.
  try {
    unlinkSync(join(app.getPath('userData'), 'apply-update.vbs'))
  } catch {
    /* absent or locked, fine */
  }

  // Check if we just updated and notify renderer
  const justUpdatedPath = join(app.getPath('userData'), 'just-updated.json')
  const overlayStatePath = join(app.getPath('userData'), 'overlay-state.json')
  const runtimePath = join(app.getPath('userData'), 'runtime-update.json')
  if (existsSync(runtimePath)) {
    try {
      const target: InstallManifest = JSON.parse(readFileSync(runtimePath, 'utf8'))
      unlinkSync(runtimePath)
      if (target.version === app.getVersion() && target.electronVersion === process.versions.electron) {
        writeLocalManifest(target)
        writeFileSync(justUpdatedPath, JSON.stringify({ version: target.version }))
      } else {
        failedVersion = target.version
      }
    } catch (error) {
      console.warn('[Updater] Could not confirm package update:', (error as Error).message)
    }
  }
  if (existsSync(justUpdatedPath)) {
    try {
      const { version } = JSON.parse(readFileSync(justUpdatedPath, 'utf8'))
      unlinkSync(justUpdatedPath)
      const installed = readLocalManifest()
      if (
        version === app.getVersion() &&
        installed &&
        installed.version === version &&
        installed.electronVersion === process.versions.electron
      ) {
        continueTo = installed.continueTo
      }

      let savedState: Record<string, unknown> | null = null
      if (!continueTo && existsSync(overlayStatePath)) {
        try {
          savedState = JSON.parse(readFileSync(overlayStatePath, 'utf8'))
        } catch {}
        try {
          unlinkSync(overlayStatePath)
        } catch {}
      }

      // Send after a delay so the renderer is fully ready
      if (!continueTo && version === app.getVersion())
        setTimeout(() => {
          broadcast('update-applied', version, savedState)
          onUpdateApplied?.()
        }, 3000)
    } catch {
      try {
        unlinkSync(justUpdatedPath)
      } catch {}
    }
  }

  const check = (): void => {
    checkForUpdates(currentChannel).catch((err) => {
      console.error('[Updater] Check failed:', err.message)
    })
  }
  // Skip the real GitHub poll under the dev server -- otherwise the periodic check
  // would pull a packaged ASAR over the working source tree. Channel switching
  // (setUpdateChannel) also calls checkForUpdates, but bails on IS_DEV for the same
  // reason. Dev can still exercise the banner state machine via the dev-fake-update
  // IPC below.
  if (!IS_DEV) {
    setTimeout(check, CHECK_DELAY)
    setInterval(check, CHECK_INTERVAL)
  }
}

function rescindUpdate(): void {
  if (!updateAvailableVersion && !pendingRemote && !updateReady && !brickedReleaseInfo) return
  updateAvailableVersion = null
  pendingRemote = null
  runtimeUpdate?.controller.abort()
  runtimeUpdate = null
  updateReady = false
  requiresInstaller = false
  brickedReleaseInfo = null
  broadcast('update-rescinded')
}

/** Drop any pending update or installer notice before checking the new channel. */
export function setUpdateChannel(channel: string): void {
  if (channel === currentChannel) return
  currentChannel = channel
  checking = null
  continueTo = undefined
  rescindUpdate()
  if (IS_DEV) return
  checkForUpdates(currentChannel).catch((err) => {
    console.error('[Updater] Channel-switch check failed:', (err as Error).message)
  })
}

// Dev-only: inject a fake "update available" event so the channel-switch rescind
// flow can be tested without a real GitHub release. Real periodic checks are gated
// off in dev so the renderer's banner state would otherwise stay empty. Production
// builds ignore this IPC since IS_DEV is false and the early-return below trips.
ipcMain.handle('dev-fake-update', (_event, version: string = DEV_FAKE_VERSION) => {
  if (!IS_DEV) return
  updateAvailableVersion = version
  broadcast('update-available', version)
})

ipcMain.handle('get-update-state', () => ({
  updateVersion: updateAvailableVersion,
  requiresInstaller,
  updateReady,
  brickedRelease: brickedReleaseInfo,
}))

ipcMain.handle('download-update', async () => {
  // Linux and macOS keep release notifications, but the in-place swap is Windows-only.
  if (IS_DEV || process.platform !== 'win32') return
  if (runtimeUpdate) return downloadRuntimeUpdate(false)
  await downloadAsarUpdate()
})

ipcMain.on('save-overlay-state', (_event, state: Record<string, unknown>) => {
  try {
    writeFileSync(join(app.getPath('userData'), 'overlay-state.json'), JSON.stringify(state))
  } catch {
    /* non-critical */
  }
})

/** Whether the applier has to replace resources/app.asar.unpacked. The asar is packed
 *  with `unpack: '*.node'`, so that tree holds native binaries and nothing else: it is
 *  stale only when a native module version actually moved (or the install is missing it).
 *  Answering "no" is what keeps a normal update free of xcopy, and so free of a console
 *  flash (#543). Errs toward copying whenever it cannot tell. */
function unpackedNeedsReplacing(destDir: string, pendingManifestPath: string): boolean {
  if (!existsSync(destDir)) return true
  try {
    const pending: InstallManifest = JSON.parse(readFileSync(pendingManifestPath, 'utf8'))
    const local = readLocalManifest()
    if (!local) return true
    const names = new Set([...Object.keys(pending.nativeModules ?? {}), ...Object.keys(local.nativeModules ?? {})])
    for (const name of names) {
      if (pending.nativeModules?.[name] !== local.nativeModules?.[name]) return true
    }
    return false
  } catch {
    return true
  }
}

ipcMain.handle('install-update', () => {
  if (IS_DEV || process.platform !== 'win32' || requiresInstaller) return
  if (runtimeUpdate) return installRuntimeUpdate()
  const stagingDir = getStagingDir()
  const asarNew = join(stagingDir, 'app.asar.new')
  const pendingManifest = join(stagingDir, 'manifest.pending.json')
  const resourcesDir = process.resourcesPath || join(dirname(process.execPath), 'resources')
  const asarPath = join(resourcesDir, 'app.asar')
  const asarUnpackedSrc = join(stagingDir, 'app.asar.unpacked')
  const asarUnpackedDest = join(resourcesDir, 'app.asar.unpacked')
  const exePath = process.execPath
  const userDataDir = app.getPath('userData')

  if (!existsSync(asarNew)) {
    // No pending update, just relaunch. app.exit() skips before-quit/will-quit,
    // so stop the uiohook worker explicitly here -- otherwise it tears down
    // during env cleanup with events in flight (tsfn-proxy abort risk).
    recordMainBreadcrumb('updater: relaunch (no pending update)')
    stopHotkeyListener()
    relaunchApp()
    app.exit(0)
    return
  }

  // A manual install can leave an older runtime's staged update in AppData.
  let pending: InstallManifest
  try {
    pending = JSON.parse(readFileSync(pendingManifest, 'utf8'))
    if (pending.electronVersion !== process.versions.electron) return
  } catch {
    return
  }

  // Save the version we're updating to so we can show a banner after restart
  try {
    writeFileSync(join(userDataDir, 'just-updated.json'), JSON.stringify({ version: pending.version }))
  } catch {
    /* non-critical */
  }

  const batPath = join(userDataDir, 'apply-update.bat')
  // Every line below must be a cmd BUILT-IN (copy, move, rmdir, start, del, if, for,
  // set, goto). The batch runs detached and therefore has no console of its own, so any
  // external executable it launches allocates its own visible one and flashes on screen
  // (#543). `ping`/`timeout`/`xcopy`/`robocopy`/`powershell` are all disqualified for
  // that reason alone; updater.test.ts enforces this. See buildApplyScript's tests.
  const batLines = ['@echo off', 'setlocal enableextensions']

  // The old process still has app.asar mapped when this starts, so the first copy
  // attempts fail with a sharing violation. Retry until it releases rather than sleeping
  // a fixed two seconds: it is both faster on a quick machine and survives a slow one.
  // `for /l ... do rem` is a built-in spin, used purely to pace the retries.
  const retryCopy = (src: string, dest: string, label: string): string[] => [
    `set /a ${label}=0`,
    `:${label}_retry`,
    `copy /y "${src}" "${dest}" >nul 2>&1`,
    `if not errorlevel 1 goto ${label}_done`,
    `set /a ${label}+=1`,
    `if %${label}% geq 600 goto giveup`,
    'for /l %%i in (1,1,120000) do rem',
    `goto ${label}_retry`,
    `:${label}_done`,
  ]

  batLines.push(...retryCopy(asarNew, asarPath, 'asar'))

  // The unpacked tree is nothing but .node binaries, so it only needs replacing when a
  // native module version actually moved. Skipping it otherwise is what leaves the
  // common update with no external command at all. When it IS needed this uses xcopy,
  // which flashes once but is the proven, copy-before-delete option; a built-in
  // rmdir-then-move would leave the install with no native modules if it failed midway.
  if (existsSync(asarUnpackedSrc) && unpackedNeedsReplacing(asarUnpackedDest, pendingManifest)) {
    batLines.push(`xcopy /y /e /i "${asarUnpackedSrc}" "${asarUnpackedDest}"`)
  }
  // Update manifest
  if (existsSync(pendingManifest)) {
    batLines.push(`copy /y "${pendingManifest}" "${join(userDataDir, 'install-manifest.json')}" >nul`)
  }
  // Clean up staging, relaunch, self-delete
  batLines.push(
    `rmdir /s /q "${stagingDir}"`,
    `start "" "${exePath}"`,
    `del "%~f0"`,
    'goto :eof',
    // Copy never succeeded. Leave staging intact so the next launch can retry, and get
    // the user back into a running app rather than stranding them on a dead install.
    ':giveup',
    `start "" "${exePath}"`,
    `del "%~f0"`,
  )

  writeFileSync(batPath, batLines.join('\r\n'))

  // `detached: true` is load-bearing and must never be removed. libuv assigns every
  // non-detached child on Windows to a global job object created with
  // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, so `app.exit(0)` below closes that handle and
  // Windows kills the batch instantly -- measured: it dies before its first line, so no
  // update ever applies and the user relaunches on the old version. `.unref()` only
  // drops the child from our event loop; it does nothing for process lifetime.
  // UV_PROCESS_DETACHED is the only flag that makes libuv skip the job assignment.
  // The cost is #543: DETACHED_PROCESS makes Windows ignore CREATE_NO_WINDOW, so the
  // external commands the batch runs (ping/xcopy/powershell) each flash a console
  // window. A console flash is an acceptable cost; an update that never lands is not.
  // A VBS wrapper used to do the hiding, but AV heuristics flag app-written VBS as
  // dropper behavior (#448).
  spawn('cmd.exe', ['/c', batPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref()

  recordMainBreadcrumb('updater: exit to apply update')
  stopHotkeyListener()
  app.exit(0)
})

function getUpdateDiagnostics(): Record<string, unknown> {
  const local = readLocalManifest()
  let stagingUpdatePresent = false
  try {
    const stagingDir = getStagingDir()
    stagingUpdatePresent =
      existsSync(stagingDir) && readdirSync(stagingDir).filter((f) => !f.startsWith('.')).length > 0
  } catch {
    /* staging dir unavailable */
  }
  return {
    updaterInitialized,
    currentChannel,
    updateAvailableVersion,
    updateReady,
    pendingRemoteVersion: pendingRemote?.manifest.version ?? null,
    brickedReleaseVersion: brickedReleaseInfo?.version ?? null,
    localManifestVersion: local?.version ?? null,
    localManifestElectronVersion: local?.electronVersion ?? null,
    localManifestNativeModules: local?.nativeModules ?? {},
    stagingUpdatePresent,
  }
}

registerDiagnosticProvider('updateDiagnostics', getUpdateDiagnostics)
