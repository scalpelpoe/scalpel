import { expect, it, vi } from 'vitest'
import { createLiveFinds } from '../background/live-finds'
import { createMemoryStorage } from '../storage/memory-kv'
import { createLiveFindsStore } from './store'

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

it('follows what the background writes, and skips a broken entry', async () => {
  const storage = createMemoryStorage()
  await storage.kv.set('liveFinds', [{ id: 'broken' }])
  const page = createLiveFindsStore(storage)
  await page.hydrate()
  expect(page.getState()).toMatchObject({ ready: true, finds: [] })
  const tabs = { get: vi.fn(), update: vi.fn(), create: vi.fn(), sendMessage: vi.fn() }
  const live = createLiveFinds({ kv: storage.kv, tabs, focusWindow: vi.fn(), now: () => 0 })
  const seller = { account: 'x', character: null }
  const item = { id: 'a', name: '', baseType: 'Ruby Ring', rarity: '', art: null, ilvl: null, corrupted: false }
  await live.add(
    {
      type: 'liveFound',
      game: 'poe1',
      league: 'Standard',
      slug: 'abc',
      url: 'https://www.pathofexile.com/trade/search/Standard/abc/live',
      listings: [{ ...item, matched: [], price: null, seller, instant: false, indexed: null }],
    },
    1,
  )
  await tick()
  expect(page.getState().finds.map((f) => f.id)).toEqual(['a'])
  await live.drop(null)
  await tick()
  expect(page.getState().finds).toEqual([])
  expect(storage.data.has('liveFinds.backup')).toBe(false)
})
