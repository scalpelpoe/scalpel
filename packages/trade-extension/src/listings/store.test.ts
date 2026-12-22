import { describe, expect, it } from 'vitest'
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
})
