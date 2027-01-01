import { describe, expect, it, vi } from 'vitest'
import { createHistoryLog } from '../background/history-log'
import type { TradeLocation } from '../site/location'
import { createMemoryStorage } from '../storage/memory-kv'
import { BLOCK_SIZE } from './blocks'
import { createHistoryStore } from './store'
import type { HistoryEntry } from './types'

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
const entry = (slug: string, run = 0): HistoryEntry => ({
  id: `${slug}-${run}`,
  title: slug,
  location: loc(slug),
  query: null,
  createdAt: '2026-01-01T00:00:00.000Z',
})
const names = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `q${from + i}`)
const newestFirst = (list: string[]) => [...list].reverse()
const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
}

/** The background, and pages that send it their changes. */
function setup(mem = createMemoryStorage()) {
  const log = createHistoryLog(mem.kv)
  const page = () => createHistoryStore({ ...mem, send: async (c) => log.apply(c).then(() => ({ error: null })) })
  const add = async (...slugs: string[]) => {
    for (const s of slugs) await log.apply({ type: 'historyLog', entry: entry(s) })
  }
  /** What a fresh page shows. */
  const saved = async () => {
    const store = page()
    const close = store.open()
    await flush()
    const titles = store.getState().entries.map((e) => e.title)
    close()
    return titles
  }
  return { mem, log, page, add, saved }
}

describe('search history', () => {
  it('keeps every search, newest first, and only writes the newest block', async () => {
    const { mem, add, saved } = setup()
    const all = names(BLOCK_SIZE * 2 + 50)
    await add(...all.slice(0, -1))
    const set = vi.spyOn(mem.kv, 'set')
    await add(all.at(-1) as string)
    expect(set.mock.calls.map(([k]) => k)).toEqual(['history'])
    expect(await saved()).toEqual(newestFirst(all))
  })

  it('skips the same search twice in a row, also across blocks, but not later', async () => {
    const { add, saved } = setup()
    await add('a', 'a', 'b', 'a')
    expect(await saved()).toEqual(['a', 'b', 'a'])
    await add(...names(BLOCK_SIZE - 3), 'x', 'x')
    expect((await saved()).filter((t) => t === 'x')).toHaveLength(1)
  })

  it('takes over the 50 searches of 0.2.0', async () => {
    const { mem, add, saved } = setup()
    await mem.kv.set('history', { rev: 9, writer: 'tab', data: names(50).map((s) => entry(s)) })
    await add('new')
    expect(await saved()).toEqual(['new', ...names(50)])
  })

  it('finds the older blocks again after 0.2.0 wrote over the newest one', async () => {
    const { mem, add, saved } = setup()
    await add(...names(BLOCK_SIZE + 1))
    await mem.kv.set('history', { rev: 1, writer: 'tab', data: [entry('old-version')] })
    await add('new')
    expect(await saved()).toEqual(['new', 'old-version', ...newestFirst(names(BLOCK_SIZE))])
  })

  it('loses nothing when the browser stops between the two writes of a full block', async () => {
    const { mem, add, saved } = setup()
    await add(...names(BLOCK_SIZE))
    const set = mem.kv.set
    const broken = vi.spyOn(mem.kv, 'set').mockImplementation(async (k, v) => {
      if (k === 'history') throw new Error('gone')
      return set(k, v)
    })
    await expect(add('x')).rejects.toThrow('gone')
    broken.mockRestore()
    expect(await saved()).toEqual(newestFirst(names(BLOCK_SIZE)))
    await add('y')
    expect(await saved()).toEqual(['y', ...newestFirst(names(BLOCK_SIZE))])
  })

  it('loses nothing when two tabs search at the same moment', async () => {
    const { page, saved } = setup()
    const [a, b] = [page(), page()]
    a.getState().log(entry('a'))
    b.getState().log(entry('b'))
    await flush()
    expect(await saved()).toEqual(['b', 'a'])
  })

  it('removes searches from every block', async () => {
    const { log, add, saved } = setup()
    await add(...names(BLOCK_SIZE + 2))
    await log.apply({ type: 'historyRemove', ids: ['q3-0', `q${BLOCK_SIZE + 1}-0`] })
    const left = await saved()
    expect(left).toHaveLength(BLOCK_SIZE)
    expect(left).not.toContain('q3')
    expect(left[0]).toBe(`q${BLOCK_SIZE}`)
  })

  it('removes a search from a block whose count was never saved', async () => {
    const { mem, log, add } = setup()
    await add(...names(BLOCK_SIZE))
    await mem.kv.set(
      'history:0',
      names(BLOCK_SIZE).map((s) => entry(s)),
    )
    await log.apply({ type: 'historyRemove', ids: ['q3-0'] })
    expect(JSON.stringify([...mem.data.values()])).not.toContain('q3-0')
  })

  it('clears everything it stored, and starts again', async () => {
    const { mem, log, add, saved } = setup()
    await mem.kv.set('history', { rev: 1, writer: 'tab', data: [entry('a'), { broken: true }] })
    await add(...names(BLOCK_SIZE * 2))
    expect([...mem.data.keys()].sort()).toEqual(['history', 'history.backup', 'history:0', 'history:1'])
    await log.apply({ type: 'historyClear' })
    expect([...mem.data.keys()]).toEqual(['history'])
    expect(await saved()).toEqual([])
    await add('b')
    expect(await saved()).toEqual(['b'])
  })

  it('backs up an unreadable history before it writes', async () => {
    const { mem, add } = setup()
    await mem.kv.set('history', 'nonsense')
    await add('a')
    expect(mem.data.get('history.backup')).toBe('nonsense')
  })

  it('leaves the history of a newer version alone', async () => {
    const { mem, log, page } = setup()
    await mem.kv.set('schemaVersion', 99)
    await log.apply({ type: 'historyLog', entry: entry('a') })
    await log.apply({ type: 'historyClear' })
    expect(mem.data.has('history')).toBe(false)
    const store = page()
    store.open()
    await flush()
    expect(store.getState()).toMatchObject({ ready: true, readOnly: true })
  })

  it('ignores an entry that the page could not show', async () => {
    const { mem, log } = setup()
    await log.apply({ type: 'historyLog', entry: { id: 'x' } as HistoryEntry })
    expect(mem.data.has('history')).toBe(false)
  })
})

