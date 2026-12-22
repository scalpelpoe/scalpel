import { describe, expect, it } from 'vitest'
import {
  LINK_LIMITS,
  LIVE_LIMITS,
  linkGame,
  parseLiveBatch,
  parseToApp,
  parseToExtension,
  type ToApp,
  type ToExtension,
} from './protocol'

describe('linkGame', () => {
  it('names each game version', () => {
    expect(linkGame(1)).toBe('poe1')
    expect(linkGame(2)).toBe('poe2')
  })
})

const goodSlug = 'abc_123-X'
describe('trade-link protocol', () => {
  it('round-trips every message type', () => {
    const toApp: ToApp[] = [
      { type: 'hello', v: 1, clientId: 'c', version: '0.1.0' },
      { type: 'opened', id: 3, ok: true },
      { type: 'ping' },
    ]
    for (const m of toApp) expect(parseToApp(JSON.stringify(m))).toEqual(m)
    const toExt: ToExtension[] = [
      { type: 'welcome', app: 'scalpel', v: 1, version: '1.2.3' },
      { type: 'open', id: 4, url: 'https://www.pathofexile.com/trade2/search/x' },
      {
        type: 'handoff',
        handoff: {
          game: 'poe2',
          slug: goodSlug,
          name: 'Name',
          baseType: 'Base',
          rarity: 'Rare',
          filters: [{ text: 'life', min: 1, max: null, learned: true }],
        },
      },
      { type: 'pong' },
    ]
    for (const m of toExt) expect(parseToExtension(JSON.stringify(m))).toEqual(m)
  })

  it('returns null for junk', () => {
    for (const raw of ['', '{', 'null', '[]', '{"type":"nope"}', '{"type":"hello"}']) {
      expect(parseToApp(raw), raw).toBeNull()
      expect(parseToExtension(raw), raw).toBeNull()
    }
  })

  it('never reads the prototype', () => {
    for (const raw of ['{"type":"constructor"}', '{"type":"__proto__"}']) {
      expect(parseToApp(raw)).toBeNull()
      expect(parseToExtension(raw)).toBeNull()
    }
  })

  it('keeps only finite min and max in a handoff, and clips the filter list', () => {
    const filters = Array.from({ length: LINK_LIMITS.filters + 5 }, () => ({
      text: 't',
      min: 'x',
      max: null,
      learned: false,
    }))
    const raw = JSON.stringify({
      type: 'handoff',
      handoff: { game: 'poe1', slug: goodSlug, name: 'n', baseType: 'b', rarity: 'r', filters },
    })
    const m = parseToExtension(raw)
    expect(m?.type).toBe('handoff')
    if (m?.type !== 'handoff') return
    expect(m.handoff.filters).toHaveLength(LINK_LIMITS.filters)
    expect(m.handoff.filters[0].min).toBeNull()
  })
})

const listing = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  name: 'Doom Stride',
  baseType: 'Silk Slippers',
  rarity: 'Rare',
  art: 'https://web.poecdn.com/a.png',
  ilvl: 82,
  corrupted: true,
  matched: [{ text: '+90 to maximum Life', kind: 'explicit' }],
  price: { amount: 1.5, currency: 'divine' },
  seller: { account: 'Seller#1234', character: 'Zed' },
  instant: true,
  indexed: '2026-12-22T10:00:00Z',
  ...over,
})
const batch = (over: Record<string, unknown> = {}) => ({
  game: 'poe2',
  league: 'Standard',
  slug: 'Ab12',
  listings: [listing()],
  more: 3,
  ...over,
})
const oneListing = (over: Record<string, unknown>) => parseLiveBatch(batch({ listings: [listing(over)] }))?.listings[0]

