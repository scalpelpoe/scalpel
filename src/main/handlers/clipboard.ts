import { readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type ClipboardItem, ipcMain } from 'electron'
import { platform } from '@scalpel/platform'

/** Cap on the size of a file we'll inline as a data URL on paste. Larger
 *  images bloat the BoardLibrary JSON and grind the renderer. The user can
 *  still resize the canvas's view of an image, but the inlined source
 *  bitmap is bounded. */
const MAX_IMAGE_FILE_BYTES = 50 * 1024 * 1024

/** Map file extension -> MIME type. Limited to raster formats; SVG is left
 *  out on purpose because SVG can carry script and external references. */
const IMAGE_EXTENSIONS_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
}

/** Electron 45 exposes file references via text/uri-list and macOS's public.file-url. */
const URL_FORMATS = ['text/uri-list', 'electron application/osclipboard;format="public.file-url"'] as const

/** Image MIME types we accept from a fetched HTTP(S) image. SVG is excluded
 *  intentionally - it can carry script and external references. */
const HTTP_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'])

/** Decode a Windows CF_HDROP clipboard buffer to a list of file paths.
 *  Layout: `DROPFILES` struct (20 bytes) followed by a list of strings,
 *  each null-terminated, double-null terminator at the end. `fWide` (offset
 *  16) selects UTF-16LE vs ANSI strings; modern Windows is always wide. */
export function __parseCfHdrop(buf: Buffer): string[] {
  if (buf.length < 20) return []
  const pFiles = buf.readUInt32LE(0)
  const fWide = buf.readUInt32LE(16) !== 0
  if (pFiles >= buf.length) return []
  const list = buf.subarray(pFiles)
  const paths: string[] = []
  if (fWide) {
    let i = 0
    while (i + 1 < list.length) {
      let end = i
      while (end + 1 < list.length && list.readUInt16LE(end) !== 0) end += 2
      if (end === i) break // empty entry = double-null terminator
      paths.push(list.subarray(i, end).toString('utf16le'))
      i = end + 2
    }
  } else {
    let i = 0
    while (i < list.length) {
      const nullIdx = list.indexOf(0, i)
      if (nullIdx === -1 || nullIdx === i) break
      paths.push(list.subarray(i, nullIdx).toString('utf8'))
      i = nullIdx + 1
    }
  }
  return paths
}

/** Split the file URI list, ignoring empty lines and comments. */
async function readClipboardUrls(items: ClipboardItem[]): Promise<string[]> {
  for (const fmt of URL_FORMATS) {
    const item = items.find((entry) => entry.types.includes(fmt))
    if (!item) continue
    let raw = ''
    try {
      raw = await (await item.getType(fmt)).text()
    } catch {
      /* unsupported format on this platform; skip */
    }
    if (!raw) continue
    const urls = raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('#'))
    if (urls.length > 0) return urls
  }
  return []
}

/** Fall back to raw Windows formats for applications that don't expose a URI list. */
async function readWindowsFilePathBuffers(items: ClipboardItem[]): Promise<string[]> {
  if (process.platform !== 'win32') return []
  const paths: string[] = []
  const readBuf = async (fmt: string): Promise<Buffer> => {
    const type = `electron application/osclipboard;format="${fmt}"` as const
    const item = items.find((entry) => entry.types.includes(type))
    if (!item) return Buffer.alloc(0)
    try {
      return Buffer.from(await (await item.getType(type)).arrayBuffer())
    } catch {
      return Buffer.alloc(0)
    }
  }
  // CF_HDROP: DROPFILES header + list of strings, used by Explorer for
  // multi-file selection copies.
  const hdrop = await readBuf('CF_HDROP')
  if (hdrop.length > 0) paths.push(...__parseCfHdrop(hdrop))
  if (paths.length > 0) return paths
  // FileNameW: UTF-16LE single-path format. Some apps and shell extensions
  // set this instead of (or alongside) CF_HDROP.
  const wide = await readBuf('FileNameW')
  if (wide.length > 0) {
    const p = wide.toString('utf16le').replace(/\0+$/, '')
    if (p) paths.push(p)
  }
  if (paths.length > 0) return paths
  // FileName: legacy ANSI single-path format.
  const ansi = await readBuf('FileName')
  if (ansi.length > 0) {
    const p = ansi.toString('utf8').replace(/\0+$/, '')
    if (p) paths.push(p)
  }
  return paths
}

