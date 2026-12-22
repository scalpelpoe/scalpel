import { describe, expect, it, vi } from 'vitest'
import { createSearchIconLookup, type SearchIconsMessage } from './search-icons-client'

const ART = 'https://web.poecdn.com/a.png'
const search = (title: string) => ({ game: 'poe2' as const, title, slug: 'Old1', query: null })

describe('createSearchIconLookup', () => {
  it('sends one tick of lookups as one message, and answers from memory after that', async () => {
    const send = vi.fn(async (m: SearchIconsMessage) => m.searches.map((s) => (s.title === 'a' ? ART : null)))
    const lookup = createSearchIconLookup(send)
    expect(await Promise.all([lookup(search('a')), lookup(search('b')), lookup(search('a'))])).toEqual([ART, null, ART])
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][0].searches).toHaveLength(2)
    expect(lookup(search('a'))).toBe(ART)
    expect(lookup(search('b'))).toBeNull()
  })

  it('accepts only GGG art URLs', async () => {
    const lookup = createSearchIconLookup(async () => ['https://evil.example/x.png'])
    expect(await lookup(search('a'))).toBeNull()
  })

  it('a failed message gives null and is retried', async () => {
    const send = vi.fn(async (): Promise<unknown> => [ART])
    send.mockRejectedValueOnce(new Error('asleep'))
    const lookup = createSearchIconLookup(send)
    expect(await lookup(search('a'))).toBeNull()
    expect(await lookup(search('a'))).toBe(ART)
  })
})