describe('a page with the history open', () => {
  it('follows searches, full blocks, removals and a clear from other tabs', async () => {
    const { log, page, add } = setup()
    await add(...names(BLOCK_SIZE - 1))
    const store = page()
    store.open()
    await flush()
    const sizes: number[] = []
    store.subscribe((s) => sizes.push(s.entries.length))
    await add(...names(3, 1000))
    await flush()
    expect(
      store
        .getState()
        .entries.slice(0, 4)
        .map((e) => e.title),
    ).toEqual(['q1002', 'q1001', 'q1000', 'q198'])
    expect(store.getState().entries).toHaveLength(BLOCK_SIZE + 2)
    // Never fewer on the way, and no search twice.
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b))
    expect(Math.max(...sizes)).toBe(BLOCK_SIZE + 2)

    await log.apply({ type: 'historyRemove', ids: ['q0-0'] })
    await flush()
    expect(store.getState().entries).toHaveLength(BLOCK_SIZE + 1)
    await log.apply({ type: 'historyClear' })
    await flush()
    expect(store.getState()).toMatchObject({ entries: [], complete: true })
  })

  it('shows the newest searches while the older ones load', async () => {
    const { mem, page, add } = setup()
    await add(...names(BLOCK_SIZE + 1))
    const get = mem.kv.get
    let release = () => {}
    const held = new Promise<void>((r) => {
      release = r
    })
    vi.spyOn(mem.kv, 'get').mockImplementation(async (k) => {
      if (k === 'history:0') await held
      return get(k) as never
    })
    const store = page()
    store.open()
    await flush()
    expect(store.getState()).toMatchObject({ ready: true, complete: false })
    expect(store.getState().entries).toHaveLength(1)
    release()
    await flush()
    expect(store.getState().complete).toBe(true)
    expect(store.getState().entries).toHaveLength(BLOCK_SIZE + 1)
  })

  it('shows the rest when a block can not be read, and tries it again', async () => {
    const { mem, page, add } = setup()
    await add(...names(BLOCK_SIZE * 2 + 1))
    const get = mem.kv.get
    const broken = vi.spyOn(mem.kv, 'get').mockImplementation(async (k) => {
      if (k === 'history:0') throw new Error('damaged')
      return get(k) as never
    })
    const store = page()
    store.open()
    await flush()
    expect(store.getState()).toMatchObject({ ready: true, complete: true, missing: true })
    expect(store.getState().entries).toHaveLength(BLOCK_SIZE + 1)
    broken.mockRestore()
    await add('new')
    await flush()
    expect(store.getState().missing).toBe(false)
    expect(store.getState().entries).toHaveLength(BLOCK_SIZE * 2 + 2)
  })

  it('lets go of it when closed, also while it still loads', async () => {
    const { page, add } = setup()
    await add('a')
    const store = page()
    store.open()()
    await flush()
    expect(store.getState()).toMatchObject({ entries: [], ready: false })
    const close = store.open()
    await flush()
    expect(store.getState().entries).toHaveLength(1)
    close()
    await add('b')
    await flush()
    expect(store.getState()).toMatchObject({ entries: [], ready: false })
  })

  it('says when a search is not saved, until one is', async () => {
    const mem = createMemoryStorage()
    const send = vi.fn<() => Promise<unknown>>()
    const store = createHistoryStore({ ...mem, send })
    send.mockResolvedValueOnce({ error: 'disk full' })
    store.getState().log(entry('a'))
    await flush()
    expect(store.getState().saveError).toBe('disk full')
    send.mockRejectedValueOnce(new Error('context invalidated'))
    store.getState().log(entry('b'))
    await flush()
    expect(store.getState().saveError).toBe('context invalidated')
    send.mockResolvedValueOnce({ error: null })
    store.getState().log(entry('c'))
    await flush()
    expect(store.getState().saveError).toBeNull()
  })
})