/** Extract local file paths from the clipboard. Combines `file://` URLs
 *  (text/uri-list, public.file-url) with Windows-native binary formats. */
async function readClipboardFilePaths(items: ClipboardItem[], urls: string[]): Promise<string[]> {
  const paths: string[] = []
  for (const url of urls) {
    try {
      paths.push(fileURLToPath(url))
    } catch {
      /* not a file:// URL; skip */
    }
  }
  return paths.length ? paths : readWindowsFilePathBuffers(items)
}

/** Exposed for tests; the main path uses it via `readClipboardFilePaths`. */
export function __readImageFromFilePathForTests(path: string): { src: string } | null {
  return readImageFromFilePath(path)
}

function readImageFromFilePath(path: string): { src: string } | null {
  const ext = extname(path).toLowerCase()
  const mime = IMAGE_EXTENSIONS_TO_MIME[ext]
  if (!mime) return null
  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(path)
  } catch {
    return null
  }
  if (!stat.isFile()) return null
  if (stat.size > MAX_IMAGE_FILE_BYTES) return null
  let buf: Buffer
  try {
    buf = readFileSync(path)
  } catch {
    return null
  }
  return { src: `data:${mime};base64,${buf.toString('base64')}` }
}

/** Fetch an http(s) image URL and inline it as a data URL. Used when the
 *  user pastes a "Copy image address" / "Copy image link" payload from a
 *  browser. Plain text also includes ordinary links, so only try direct
 *  raster image addresses and fall back to text on failure. */
export async function __fetchHttpImage(url: string): Promise<{ src: string } | null> {
  if (!/^https?:\/\/\S+$/i.test(url)) return null
  const parsed = URL.parse(url)
  if (!parsed || parsed.username || parsed.password) return null
  if (!Object.hasOwn(IMAGE_EXTENSIONS_TO_MIME, extname(parsed.pathname).toLowerCase())) return null

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) })
    if (!res.body) return null
    reader = res.body.getReader()
    const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!res.ok || !HTTP_IMAGE_MIMES.has(mime)) return null
    if (Number(res.headers.get('content-length')) > MAX_IMAGE_FILE_BYTES) return null

    // The header can be missing or describe the compressed response.
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_IMAGE_FILE_BYTES) return null
      chunks.push(value)
    }
    if (!size) return null
    return { src: `data:${mime};base64,${Buffer.concat(chunks).toString('base64')}` }
  } catch {
    return null
  } finally {
    await reader?.cancel().catch(() => {})
  }
}

/** Read the system clipboard's image content via Electron's main-process API,
 *  which is permission-free (unlike `navigator.clipboard.read()` in the
 *  renderer, which requires a `clipboard-read` permission grant that Scalpel
 *  doesn't currently issue).
 *
 *  Three sources are checked in order:
 *    1. In-memory image bitmap (Snipping Tool, "Copy image" from a browser,
 *       Preview, screenshots). Returned as a raster data URL.
 *    2. File reference on the clipboard (Explorer / Finder copy of an image
 *       file). The file is read from disk and inlined as a data URL.
 *    3. HTTP(S) URL on the clipboard ("Copy image address" / "Copy image
 *       link" from a browser). The URL is fetched and inlined.
 *
 *  Returns null when no source yields an image. */
export async function __readClipboardImage(lastWrittenText?: string | null): Promise<{ src: string } | null> {
  const items = await platform().clipboard.read()
  for (const mime of HTTP_IMAGE_MIMES) {
    const item = items.find((entry) => entry.types.includes(mime))
    if (!item) continue
    const blob = await item.getType(mime)
    if (blob instanceof Blob && blob.size > 0 && blob.size <= MAX_IMAGE_FILE_BYTES) {
      return { src: `data:${mime};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}` }
    }
  }
  const urls = await readClipboardUrls(items)
  const filePaths = await readClipboardFilePaths(items, urls)
  for (const path of filePaths) {
    const fromFile = readImageFromFilePath(path)
    if (fromFile) return fromFile
  }
  // A copied whiteboard selection may contain shapes alongside a single
  // URL. Let the renderer restore it from memory without a network request.
  const plain = items.find((item) => item.types.includes('text/plain'))
  if (!plain) return null
  const text = await (await plain.getType('text/plain')).text()
  return text === lastWrittenText ? null : __fetchHttpImage(text.trim())
}

export function register(): void {
  ipcMain.handle('clipboard:read-image', (_event, lastWrittenText: string | null) =>
    __readClipboardImage(lastWrittenText),
  )
}