describe('live message', () => {
  it('round-trips a valid frame', () => {
    const m = { type: 'live', ...batch() }
    expect(parseToApp(JSON.stringify(m))).toEqual(m)
  })

  it('keeps nulls for the optional parts', () => {
    const nulls = { art: null, ilvl: null, price: null, indexed: null }
    const seller = { account: 'a', character: null }
    expect(oneListing({ ...nulls, seller })).toMatchObject({ ...nulls, seller })
  })

  it('keeps the first 10 listings and counts the rest in more', () => {
    const listings = Array.from({ length: 12 }, (_, i) => listing({ id: `l${i}` }))
    const out = parseLiveBatch(batch({ listings, more: 0 }))
    expect(out?.listings.map((l) => l.id)).toEqual(listings.slice(0, LIVE_LIMITS.listings).map((l) => l.id))
    expect(out?.more).toBe(2)
  })

  it('drops bad listings and keeps good ones', () => {
    const listings = [
      null,
      listing({ id: undefined }),
      listing({ price: { amount: Number.NaN, currency: 'divine' } }),
      listing({ price: { amount: 1 } }),
      listing({ price: 'free' }),
      listing({ seller: undefined }),
      listing({ seller: { character: 'x' } }),
      listing({ id: 'x'.repeat(501) }),
      // Ids end up in a request path.
      listing({ id: '../whisper' }),
      listing({ id: 'a,b' }),
      listing({ id: 'good' }),
    ]
    const out = parseLiveBatch(batch({ listings, more: 0 }))
    expect(out?.listings.map((l) => l.id)).toEqual(['good'])
    expect(out?.more).toBe(0)
  })

  it('bounds every string', () => {
    const long = 'x'.repeat(5000)
    const out = oneListing({
      name: long,
      baseType: long,
      rarity: long,
      art: `https://web.poecdn.com/${long}`,
      indexed: long,
      seller: { account: 'a', character: long },
      matched: [{ text: 't', kind: long }],
    })
    expect(out?.name).toHaveLength(LINK_LIMITS.title)
    expect(out?.baseType).toHaveLength(LINK_LIMITS.title)
    expect(out?.rarity).toHaveLength(LINK_LIMITS.title)
    expect(out?.art).toBeNull()
    expect(out?.indexed).toBeNull()
    expect(out?.seller.character).toBeNull()
    expect(out?.matched[0].kind).toHaveLength(500)
    expect(oneListing({ seller: { account: long } })).toBeUndefined()
    expect(oneListing({ price: { amount: 1, currency: long } })).toBeUndefined()
  })

  it('clips matched lines and drops bad ones', () => {
    const many = Array.from({ length: LIVE_LIMITS.matched + 3 }, () => ({ text: 't', kind: 'k' }))
    expect(oneListing({ matched: many })?.matched).toHaveLength(LIVE_LIMITS.matched)
    const matched = [null, { text: '' }, { text: 'x'.repeat(501) }, { text: 'ok', kind: 3 }]
    expect(oneListing({ matched })?.matched).toEqual([{ text: 'ok', kind: '' }])
  })

  it('only takes art from poecdn', () => {
    expect(oneListing({ art: 'https://evil.com/a.png' })?.art).toBeNull()
  })

  it('rejects the frame for a bad game, slug, league or listing list', () => {
    for (const over of [{ game: 'poe3' }, { slug: '../x' }, { slug: '' }, { league: 4 }, { listings: 'no' }]) {
      expect(parseLiveBatch(batch(over)), JSON.stringify(over)).toBeNull()
    }
    for (const v of [null, 'x', []]) expect(parseLiveBatch(v)).toBeNull()
    expect(parseLiveBatch(batch({ league: 'x'.repeat(500) }))?.league).toHaveLength(LINK_LIMITS.title)
  })

  it('caps more', () => {
    for (const more of [LIVE_LIMITS.more + 1, Number.MAX_SAFE_INTEGER]) {
      expect(parseLiveBatch(batch({ more }))?.more).toBe(LIVE_LIMITS.more)
    }
  })

  it('zeroes a bad more', () => {
    for (const more of [-1, 1.5, '3', null, 2 ** 60]) expect(parseLiveBatch(batch({ more }))?.more).toBe(0)
  })

  it('never reads the prototype', () => {
    const raw = JSON.stringify({ type: 'live', ...batch() }).replace('"id":"l1"', '"__proto__":{"id":"l1"}')
    expect(parseToApp(raw)).toMatchObject({ listings: [] })
    const inherited = batch({ listings: [Object.create(listing())] })
    expect(parseLiveBatch(inherited)?.listings).toEqual([])
  })
})
