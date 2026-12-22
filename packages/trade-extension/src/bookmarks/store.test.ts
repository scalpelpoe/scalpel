import { describe, expect, it } from 'vitest'
import { createMemoryStorage } from '../storage/memory-kv'
import type { ParsedFolder } from './bt-format'
import { createBookmarksStore } from './store'

const tradeInput = (title: string) => ({
  title,
  game: 'poe1' as const,
  type: 'search' as const,
  slug: `slug-${title}`,
  query: null,
  league: 'Standard',
})

async function make(mem = createMemoryStorage()) {
  let n = 0
  const store = createBookmarksStore({ ...mem, newId: () => `id${++n}`, now: () => '2026-01-01T00:00:00.000Z' })
  await store.hydrate()
  return { store, mem, s: () => store.getState() }
}
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('bookmarks store', () => {
  it('adds, updates, archives and deletes folders and trades', async () => {
    const { s } = await make()
    const f = s().addFolder('poe1', 'Gear', 'a.png')
    const t = s().addTrade(f, tradeInput('x')) as string
    s().updateFolder(f, { title: 'Gear2' })
    s().updateTrade(t, { title: 'y' })
    s().toggleCompleted(t)
    s().archiveFolder(f, true)
    expect(s().data.folders[0]).toMatchObject({ title: 'Gear2', archivedAt: '2026-01-01T00:00:00.000Z' })
    expect(s().data.trades[0]).toMatchObject({ title: 'y', completedAt: '2026-01-01T00:00:00.000Z' })
    s().toggleCompleted(t)
    s().archiveFolder(f, false)
    expect(s().data.trades[0].completedAt).toBeNull()
    expect(s().data.folders[0].archivedAt).toBeNull()
    s().deleteTrade(t)
    expect(s().data.trades).toEqual([])
    s().addTrade(f, tradeInput('z'))
    s().deleteFolder(f)
    expect(s().data).toEqual({ folders: [], trades: [] })
  })

  it('addTrade to a missing folder is a no-op', async () => {
    const { s } = await make()
    expect(s().addTrade('nope', tradeInput('x'))).toBeNull()
    expect(s().data.trades).toEqual([])
  })

  it('persists reorder', async () => {
    const mem = createMemoryStorage()
    const { s } = await make(mem)
    const a = s().addFolder('poe1', 'A', null)
    const b = s().addFolder('poe1', 'B', null)
    const c = s().addFolder('poe1', 'C', null)
    s().reorderFolders([c, a, b])
    const t1 = s().addTrade(a, tradeInput('1')) as string
    const t2 = s().addTrade(a, tradeInput('2')) as string
    s().reorderTrades(a, [t2, t1])
    await flush()
    const { s: s2 } = await make(mem)
    expect([...s2().data.folders].sort((x, y) => x.order - y.order).map((f) => f.id)).toEqual([c, a, b])
    expect(
      s2()
        .data.trades.filter((t) => t.folderId === a)
        .sort((x, y) => x.order - y.order)
        .map((t) => t.id),
    ).toEqual([t2, t1])
  })

  it('importParsed is additive and leaves existing folders byte-identical', async () => {
    const { s } = await make()
    const f = s().addFolder('poe1', 'Mine', null)
    s().addTrade(f, tradeInput('keep'))
    const before = JSON.stringify(s().data)
    const parsed: ParsedFolder[] = [
      {
        folder: { title: 'Imported', game: 'poe2', icon: null, archivedAt: null },
        archivedAt: '2025-05-05T00:00:00.000Z',
        skippedTrades: 0,
        trades: [
          { title: 'a', game: 'poe2', type: 'search', slug: 's1', query: null, league: null, completedAt: null },
          { title: 'b', game: 'poe2', type: 'exchange', slug: 's2', query: null, league: 'L', completedAt: 'x' },
        ],
      },
    ]
    expect(s().importParsed(parsed)).toEqual({ added: 3 })
    const d = s().data
    expect(JSON.stringify({ folders: d.folders.slice(0, 1), trades: d.trades.slice(0, 1) })).toBe(before)
    expect(d.folders[1]).toMatchObject({ title: 'Imported', archivedAt: '2025-05-05T00:00:00.000Z', order: 1 })
    expect(d.trades.slice(1).map((t) => [t.folderId, t.order])).toEqual([
      [d.folders[1].id, 0],
      [d.folders[1].id, 1],
    ])
    expect(new Set([...d.folders, ...d.trades].map((x) => x.id)).size).toBe(5)
  })

  it('syncs a write to a second instance via onChanged', async () => {
    const mem = createMemoryStorage()
    const a = await make(mem)
    const b = await make(mem)
    a.s().addFolder('poe1', 'Shared', null)
    await flush()
    expect(b.s().data.folders.map((f) => f.title)).toEqual(['Shared'])
  })
})
