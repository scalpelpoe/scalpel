import { describe, expect, it } from 'vitest'
import poe1 from '../../test/fixtures/poe1/fetch-response.json'
import poe2 from '../../test/fixtures/poe2/fetch-response.json'
import legacyFixture from '../../test/fixtures/poe2-legacy/fetch-response.json'
import { categoryFromIcon, cleanText, normalizeListing, type RawListing } from './normalize'

const raw1 = poe1.result as unknown as RawListing[]
const raw2 = poe2.result as unknown as RawListing[]

describe('normalizeListing', () => {
  it('normalizes every poe1 fixture result', () => {
    for (const r of raw1) {
      const l = normalizeListing(r)
      expect(l.id).toBe(r.id)
      expect(l.seller.account).toBe(r.listing.account.name)
      expect(l.item.mods.length).toBeGreaterThan(0)
    }
  })

  it('maps poe1 seller, price and mods', () => {
    const l = normalizeListing(raw1[0])
    expect(l.seller).toEqual({ account: 'Seller1', character: 'Char2' })
    expect(l.price).toEqual({ amount: 1, currency: 'chaos' })
    expect(l.item).toMatchObject({
      name: 'Doom Band',
      typeLine: 'Diamond Ring',
      ilvl: 83,
      socketCount: 0,
      category: 'Rings',
    })
    expect(l.item.mods).toContainEqual({
      text: '+42 to Strength',
      kind: 'explicit',
      statIds: ['explicit.stat_4080418644'],
      affixName: 'of the Leviathan',
      tier: 'S3',
      magnitudes: [{ min: 38, max: 42 }],
    })
    expect(l.item.mods.find((m) => m.kind === 'implicit')?.statIds).toEqual(['implicit.stat_587431675'])
  })

  it('maps poe2 mods and strips bracket markup', () => {
    const l = normalizeListing(raw2[0])
    expect(l.price).toEqual({ amount: 1, currency: 'transmute' })
    expect(l.item.name).toBe('')
    expect(l.item.mods).toContainEqual({
      text: '76% increased Physical Damage',
      kind: 'explicit',
      statIds: ['explicit.stat_1509134228'],
      affixName: 'Wicked',
      tier: 'P6',
      magnitudes: [{ min: 65, max: 84 }],
    })
    expect(l.item.mods.map((m) => m.text)).toContain('12% increased Critical Hit Chance')
  })

  it('handles string entries, missing hash and missing price', () => {
    const l = normalizeListing({
      id: 'x',
      listing: { account: { name: 'A' } },
      item: {
        name: '<<set:MS>><<set:M>><<set:S>>Foo',
        typeLine: 'Bar',
        sockets: [{}, {}],
        explicitMods: ['plain [Fire|Burn] text', { description: 'nohash', domain: 'explicit' }],
        extended: { hashes: { explicit: [['explicit.stat_9', [1]]] } },
      },
    })
    expect(l.price).toBeNull()
    expect(l.seller.character).toBeNull()
    expect(l.item).toMatchObject({ name: 'Foo', ilvl: null, socketCount: 2 })
    expect(l.item.mods).toEqual([
      { text: 'plain Burn text', kind: 'explicit', statIds: [], affixName: null, tier: null },
      { text: 'nohash', kind: 'explicit', statIds: ['explicit.stat_9'], affixName: null, tier: null },
    ])
  })
})

describe('cleanText', () => {
  it('strips markup', () => {
    expect(cleanText('[A|B] and [C]')).toBe('B and C')
  })
})

