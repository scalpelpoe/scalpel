/// <reference types="vite/client" />
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { InstallManifest } from '@shared/contracts/updates'
import { GITHUB_REPO_URL } from '@shared/endpoints'
import applyPackage from './apply-package.ps1?raw'

const MAX_PACKAGE_SIZE = 512 * 1024 * 1024
const packages = { installer: 'Scalpel-Setup.exe', portable: 'Scalpel-Portable.zip' } as const

export interface PackageUpdate {
  version: string
  name: (typeof packages)[keyof typeof packages]
  url: string
  sha512: string
  size: number
}

/** Setup and portable builds use the same executable. Only the per-user NSIS
 * installation has an uninstaller. The helper also checks its registry path. */
export function selectPackage(
  manifest: InstallManifest,
  asset: (name: string) => string | undefined,
  exe: string,
): PackageUpdate | null {
  if (basename(exe).toLowerCase() !== 'scalpel.exe' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(manifest.version))
    return null
  const kind = existsSync(join(dirname(exe), 'Uninstall Scalpel.exe')) ? 'installer' : 'portable'
  const name = packages[kind]
  const file = manifest.windows?.[kind]
  if (!file || !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > MAX_PACKAGE_SIZE) return null
  if (typeof file.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512)) return null
  const url = `${GITHUB_REPO_URL}/releases/download/v${manifest.version}/${name}`
  if (asset(name) !== url) return null
  return { version: manifest.version, name, url, sha512: file.sha512, size: file.size }
}

export async function downloadPackage(
  update: PackageUpdate,
  dir: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<void> {
  const request = AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)])
  const response = await fetch(update.url, { signal: request })
  if (!response.ok || !response.body) throw new Error(`Package download failed (HTTP ${response.status})`)
  const hash = createHash('sha512')
  const reader = response.body.getReader()
  let size = 0
  let lastPercent = -1
  async function* chunks() {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) return
        size += value.byteLength
        if (size > update.size) throw new Error('Package exceeds its declared size')
        hash.update(value)
        const percent = Math.floor((size / update.size) * 100)
        if (lastPercent !== percent) onProgress(percent)
        lastPercent = percent
        yield value
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
  }

  await mkdir(dir, { recursive: true })
  const dest = join(dir, update.name)
  try {
    await pipeline(chunks(), createWriteStream(dest), { signal: request })
    if (size !== update.size || hash.digest('base64') !== update.sha512)
      throw new Error('Package integrity check failed')
  } catch (error) {
    await rm(dest, { force: true })
    throw error
  }
}

/** Paths are data, including apostrophes, brackets and spaces. Run outside
 * the install directory so neither PowerShell nor its cwd locks it. */
export function startPackageUpdate(update: PackageUpdate, dir: string, userData: string): Promise<void> {
  // Directly detached Windows PowerShell can exit successfully without running
  // the script. Detach cmd instead. Only the fixed command passes through cmd,
  // keeping the bundled script and all paths out of its argument parser.
  const command =
    'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "& ([scriptblock]::Create($env:SCALPEL_HELPER))"'
  const helper = spawn('cmd.exe', ['/d', '/c', command], {
    cwd: dir,
    detached: true,
    windowsHide: true,
    windowsVerbatimArguments: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      SCALPEL_HELPER: applyPackage,
      SCALPEL_PARENT: String(process.pid),
      SCALPEL_EXE: process.execPath,
      SCALPEL_DATA: userData,
      SCALPEL_PACKAGE: join(dir, update.name),
      SCALPEL_HASH: update.sha512,
      SCALPEL_VERSION: update.version,
    },
  })
  return new Promise((resolve, reject) => {
    helper.once('error', reject)
    helper.once('spawn', () => {
      helper.unref()
      resolve()
    })
  })
}
