import { describe, expect, it } from 'vitest'
import { createPinsStore, PINS_CAP, type PinnedItem } from '../pins/store'
import { createSettingsStore } from '../settings/store'
import type { KeyValueStore } from './kv'
import { createMemoryStorage } from './memory-kv'

const tick = () => new Promise((r) => setTimeout(r, 0))
const pin = (id: string): PinnedItem => ({
  listingId: id,
  game: 'poe1',
  pinnedAt: '2026-01-01T00:00:00.000Z',
  listing: {
    id,
    seller: { account: 'a', character: null },
    price: null,
    icon: null,
    indexed: null,
    instant: false,
    item: { name: 'n', typeLine: 't', ilvl: null, socketCount: 0, category: null, mods: [] },
  },
})

describe('persisted store', () => {
  it('mutations before hydrate throw and change nothing; work after', async () => {
    const store = createSettingsStore(createMemoryStorage())
    expect(() => store.getState().update({ sidebarWidth: 500 })).toThrow('store not ready')
    expect(store.getState().settings.sidebarWidth).toBe(340)
    await store.hydrate()
    store.getState().update({ sidebarWidth: 500 })
    expect(store.getState().settings.sidebarWidth).toBe(500)
  })

  it('rapid local writes with delayed echoes never revert state', async () => {
    const mem = createMemoryStorage()
    const store = createPinsStore(mem)
    await store.hydrate()
    mem.pause()
    store.getState().pin(pin('1'))
    store.getState().pin(pin('2'))
    store.getState().pin(pin('3'))
    await tick()
    mem.release()
    await tick()
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(['1', '2', '3'])
    store.getState().pin(pin('4'))
    await tick()
    expect(store.getState().pins).toHaveLength(4)
  })

  it('applies a foreign write whatever its rev; next local write bumps above it', async () => {
    const mem = createMemoryStorage()
    const store = createPinsStore(mem)
    await store.hydrate()
    store.getState().pin(pin('1'))
    store.getState().pin(pin('2'))
    await tick()
    await mem.kv.set('pins', { rev: 1, writer: 'other', data: [pin('old')] })
    await tick()
    await tick()
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(['old'])
    await mem.kv.set('pins', { rev: 9, writer: 'other', data: [pin('new')] })
    await tick()
    await tick()
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(['new'])
    store.getState().pin(pin('x'))
    await tick()
    expect((mem.data.get('pins') as { rev: number }).rev).toBe(10)
  })

  it('newer stored schema version: read-only, throws, writes nothing', async () => {
    const mem = createMemoryStorage()
    mem.data.set('schemaVersion', 2)
    mem.data.set('pins', { rev: 3, writer: 'x', data: [pin('1')] })
    const before = JSON.stringify([...mem.data])
    const store = createPinsStore(mem)
    await store.hydrate()
    expect(store.getState().readOnly).toBe(true)
    expect(store.getState().pins).toHaveLength(1)
    expect(() => store.getState().pin(pin('2'))).toThrow('storage is from a newer version')
    await tick()
    expect(JSON.stringify([...mem.data])).toBe(before)
  })

  it('writes schema version 1 on first hydrate when absent', async () => {
    const mem = createMemoryStorage()
    await createPinsStore(mem).hydrate()
    expect(mem.data.get('schemaVersion')).toBe(1)
  })

  it('failing kv sets saveError, cleared by the next successful write', async () => {
    const mem = createMemoryStorage()
    let fail = false
    const kv: KeyValueStore = {
      get: (k) => mem.kv.get(k),
      set: (k, v) => (fail ? Promise.reject(new Error('quota')) : mem.kv.set(k, v)),
    }
    const store = createPinsStore({ kv, hub: mem.hub })
    await store.hydrate()
    fail = true
    store.getState().pin(pin('1'))
    await tick()
    expect(store.getState().saveError).toBe('quota')
    fail = false
    store.getState().pin(pin('2'))
    await tick()
    expect(store.getState().saveError).toBeNull()
  })

  it('drops malformed elements and backs up the raw value once', async () => {
    const mem = createMemoryStorage()
    const raw = { rev: 1, writer: 'x', data: [pin('ok'), { listingId: 5 }] }
    mem.data.set('pins', raw)
    const store = createPinsStore(mem)
    await store.hydrate()
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(['ok'])
    expect(mem.data.get('pins.backup')).toEqual(raw)
    const store2 = createPinsStore(mem)
    mem.data.set('pins', { rev: 2, writer: 'x', data: [{ bad: true }] })
    await store2.hydrate()
    expect(mem.data.get('pins.backup')).toEqual(raw)
  })

  it('pins round-trip through a second instance and cap at 200', async () => {
    const mem = createMemoryStorage()
    const a = createPinsStore(mem)
    await a.hydrate()
    for (let i = 0; i < PINS_CAP + 5; i++) a.getState().pin(pin(`p${i}`))
    await tick()
    const b = createPinsStore(mem)
    await b.hydrate()
    expect(b.getState().pins).toHaveLength(PINS_CAP)
    expect(b.getState().pins[0].listingId).toBe('p5')
  })

  it('settings round-trip through a second instance', async () => {
    const mem = createMemoryStorage()
    const a = createSettingsStore(mem)
    await a.hydrate()
    a.getState().update({ sidebarSide: 'left', enhancers: { pinnable: false } })
    await tick()
    const b = createSettingsStore(mem)
    await b.hydrate()
    expect(b.getState().settings.sidebarSide).toBe('left')
    expect(b.getState().settings.enhancers.pinnable).toBe(false)
    expect(b.getState().settings.enhancers.tierBadges).toBe(true)
  })

  it('equal-rev concurrent writes converge both instances to the value in kv', async () => {
    const mem = createMemoryStorage()
    const a = createPinsStore(mem)
    const b = createPinsStore(mem)
    await a.hydrate()
    await b.hydrate()
    a.getState().pin(pin('a'))
    b.getState().pin(pin('b'))
    await tick()
    await tick()
    const stored = (mem.data.get('pins') as { data: PinnedItem[] }).data.map((p) => p.listingId)
    expect(a.getState().pins.map((p) => p.listingId)).toEqual(stored)
    expect(b.getState().pins.map((p) => p.listingId)).toEqual(stored)
  })

  it('a fresh writer restarting at rev 1 is still picked up by an older tab', async () => {
    const mem = createMemoryStorage()
    const old = createPinsStore(mem)
    await old.hydrate()
    for (let i = 0; i < 5; i++) old.getState().pin(pin(`o${i}`))
    await tick()
    mem.data.delete('pins')
    const fresh = createPinsStore(mem)
    await fresh.hydrate()
    fresh.getState().pin(pin('fresh'))
    await tick()
    await tick()
    expect(old.getState().pins.map((p) => p.listingId)).toEqual(['fresh'])
  })

  it('in-flight local write, then a foreign write, then re-read: tab ends equal to kv', async () => {
    const mem = createMemoryStorage()
    const store = createPinsStore(mem)
    await store.hydrate()
    mem.pause()
    store.getState().pin(pin('mine'))
    await mem.kv.set('pins', { rev: 50, writer: 'other', data: [pin('theirs')] })
    mem.release()
    for (let i = 0; i < 5; i++) await tick()
    const stored = (mem.data.get('pins') as { data: PinnedItem[] }).data.map((p) => p.listingId)
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(stored)
  })

  it('local mutation while a re-read is pending is not lost', async () => {
    const mem = createMemoryStorage()
    const store = createPinsStore(mem)
    await store.hydrate()
    await mem.kv.set('pins', { rev: 5, writer: 'other', data: [pin('theirs')] })
    store.getState().pin(pin('mine'))
    for (let i = 0; i < 5; i++) await tick()
    const stored = (mem.data.get('pins') as { data: PinnedItem[] }).data.map((p) => p.listingId)
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(stored)
  })

  it('two foreign events in quick succession end equal to kv', async () => {
    const mem = createMemoryStorage()
    const store = createPinsStore(mem)
    await store.hydrate()
    await mem.kv.set('pins', { rev: 2, writer: 'other', data: [pin('first')] })
    await mem.kv.set('pins', { rev: 3, writer: 'other', data: [pin('second')] })
    for (let i = 0; i < 5; i++) await tick()
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(['second'])
  })

  it('a hub event during hydrate: state equals kv afterwards', async () => {
    const mem = createMemoryStorage()
    mem.data.set('pins', { rev: 1, writer: 'other', data: [pin('stale')] })
    const store = createPinsStore(mem)
    const done = store.hydrate()
    await mem.kv.set('pins', { rev: 2, writer: 'other', data: [pin('fresh')] })
    await done
    for (let i = 0; i < 5; i++) await tick()
    expect(store.getState().pins.map((p) => p.listingId)).toEqual(['fresh'])
  })

  it('hydrate completes when the version write fails; failed backup makes the slice read-only', async () => {
    const mem = createMemoryStorage()
    const failing = (pred: (k: string) => boolean): KeyValueStore => ({
      get: (k) => mem.kv.get(k),
      set: (k, v) => (pred(k) ? Promise.reject(new Error('quota')) : mem.kv.set(k, v)),
    })
    const s1 = createPinsStore({ kv: failing((k) => k === 'schemaVersion'), hub: mem.hub })
    await s1.hydrate()
    expect(s1.getState().ready).toBe(true)
    expect(s1.getState().readOnly).toBe(false)
    expect(s1.getState().saveError).toBe('quota')

    mem.data.set('pins', { rev: 1, writer: 'x', data: [{ bad: 1 }] })
    const s2 = createPinsStore({ kv: failing((k) => k.endsWith('.backup')), hub: mem.hub })
    await s2.hydrate()
    expect(s2.getState().ready).toBe(true)
    expect(s2.getState().readOnly).toBe(true)
    expect(s2.getState().saveError).toBe('quota')
    expect(() => s2.getState().pin(pin('z'))).toThrow('newer version')
  })
})
