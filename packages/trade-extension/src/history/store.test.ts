import { describe, expect, it } from 'vitest'
import type { TradeLocation } from '../site/location'
import { createMemoryStorage } from '../storage/memory-kv'
import { createHistoryStore, type HistoryEntry } from './store'

const loc = (slug: string): TradeLocation => ({
  game: 'poe1',
  origin: 'https://www.pathofexile.com',
  basePath: '/trade',
  realm: null,
  type: 'search',
  league: 'Standard',
  slug,
  live: false,
})
const entry = (slug: string, i = 0): HistoryEntry => ({
  id: `${slug}-${i}`,
  title: slug,
  location: loc(slug),
  query: null,
  createdAt: '2026-01-01T00:00:00.000Z',
})

describe('history store', () => {
  it('dedupes consecutive identical searches, keeps different ones, caps at 50, clears', async () => {
    const store = createHistoryStore(createMemoryStorage())
    await store.hydrate()
    const s = () => store.getState()
    s().log(entry('a'))
    s().log(entry('a', 1))
    expect(s().entries).toHaveLength(1)
    s().log(entry('b'))
    s().log(entry('a', 2))
    expect(s().entries.map((e) => e.title)).toEqual(['a', 'b', 'a'])
    for (let i = 0; i < 60; i++) s().log(entry(`q${i}`))
    expect(s().entries).toHaveLength(50)
    expect(s().entries[0].title).toBe('q59')
    s().clear()
    expect(s().entries).toEqual([])
  })

  it('syncs across instances', async () => {
    const mem = createMemoryStorage()
    const a = createHistoryStore(mem)
    const b = createHistoryStore(mem)
    await a.hydrate()
    await b.hydrate()
    a.getState().log(entry('x'))
    await new Promise((r) => setTimeout(r, 0))
    expect(b.getState().entries.map((e) => e.title)).toEqual(['x'])
  })
})
