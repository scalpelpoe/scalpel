import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, lstatSync, readdirSync } from 'node:fs'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import extract from 'extract-zip'

export const PORTABLE_ZIP = 'Scalpel-Portable.zip'

export interface ReleaseAsset {
  name: string
  browser_download_url: string
  size: number
  digest?: string
}

function isBundle(root: string): boolean {
  return (
    existsSync(join(root, 'Scalpel.exe')) &&
    existsSync(join(root, 'resources', 'app.asar')) &&
    existsSync(join(root, 'resources', 'app.asar.unpacked'))
  )
}

// A ZIP can be unpacked in a shared folder. Never rename that folder or the
// user's profile. Keep the original bundle alongside the new one for recovery.
export function isPortableFolder(root: string, userData: string): boolean {
  const profile = relative(root, userData)
  if (!isAbsolute(profile) && profile !== '..' && !profile.startsWith('..' + sep)) return false
  if (root === dirname(root) || !isBundle(root) || lstatSync(root).isSymbolicLink()) return false
  return readdirSync(root).every((name) =>
    /^(Scalpel\.exe|resources|locales|LICENSE\.electron\.txt|LICENSES\.chromium\.html|icudtl\.dat|vk_swiftshader_icd\.json|install-manifest\.json|[\w.-]+\.(dll|pak|bin))$/i.test(
      name,
    ),
  )
}

// Only cmd built-ins, so no console flashes while Windows releases the running
// executable. Paths arrive as environment data. Roll back if the second move fails.
const SWAP = [
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'set /a tries=0',
  ':retry',
  'move "%SCALPEL_ROOT%" "%SCALPEL_BACKUP%" >nul 2>&1',
  'if not errorlevel 1 goto swap',
  'set /a tries+=1',
  'if %tries% geq 600 goto restart',
  'for /l %%i in (1,1,120000) do rem',
  'goto retry',
  ':swap',
  'move "new" "%SCALPEL_ROOT%" >nul 2>&1',
  'if errorlevel 1 move "%SCALPEL_BACKUP%" "%SCALPEL_ROOT%" >nul',
  ':restart',
  'start "" /d "%SCALPEL_ROOT%" "%SCALPEL_ROOT%\\Scalpel.exe"',
  'cd .. & del "%~f0" & rd "%~dp0"',
].join('\r\n')

/** electron-updater has no Windows ZIP target. Use the digest supplied by
 * GitHub for the existing portable asset and replace the complete bundle. */
export async function downloadPortable(
  root: string,
  userData: string,
  asset: ReleaseAsset,
  signal: AbortSignal,
  progress: (value: number) => void,
): Promise<() => Promise<void>> {
  if (
    !Number.isSafeInteger(asset.size) ||
    asset.size <= 0 ||
    asset.size > 512 * 1024 * 1024 ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest ?? '')
  )
    throw new Error('Invalid portable ZIP metadata')
  const dir = await mkdtemp(root + '.update-')
  const zip = join(dir, PORTABLE_ZIP)
  const next = join(dir, 'new')
  const cleanup = (): void => {
    void rm(dir, { recursive: true, force: true }).catch(() => {})
  }
  try {
    const request = AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)])
    const response = await fetch(asset.browser_download_url, { signal: request })
    if (!response.ok || !response.body) throw new Error('Portable ZIP download failed')
    let size = 0
    const reader = response.body.getReader()
    async function* chunks() {
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) return
          size += value.byteLength
          if (size > asset.size) throw new Error('Portable ZIP exceeds declared size')
          progress(Math.floor((size / asset.size) * 100))
          yield value
        }
      } finally {
        await reader.cancel().catch(() => {})
      }
    }
    await pipeline(chunks(), createWriteStream(zip, { flags: 'wx' }), { signal: request })
    if (size !== asset.size) throw new Error('Incomplete portable ZIP')
    const verify = async (): Promise<void> => {
      const hash = createHash('sha256')
      await pipeline(createReadStream(zip), hash, { signal })
      if ('sha256:' + hash.digest('hex') !== asset.digest) throw new Error('Portable ZIP checksum mismatch')
    }
    await verify()
    signal.addEventListener('abort', cleanup, { once: true })
    return async () => {
      try {
        await verify()
        // Electron treats .asar paths as a virtual filesystem, even while
        // createWriteStream is still writing the file. Rename after close.
        await extract(zip, {
          dir: next,
          onEntry(entry) {
            if (entry.fileName === 'resources/app.asar') entry.fileName += '.tmp'
          },
        })
        const archive = join(next, 'resources', 'app.asar')
        await rename(archive + '.tmp', archive)
        await rm(zip)
        if (!isBundle(next) || !isPortableFolder(root, userData)) throw new Error('Unexpected portable layout')
        await writeFile(join(dir, 'apply.cmd'), SWAP)
        signal.throwIfAborted()
        signal.removeEventListener('abort', cleanup)
        const helper = spawn('cmd.exe', ['/d', '/v:off', '/c', 'apply.cmd'], {
          cwd: dir,
          detached: true,
          windowsHide: true,
          stdio: 'ignore',
          env: { ...process.env, SCALPEL_ROOT: root, SCALPEL_BACKUP: root + '.previous-' + basename(dir).slice(-6) },
        })
        await new Promise<void>((resolve, reject) => {
          helper.once('error', reject)
          helper.once('spawn', () => {
            helper.unref()
            resolve()
          })
        })
      } catch (error) {
        cleanup()
        throw error
      }
    }
  } catch (error) {
    cleanup()
    throw error
  }
}
