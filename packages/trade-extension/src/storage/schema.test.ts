import { describe, expect, it } from 'vitest'
import { isFutureVersion, normalizeBookmarks, normalizeHistory, normalizePins } from './schema'

const folder = { id: 'f', title: 'T', game: 'poe1', icon: null, archivedAt: null, order: 0 }

describe('normalizers', () => {
  it('undefined gives empty, not dirty', () => {
    expect(normalizeBookmarks(undefined)).toEqual({ value: { folders: [], trades: [] }, dirty: false })
    expect(normalizeHistory(undefined)).toEqual({ value: [], dirty: false })
    expect(normalizePins(undefined)).toEqual({ value: [], dirty: false })
  })

  it('valid data passes through clean', () => {
    const raw = { folders: [folder], trades: [] }
    expect(normalizeBookmarks(raw)).toEqual({ value: raw, dirty: false })
  })

  it('drops malformed elements and flags dirty', () => {
    const r = normalizeBookmarks({ folders: [folder, { id: 1 }, null], trades: 'x' })
    expect(r.value).toEqual({ folders: [folder], trades: [] })
    expect(r.dirty).toBe(true)
    expect(normalizeHistory([{ id: 'a' }])).toEqual({ value: [], dirty: true })
    expect(normalizePins('junk')).toEqual({ value: [], dirty: true })
  })
})

describe('isFutureVersion', () => {
  it('is true only for versions above the current one', () => {
    expect(isFutureVersion(undefined)).toBe(false)
    expect(isFutureVersion(1)).toBe(false)
    expect(isFutureVersion(2)).toBe(true)
    expect(isFutureVersion('2')).toBe(true)
    expect(isFutureVersion(1.5)).toBe(true)
    expect(isFutureVersion(null)).toBe(true)
  })
})

const goodPin = () => ({
  listingId: 'p1',
  game: 'poe1',
  pinnedAt: '2026-12-16T12:00:00.000Z',
  searchSlug: 'abc',
  league: 'Standard',
  listing: {
    id: 'p1',
    seller: { account: 'Seller', character: null },
    price: { amount: 5, currency: 'chaos' },
    item: {
      name: 'Doom',
      typeLine: 'Ring',
      ilvl: 84,
      socketCount: 0,
      category: null,
      mods: [{ text: '+5 to Life', kind: 'explicit', statIds: [], affixName: null, tier: null }],
    },
  },
})

describe('pins the Pinned page can render (I5)', () => {
  it('keeps a well-formed pin, with or without a price', () => {
    const noPrice = goodPin()
    ;(noPrice.listing as { price: unknown }).price = null
    expect(normalizePins([goodPin(), noPrice])).toEqual({ value: [goodPin(), noPrice], dirty: false })
  })

  const corrupt: Array<[string, (p: ReturnType<typeof goodPin>) => void]> = [
    ['mods not an array', (p) => void ((p.listing.item as { mods: unknown }).mods = 'x')],
    ['a mod without text', (p) => void ((p.listing.item.mods as unknown[])[0] = { kind: 'explicit' })],
    ['a mod that is not an object', (p) => void ((p.listing.item.mods as unknown[])[0] = 'text')],
    ['a non-string mod kind', (p) => void ((p.listing.item.mods[0] as { kind: unknown }).kind = 3)],
    ['no seller', (p) => void ((p.listing as { seller: unknown }).seller = undefined)],
    ['a seller without an account', (p) => void ((p.listing as { seller: unknown }).seller = { account: 7 })],
    ['a string price amount', (p) => void ((p.listing as { price: unknown }).price = { amount: '5', currency: 'c' })],
    ['a NaN price', (p) => void ((p.listing as { price: unknown }).price = { amount: Number.NaN, currency: 'c' })],
    ['a price without currency', (p) => void ((p.listing as { price: unknown }).price = { amount: 1 })],
    ['an object item name', (p) => void ((p.listing.item as { name: unknown }).name = { x: 1 })],
    ['a non-string typeLine', (p) => void ((p.listing.item as { typeLine: unknown }).typeLine = null)],
    ['an object search slug', (p) => void ((p as { searchSlug: unknown }).searchSlug = {})],
  ]
  it.each(corrupt)('drops a pin with %s', (_name, damage) => {
    const bad = goodPin()
    damage(bad)
    expect(normalizePins([goodPin(), bad])).toEqual({ value: [goodPin()], dirty: true })
  })
})

describe('history the History page can render (I5)', () => {
  const entry = () => ({
    id: 'h',
    title: 'T',
    createdAt: '2026-12-16T12:00:00.000Z',
    query: null,
    location: { game: 'poe1', type: 'search', league: 'Standard', slug: 'abc', origin: 'x', basePath: '/trade' },
  })
  it('keeps a well-formed entry, including a null slug', () => {
    const noSlug = entry()
    ;(noSlug.location as { slug: unknown }).slug = null
    expect(normalizeHistory([entry(), noSlug]).value).toHaveLength(2)
  })
  it('drops an entry whose slug is not a string', () => {
    const bad = entry()
    ;(bad.location as { slug: unknown }).slug = { s: 1 }
    expect(normalizeHistory([entry(), bad])).toEqual({ value: [entry()], dirty: true })
  })
})

describe('bookmarks the Bookmarks page can render (I5)', () => {
  it('drops a folder or trade whose rendered fields are not strings', () => {
    const trade = {
      id: 't',
      folderId: 'f',
      title: 'Ring',
      slug: 's',
      game: 'poe1',
      type: 'search',
      league: null,
      completedAt: null,
      order: 0,
      query: null,
    }
    const r = normalizeBookmarks({
      folders: [folder, { ...folder, id: 'g', title: { x: 1 } }, { ...folder, id: 'h', icon: 5 }],
      trades: [trade, { ...trade, id: 'u', title: 7 }, { ...trade, id: 'v', completedAt: {} }],
    })
    expect(r.value).toEqual({ folders: [folder], trades: [trade] })
    expect(r.dirty).toBe(true)
  })
})
