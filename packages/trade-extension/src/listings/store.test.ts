import { describe, expect, it, vi } from 'vitest'
import { ListingStore, MAX_LISTINGS } from './store'
import type { Listing } from './types'

const mk = (id: string): Listing => ({
  id,
  seller: { account: 'a', character: null },
  price: null,
  icon: null,
  indexed: null,
  instant: false,
  item: { name: '', typeLine: '', ilvl: null, socketCount: 0, category: null, mods: [] },
})

describe('ListingStore', () => {
  it('evicts oldest beyond the cap', () => {
    const s = new ListingStore()
    s.put(Array.from({ length: MAX_LISTINGS + 5 }, (_, i) => mk(`id${i}`)))
    expect(s.get('id0')).toBeUndefined()
    expect(s.get('id4')).toBeUndefined()
    expect(s.get('id5')).toBeDefined()
    expect(s.get(`id${MAX_LISTINGS + 4}`)).toBeDefined()
  })

  it('drops an item together with its listing', () => {
    const s = new ListingStore()
    const item = { typeLine: 'Bow' }
    s.put([mk('a'), mk('b')], new Map([['a', item]]))
    expect(s.item('a')).toBe(item)
    expect(s.item('b')).toBeUndefined()
    s.put(Array.from({ length: MAX_LISTINGS }, (_, i) => mk(`id${i}`)))
    expect(s.item('a')).toBeUndefined()
  })
})

describe('ListingStore loaded', () => {
  const ids = (s: ListingStore) => s.loaded().map((l) => l.id)

  it('lists what was put, in first-put order with current data', () => {
    const s = new ListingStore()
    s.put([mk('a'), mk('b')])
    const again = { ...mk('a'), indexed: 'later' }
    s.put([mk('c'), again])
    expect(ids(s)).toEqual(['a', 'b', 'c'])
    expect(s.loaded()[0]).toBe(again)
  })

  it('returns the same array until something changes', () => {
    const s = new ListingStore()
    s.put([mk('a')])
    const first = s.loaded()
    s.put([])
    expect(s.loaded()).toBe(first)
    s.put([mk('a')])
    const second = s.loaded()
    expect(second).not.toBe(first)
    s.retainOnly(['a'])
    expect(s.loaded()).not.toBe(second)
    s.put([mk('a')])
    const third = s.loaded()
    s.clear()
    expect(s.loaded()).not.toBe(third)
    expect(s.loaded()).toEqual([])
  })

  it('counts only what was fetched since the last search', () => {
    const s = new ListingStore()
    s.put([mk('a'), mk('b')])
    s.retainOnly(['a', 'b'])
    expect(s.get('a')).toBeDefined()
    expect(ids(s)).toEqual([])
    s.put([mk('b')])
    expect(ids(s)).toEqual(['b'])
  })

  it('forgets an evicted listing', () => {
    const s = new ListingStore()
    s.put([mk('a')])
    s.put(Array.from({ length: MAX_LISTINGS }, (_, i) => mk(`id${i}`)))
    expect(s.loaded()).toHaveLength(MAX_LISTINGS)
    expect(ids(s)[0]).toBe('id0')
  })

  it('tells change listeners about put, retainOnly and clear until they leave', () => {
    const s = new ListingStore()
    const bad = vi.fn(() => {
      throw new Error('x')
    })
    const good = vi.fn()
    s.onChange(bad)
    const off = s.onChange(good)
    s.put([])
    expect(good).not.toHaveBeenCalled()
    s.put([mk('a')])
    s.retainOnly([])
    s.clear()
    expect(good).toHaveBeenCalledTimes(3)
    off()
    s.clear()
    expect(good).toHaveBeenCalledTimes(3)
    expect(bad).toHaveBeenCalledTimes(4)
  })
})
