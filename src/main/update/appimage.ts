import { createHash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { accessSync, constants, createReadStream, lstatSync } from 'node:fs'
import { chmod, copyFile, mkdtemp, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { app } from 'electron'
import { relaunchApp } from '../relaunch'

export function writableAppImage(): string | undefined {
  const path = process.env.APPIMAGE
  if (!path || !isAbsolute(path) || path.startsWith('/opt/scalpel-poe/')) return
  try {
    accessSync(dirname(path), constants.W_OK)
    accessSync(path, constants.W_OK)
    if (lstatSync(path).isFile()) return path
  } catch {
    // Managed or read-only installation. Keep the release link.
  }
}

// electron-updater verifies the download, but its default installer removes the
// running AppImage before moving the replacement and restarts without arguments.
// Stage beside the original so rename is atomic even with a separate cache mount.
export async function installAppImage(path: string, download: string, sha512: string): Promise<void> {
  if (path !== writableAppImage()) throw new Error('AppImage is no longer writable')
  const dir = await mkdtemp(join(dirname(path), '.scalpel-update-'))
  const next = join(dir, 'Scalpel.AppImage')
  try {
    await copyFile(download, next, constants.COPYFILE_EXCL)
    // The cache file can change between Update and Restart.
    const hash = createHash('sha512')
    await pipeline(createReadStream(next), hash)
    if (hash.digest('base64') !== sha512) throw new Error('AppImage checksum mismatch')
    await chmod(next, 0o755)
    await rename(next, path)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
  relaunchApp()
  app.quit()
}
