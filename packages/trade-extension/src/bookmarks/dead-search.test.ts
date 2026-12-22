import { describe, expect, it, vi } from 'vitest'
import { parseTradeLocation } from '../site/location'
import { createMemoryStorage } from '../storage/memory-kv'
import { KEYS } from '../storage/schema'
import { queryForDeadSearch } from './dead-search'
import type { BookmarkTrade } from './types'

const loc = parseTradeLocation('https://pathofexile2.com/trade/search/poe2/Standard/Old1')!
const trade = (over: Partial<BookmarkTrade>): BookmarkTrade => ({
  id: over.title ?? 'x',
  folderId: 'f',
  title: 'Headhunter',
  game: 'poe2',
  type: 'search',
  slug: 'Old1',
  query: null,
  league: null,
  completedAt: null,
  order: 0,
  ...over,
})
const kvWith = async (trades: BookmarkTrade[]) => {
  const { kv } = createMemoryStorage()
  await kv.set(KEYS.bookmarks, { rev: 1, writer: 'w', data: { folders: [], trades } })
  return kv
}

describe('queryForDeadSearch', () => {
  it('rebuilds from the title of the bookmark that holds the slug', async () => {
    const rebuild = vi.fn(async (_g: string, title: string) => ({ name: title }))
    const kv = await kvWith([
      trade({ title: 'Other', slug: 'Old2' }),
      trade({ title: 'Wrong game', game: 'poe1' }),
      trade({ title: 'Headhunter' }),
    ])
    expect(await queryForDeadSearch(kv, loc, rebuild)).toEqual({ name: 'Headhunter' })
    expect(rebuild.mock.calls).toEqual([['poe2', 'Headhunter']])
  })

  it('a saved query wins over the title', async () => {
    const rebuild = vi.fn(async () => ({ name: 'guess' }))
    const kv = await kvWith([trade({ title: 'a' }), trade({ title: 'b', query: { real: true } })])
    expect(await queryForDeadSearch(kv, loc, rebuild)).toEqual({ real: true })
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('tries the next bookmark when a title names nothing', async () => {
    const kv = await kvWith([trade({ title: 'stuff' }), trade({ title: 'Mageblood' })])
    const rebuild = async (_g: string, title: string) => (title === 'Mageblood' ? { name: title } : null)
    expect(await queryForDeadSearch(kv, loc, rebuild)).toEqual({ name: 'Mageblood' })
  })

  it('returns null when nothing is saved for the slug', async () => {
    const rebuild = vi.fn(async () => ({}))
    expect(await queryForDeadSearch(createMemoryStorage().kv, loc, rebuild)).toBeNull()
    expect(rebuild).not.toHaveBeenCalled()
  })
})
