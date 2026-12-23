import { describe, expect, it, vi } from 'vitest'
import { decodeQuerySlug, encodeQuerySlug, isQuerySlug, MAX_DECODED_BYTES } from './slug'

const EXAMPLE_SLUG =
  'H4sIAAAAAAAACqtWKi5JLCktVrKqVsovKMnMz1OyUkrMq1Sq1QHLFCtZRVcrlVQWpILFU5R0lNIyc0pSi0ASsbWxtQADy6BQQQAAAA'

const QUERY = {
  status: { option: 'online' },
  stats: [{ type: 'and', filters: [{ id: 'explicit.stat_3299347043' }] }],
  filters: { type_filters: { filters: { category: { option: 'accessory.ring' }, rarity: { option: 'rare' } } } },
}

describe('query slug codec', () => {
  it('decodes the example slug', async () => {
    expect(await decodeQuerySlug(EXAMPLE_SLUG)).toEqual({
      status: { option: 'any' },
      stats: [{ type: 'and', filters: [] }],
    })
  })

  it('round-trips a query', async () => {
    const slug = await encodeQuerySlug(QUERY)
    expect(await decodeQuerySlug(slug)).toEqual(QUERY)
  })

  it('works where a script may not build its own stream (Firefox content scripts)', async () => {
    const Real = ReadableStream as new (...args: unknown[]) => object
    vi.stubGlobal(
      'ReadableStream',
      class extends Real {
        constructor(...args: unknown[]) {
          // Only for a caller in slug.ts: Node's own Response builds one too.
          if (/slug\.ts/.test(new Error().stack?.split('\n')[2] ?? ''))
            throw new Error('Permission denied to access property "autoAllocateChunkSize"')
          super(...args)
        }
      },
    )
    try {
      expect(await decodeQuerySlug(await encodeQuerySlug(QUERY))).toEqual(QUERY)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('encodes as base64url gzip', async () => {
    const slug = await encodeQuerySlug(QUERY)
    expect(slug).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(slug.startsWith('H4sI')).toBe(true)
  })

  it('returns null for non-slugs and bad input', async () => {
    expect(await decodeQuerySlug('Ab3dEf9')).toBeNull()
    expect(await decodeQuerySlug('H4sI!!!')).toBeNull()
    expect(await decodeQuerySlug('')).toBeNull()

    const nonJson = await gzipBase64Url('this is not json')
    expect(nonJson.startsWith('H4sI')).toBe(true)
    expect(await decodeQuerySlug(nonJson)).toBeNull()
  })

  it('returns null for a truncated gzip stream', async () => {
    const slug = await encodeQuerySlug(QUERY)
    expect(await decodeQuerySlug(slug.slice(0, Math.floor(slug.length / 2)))).toBeNull()
    // Drop only the gzip trailer (CRC32 + size): the deflate body is intact but the stream is incomplete.
    const bytes = fromBase64Url(slug)
    expect(await decodeQuerySlug(toBase64Url(bytes.subarray(0, bytes.length - 8)))).toBeNull()
  })

  it('returns null for trailing garbage after the gzip member', async () => {
    const bytes = fromBase64Url(await encodeQuerySlug(QUERY))
    const junk = new Uint8Array([...bytes, 0x01, 0x02, 0x03, 0x04, 0x05])
    expect(await decodeQuerySlug(toBase64Url(junk))).toBeNull()
  })

  it(`returns null when the decompressed size exceeds ${MAX_DECODED_BYTES} bytes`, async () => {
    expect(MAX_DECODED_BYTES).toBe(256 * 1024)
    // Highly compressible, so the slug stays small while the output is over the cap.
    const big = { pad: 'a'.repeat(MAX_DECODED_BYTES + 10) }
    const slug = await encodeQuerySlug(big)
    expect(slug.length).toBeLessThan(2000)
    expect(await decodeQuerySlug(slug)).toBeNull()
    const ok = { pad: 'a'.repeat(MAX_DECODED_BYTES - 100) }
    expect(await decodeQuerySlug(await encodeQuerySlug(ok))).toEqual(ok)
  })

  it('isQuerySlug checks the gzip prefix', () => {
    expect(isQuerySlug(EXAMPLE_SLUG)).toBe(true)
    expect(isQuerySlug('Ab3dEf9')).toBe(false)
  })
})

async function gzipBase64Url(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(slug: string): Uint8Array {
  const b64 = slug.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