describe('normalizeListing extras', () => {
  it('uses the entry domain as kind (poe2 fractured inside explicitMods)', () => {
    const r = raw2.find((x) => x.id.startsWith('5db2a5')) as RawListing
    const mods = normalizeListing(r).item.mods
    const fr = mods.filter((m) => m.kind === 'fractured')
    expect(fr).toHaveLength(1)
    expect(fr[0].statIds).toEqual(['fractured.stat_586295982'])
    expect(mods.filter((m) => m.kind === 'explicit')).toHaveLength(3)
  })

  it('normalizes poe2-legacy fixture', () => {
    const legacy = (legacyFixture.result as unknown as RawListing[]).map(normalizeListing)
    expect(legacy).toHaveLength(4)
    expect(legacy[0].seller).toEqual({ account: 'Seller7', character: 'Char8' })
    expect(legacy[0].item.typeLine).toBe('Lazuli Ring')
    expect(legacy[0].item.mods.length).toBeGreaterThan(0)
  })

  it('coerces forged field types', () => {
    const l = normalizeListing({
      id: 'f',
      listing: {
        price: { amount: Number.NaN, currency: 'x' },
        account: { name: 5 as unknown as string, lastCharacterName: 7 as unknown as string },
      },
      item: { ilvl: '80' as unknown as number },
    })
    expect(l.price).toBeNull()
    expect(l.seller).toEqual({ account: '', character: null })
    expect(l.item.ilvl).toBeNull()
    expect(
      normalizeListing({ id: 'g', listing: { price: { amount: 1, currency: '' }, account: { name: 'a' } }, item: {} })
        .price,
    ).toBeNull()
  })
})

describe('normalizeListing art, time and buyout', () => {
  const base = raw1[0]

  it('keeps the art, listed time and instant buyout', () => {
    const l = normalizeListing({ ...base, listing: { ...base.listing, fee: 120 } })
    expect(l.icon).toBe(base.item.icon)
    expect(l.indexed).toBe('2025-01-11T05:21:58Z')
    expect(l.instant).toBe(true)
  })

  it('falls back when they are absent or not valid', () => {
    const bare = { id: 'x', listing: { account: { name: 'a' } }, item: {} }
    expect(normalizeListing(bare)).toMatchObject({ icon: null, indexed: null, instant: false })
    for (const icon of ['https://example.com/x.png', 'https://web.poecdn.com.evil.example/x.png', 5]) {
      expect(normalizeListing({ ...bare, item: { icon } }).icon).toBeNull()
    }
  })
})

describe('categoryFromIcon', () => {
  const icon = (f: string) =>
    `https://web.poecdn.com/gen/image/${btoa(JSON.stringify([25, 14, { f, w: 2, h: 3 }]))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')}/h/x.png`
  it('reads the art folder', () => {
    expect(categoryFromIcon(icon('2DItems/Armours/BodyArmours/AstralPlate'))).toBe('Armours/BodyArmours')
    expect(categoryFromIcon(icon('2DItems/Weapons/TwoHandWeapons/Bows/Foo'))).toBe('Weapons/TwoHandWeapons/Bows')
  })
  it('gives null for anything else', () => {
    expect(categoryFromIcon(undefined)).toBeNull()
    expect(categoryFromIcon('https://example.com/x.png')).toBeNull()
    expect(categoryFromIcon('https://web.poecdn.com/gen/image/!!!/h/x.png')).toBeNull()
    expect(categoryFromIcon(icon('Other/Thing'))).toBeNull()
  })
})

describe('normalizeListing tier inputs', () => {
  it('carries the base type and numeric magnitudes of rolled affixes', () => {
    const l = normalizeListing((poe1.result as unknown as RawListing[])[0])
    expect(l.item.baseType).toBe('Diamond Ring')
    expect(l.item.mods.find((m) => m.statIds.includes('explicit.stat_4080418644'))?.magnitudes).toEqual([
      { min: 38, max: 42 },
    ])
  })

  it('keeps one range per stat for two-number mods', () => {
    const r = (legacyFixture.result as unknown as RawListing[]).find((x) => x.id.startsWith('282e6a')) as RawListing
    const m = normalizeListing(r).item.mods.find((x) => x.statIds.includes('explicit.stat_3032590688'))
    expect(m?.magnitudes).toEqual([
      { min: 2, max: 3 },
      { min: 4, max: 6 },
    ])
  })

  it('drops malformed magnitudes and tolerates a missing base type', () => {
    const l = normalizeListing({
      id: 'x',
      listing: { account: { name: 'a' } },
      item: {
        explicitMods: [{ description: 'a', mods: [{ name: 'n', tier: 'P1', magnitudes: [{ min: 'x', max: '2' }] }] }],
      },
    })
    expect(l.item.baseType).toBe('')
    expect(l.item.mods[0]).not.toHaveProperty('magnitudes')
  })
})
