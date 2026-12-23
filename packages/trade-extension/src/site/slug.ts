/**
 * Trade-site search slugs: base64url(gzip(JSON.stringify(query))).
 * The query is the POST body's `query` object (not the whole body).
 */

const GZIP_PREFIX = 'H4sI'

/** Decoded slugs come from URLs and imports; a gzip bomb must not inflate past this. */
export const MAX_DECODED_BYTES = 256 * 1024

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(slug: string): Uint8Array<ArrayBuffer> {
  const base64 = slug.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * The bytes as a stream. Not `new ReadableStream({ start })`: Firefox content scripts get the page's
 * constructor, which may not read our object ("Permission denied to access property"). Not
 * Blob.stream() either: jsdom's Blob lacks it.
 */
function streamOf(bytes: BufferSource): ReadableStream<BufferSource> {
  return new Response(bytes).body as ReadableStream<BufferSource>
}

async function pipe(bytes: BufferSource, transform: TransformStream<BufferSource, Uint8Array>): Promise<Uint8Array> {
  const stream = streamOf(bytes).pipeThrough(transform)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function encodeQuerySlug(query: unknown): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(query))
  const gzipped = await pipe(json, new CompressionStream('gzip'))
  return bytesToBase64Url(gzipped)
}

/** Gunzips, stopping (and returning null) as soon as the output passes `limit` bytes. */
async function gunzipCapped(bytes: BufferSource, limit: number): Promise<Uint8Array | null> {
  const reader = streamOf(bytes).pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      void reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

/** Returns null for anything that is not a gzip'd JSON slug, or that inflates past MAX_DECODED_BYTES. Never throws. */
export async function decodeQuerySlug(slug: string): Promise<unknown | null> {
  if (!isQuerySlug(slug)) return null
  try {
    const gunzipped = await gunzipCapped(base64UrlToBytes(slug), MAX_DECODED_BYTES)
    if (!gunzipped) return null
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(gunzipped))
  } catch {
    return null
  }
}

export function isQuerySlug(slug: string): boolean {
  return slug.startsWith(GZIP_PREFIX)
}
