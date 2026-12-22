import { type StdioOptions, spawn } from 'node:child_process'
import { type FileHandle, mkdtemp, open, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nativeImage } from 'electron'
import type { CaptureFrame } from '../types'

const SCREENSHOT2_DEST = 'org.kde.KWin'
const SCREENSHOT2_PATH = '/org/kde/KWin/ScreenShot2'
const SCREENSHOT2_IFACE = 'org.kde.KWin.ScreenShot2'
const SCREENSHOT2_METHOD = `${SCREENSHOT2_IFACE}.CaptureArea`
const GDBUS_TIMEOUT_MS = 3000
const SPECTACLE_TIMEOUT_MS = 5000

export interface ScreenShot2Meta {
  format: number
  width: number
  height: number
  stride: number
}

/** Parse GVariant dict output from `gdbus call ... ScreenShot2.CaptureArea`. */
export function parseScreenShot2Meta(stdout: string): ScreenShot2Meta | null {
  const field = (key: string): number | null => {
    const match = stdout.match(new RegExp(`['"]${key}['"]:\\s*<(?:uint32\\s+)?(\\d+)>`))
    if (!match) return null
    const value = Number(match[1])
    return Number.isSafeInteger(value) ? value : null
  }
  const format = field('format')
  const width = field('width')
  const height = field('height')
  const stride = field('stride')
  if (format === null || width === null || height === null || stride === null) return null
  if (width <= 0 || height <= 0 || stride < width * 4) return null
  return { format, width, height, stride }
}

/** Convert KWin raw pixel bytes (Qt QImage::Format) into tightly-packed BGRA. */
export function rawToBgra(raw: Buffer, meta: ScreenShot2Meta): Buffer | null {
  const { format, width, height, stride } = meta
  if (raw.length < stride * height) return null
  const rowBytes = width * 4

  // QImage::Format_RGB32 (4), Format_ARGB32 (5), Format_ARGB32_Premultiplied (6):
  // little-endian 0xAARRGGBB is already BGRA in memory.
  if (format === 4 || format === 5 || format === 6) {
    if (stride === rowBytes) return raw.subarray(0, rowBytes * height)
    const out = Buffer.allocUnsafe(rowBytes * height)
    for (let y = 0; y < height; y++) {
      raw.copy(out, y * rowBytes, y * stride, y * stride + rowBytes)
    }
    return out
  }

  // QImage::Format_RGBX8888 (16), Format_RGBA8888 (17), Format_RGBA8888_Premultiplied (18).
  if (format === 16 || format === 17 || format === 18) {
    const out = Buffer.allocUnsafe(rowBytes * height)
    const opaque = format === 16
    for (let y = 0; y < height; y++) {
      const rowSrc = y * stride
      const rowDst = y * rowBytes
      for (let x = 0; x < width; x++) {
        const src = rowSrc + x * 4
        const dst = rowDst + x * 4
        out[dst] = raw[src + 2]
        out[dst + 1] = raw[src + 1]
        out[dst + 2] = raw[src]
        out[dst + 3] = opaque ? 255 : raw[src + 3]
      }
    }
    return out
  }

  return null
}

function runProcess(
  cmd: string,
  args: string[],
  timeoutMs: number,
  stdinFd?: number,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const stdio: StdioOptions = [stdinFd ?? 'ignore', 'pipe', 'pipe']
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio })
    let stdout = ''
    let stderr = ''
    let settled = false
    const done = (code: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      done(null)
    }, timeoutMs)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', () => done(null))
    child.on('close', (code) => done(code))
  })
}

async function captureViaScreenShot2(bounds: {
  x: number
  y: number
  width: number
  height: number
}): Promise<CaptureFrame | null> {
  let dir: string | undefined
  let fh: FileHandle | undefined
  try {
    dir = await mkdtemp(join(tmpdir(), 'scalpel-kwin-cap-'))
    const rawPath = join(dir, 'frame.raw')
    fh = await open(rawPath, 'wx+', 0o600)
    const args = [
      'call',
      '--session',
      '--dest',
      SCREENSHOT2_DEST,
      '--object-path',
      SCREENSHOT2_PATH,
      '--method',
      SCREENSHOT2_METHOD,
      '--',
      String(Math.round(bounds.x)),
      String(Math.round(bounds.y)),
      String(Math.round(bounds.width)),
      String(Math.round(bounds.height)),
      '{"include-cursor": <false>, "native-resolution": <true>}',
      '0',
    ]
    const result = await runProcess('gdbus', args, GDBUS_TIMEOUT_MS, fh.fd)
    await fh.close().catch(() => {})
    fh = undefined

    if (result.code !== 0) {
      if (process.env.SCALPEL_DEBUG_LOG) {
        console.error('[screen-capture] ScreenShot2 failed:', result.stderr.trim() || `code ${result.code}`)
      }
      return null
    }
    const meta = parseScreenShot2Meta(result.stdout)
    if (!meta) return null
    const raw = await readFile(rawPath)
    const data = rawToBgra(raw, meta)
    if (!data) return null
    return {
      data,
      width: meta.width,
      height: meta.height,
      gameSize: { width: bounds.width, height: bounds.height },
      scale: meta.width / bounds.width,
    }
  } catch (err) {
    if (process.env.SCALPEL_DEBUG_LOG) console.error('[screen-capture] ScreenShot2 error:', err)
    return null
  } finally {
    if (fh) await fh.close().catch(() => {})
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function captureViaSpectacle(bounds: { width: number; height: number }): Promise<CaptureFrame | null> {
  let dir: string | undefined
  try {
    dir = await mkdtemp(join(tmpdir(), 'scalpel-kwin-cap-'))
    const pngPath = join(dir, 'frame.png')
    const result = await runProcess('spectacle', ['-b', '-n', '-a', '-e', '-S', '-o', pngPath], SPECTACLE_TIMEOUT_MS)
    if (result.code !== 0) {
      if (process.env.SCALPEL_DEBUG_LOG) {
        console.error('[screen-capture] spectacle failed:', result.stderr.trim() || `code ${result.code}`)
      }
      return null
    }
    const img = nativeImage.createFromPath(pngPath)
    if (img.isEmpty()) return null
    const { width, height } = img.getSize()
    if (width <= 0 || height <= 0) return null
    return {
      data: img.toBitmap(),
      width,
      height,
      gameSize: { width: bounds.width, height: bounds.height },
      scale: width / bounds.width,
    }
  } catch (err) {
    if (process.env.SCALPEL_DEBUG_LOG) console.error('[screen-capture] spectacle fallback failed:', err)
    return null
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Capture the game area on KDE Plasma Wayland via KWin ScreenShot2, falling
 *  back to Spectacle active-window capture when authorized/applicable. */
export async function captureKWinArea(
  bounds: { x: number; y: number; width: number; height: number },
  allowSpectacleFallback: boolean,
): Promise<CaptureFrame | null> {
  const direct = await captureViaScreenShot2(bounds)
  if (direct) return direct
  if (!allowSpectacleFallback) return null
  return captureViaSpectacle(bounds)
}
