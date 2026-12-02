import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', getAppPath: () => '/tmp', userAgentFallback: 'Scalpel-Test/1.0' },
  ipcMain: { on: vi.fn(), handle: vi.fn(), removeListener: vi.fn() },
  net: { request: vi.fn() },
}))

vi.mock('../manifest', () => ({
  getManifest: () => ({ ninjaLeagues: { poe1: {}, poe2: {} }, poe2NinjaCategories: {} }),
  refreshManifest: vi.fn(),
}))

import {
  _setPricesForTests,
  _setPriceEntriesForTests,
  _setUniquesByBaseForTests,
  buildUnidCandidates,
  getNinjaType,
  getPriceEntries,
  lookupBestUniquePrice,
  lookupItemPrice,
  lookupPrice,
  lookupPriceForItem,
  lookupScryingOrbPrice,
  lookupUniquePriceForBase,
  processDenseResponse,
  subscribePriceUpdates,
} from './prices'
import type { PriceEntry } from '@shared/types'
import { setPoeVersion } from '../game-state'

const baseItem = (overrides: Record<string, unknown> = {}): Parameters<typeof lookupPriceForItem>[0] => ({
  name: '',
  baseType: '',
  rarity: 'Normal',
  itemClass: '',
  ...overrides,
})

describe('lookupPriceForItem (variant-aware)', () => {
  beforeEach(() => {
    _setPricesForTests([])
  })

  it('returns the exact-variant price for a corrupted gem with level + quality', () => {
    _setPricesForTests([
      { name: 'Hatred', variant: '20 0', chaos: 1 },
      { name: 'Hatred', variant: '21 20c', chaos: 50 },
      { name: 'Hatred', variant: '20 20', chaos: 5 },
    ])
    const price = lookupPriceForItem(
      baseItem({
        name: 'Hatred',
        baseType: 'Hatred',
        rarity: 'Gem',
        itemClass: 'Skill Gems',
        gemLevel: 21,
        quality: 20,
        corrupted: true,
      }),
    )
    expect(price?.chaosValue).toBe(50)
  })

  it('omits the c suffix for non-corrupted gems', () => {
    _setPricesForTests([
      { name: 'Hatred', variant: '20 20', chaos: 5 },
      { name: 'Hatred', variant: '20 20c', chaos: 25 },
    ])
    const price = lookupPriceForItem(
      baseItem({
        name: 'Hatred',
        baseType: 'Hatred',
        rarity: 'Gem',
        itemClass: 'Skill Gems',
        gemLevel: 20,
        quality: 20,
        corrupted: false,
      }),
    )
    expect(price?.chaosValue).toBe(5)
  })

  it('falls back to name-only lookup when no variant key matches', () => {
    _setPricesForTests([
      { name: 'Hatred', variant: '20 20', chaos: 5 },
      // No 21/0 variant exists in the dense data
    ])
    const price = lookupPriceForItem(
      baseItem({
        name: 'Hatred',
        baseType: 'Hatred',
        rarity: 'Gem',
        itemClass: 'Skill Gems',
        gemLevel: 21,
        quality: 0,
      }),
    )
    // Falls back to whatever name-keyed entry exists (the last-set "20/20" entry).
    expect(price?.chaosValue).toBe(5)
  })

  it('returns the 6L variant price for a 6-linked unique chest', () => {
    _setPricesForTests([
      { name: "Kaom's Heart", variant: 'Glorious Plate', chaos: 80 },
      { name: "Kaom's Heart", variant: 'Glorious Plate, 5L', chaos: 110 },
      { name: "Kaom's Heart", variant: 'Glorious Plate, 6L', chaos: 200 },
    ])
    const price = lookupPriceForItem(
      baseItem({
        name: "Kaom's Heart",
        baseType: 'Glorious Plate',
        rarity: 'Unique',
        itemClass: 'Body Armours',
        linkedSockets: 6,
      }),
    )
    expect(price?.chaosValue).toBe(200)
  })

  it('returns the no-link variant price for a unique with fewer than 5 links', () => {
    _setPricesForTests([
      { name: 'Headhunter', variant: 'Leather Belt', chaos: 75000 },
      // Headhunter is a belt, no link variants exist
    ])
    const price = lookupPriceForItem(
      baseItem({
        name: 'Headhunter',
        baseType: 'Leather Belt',
        rarity: 'Unique',
        itemClass: 'Belts',
        linkedSockets: 0,
      }),
    )
    expect(price?.chaosValue).toBe(75000)
  })

  it('skips the variant lookup entirely for currency (no variant)', () => {
    _setPricesForTests([{ name: 'Chaos Orb', variant: undefined, chaos: 1 }])
    const price = lookupPriceForItem(
      baseItem({ name: 'Chaos Orb', baseType: 'Chaos Orb', rarity: 'Currency', itemClass: 'Stackable Currency' }),
    )
    expect(price?.chaosValue).toBe(1)
  })

  it('does not price a Rare item whose generated title collides with a currency name (#501)', () => {
    _setPricesForTests([{ name: 'Ancient Orb', chaos: 350 }])
    const price = lookupPriceForItem(
      baseItem({
        name: 'Ancient Orb',
        baseType: 'Hypnotic Eye Jewel',
        rarity: 'Rare',
        itemClass: 'Abyss Jewels',
      }),
    )
    expect(price).toBeUndefined()
    // Same name, but a real Currency-rarity item still resolves.
    const currencyPrice = lookupPriceForItem(
      baseItem({ name: 'Ancient Orb', baseType: 'Ancient Orb', rarity: 'Currency', itemClass: 'Stackable Currency' }),
    )
    expect(currencyPrice?.chaosValue).toBe(350)
  })

  it('legacy lookupPrice still works for callers without item context', () => {
    _setPricesForTests([
      { name: 'Hatred', variant: '21 20c', chaos: 50 },
      { name: 'Hatred', variant: '20 20', chaos: 5 },
    ])
    // Legacy callers (sister overlay, bulk lookups) get whichever variant was
    // written to priceMap last -- not variant-aware but no regression.
    const price = lookupPrice('Hatred', 'Hatred')
    expect(price).toBeDefined()
    expect([5, 50]).toContain(price?.chaosValue)
  })
})

describe('lookupUniquePriceForBase', () => {
  beforeEach(() => {
    _setPricesForTests([])
  })

  it('prefers the variant key (name|baseType) over the name-only entry', () => {
    _setPricesForTests([
      { name: 'Grand Spectrum', variant: 'Emerald', chaos: 40250 },
      { name: 'Grand Spectrum', variant: 'Ruby', chaos: 3000 },
    ])
    expect(lookupUniquePriceForBase('Grand Spectrum', 'Emerald')?.chaosValue).toBe(40250)
    expect(lookupUniquePriceForBase('Grand Spectrum', 'Ruby')?.chaosValue).toBe(3000)
  })

  it('falls back to the name-only entry when no variant key matches', () => {
    _setPricesForTests([{ name: 'Headhunter', chaos: 75000 }])
    expect(lookupUniquePriceForBase('Headhunter', 'Unknown Base')?.chaosValue).toBe(75000)
  })

  it('returns undefined when the name is not priced at all', () => {
    _setPricesForTests([{ name: 'Something Else', variant: 'Foo', chaos: 1 }])
    expect(lookupUniquePriceForBase('Nonexistent', 'Foo')).toBeUndefined()
  })
})

describe('buildUnidCandidates', () => {
  beforeEach(() => {
    setPoeVersion(1)
    _setPricesForTests([
      { name: 'Mageblood', variant: 'Heavy Belt', chaos: 11888 },
      { name: "Bisco's Leash", variant: 'Heavy Belt', chaos: 2 },
    ])
    _setUniquesByBaseForTests({ 'Heavy Belt': ["Bisco's Leash", 'Mageblood', 'String of Servitude'] })
  })

  it('offers every unique on the base, including ones poe.ninja never prices (#579)', () => {
    expect(buildUnidCandidates('Heavy Belt')).toEqual([
      { name: 'Mageblood', chaosValue: 11888 },
      { name: "Bisco's Leash", chaosValue: 2 },
      { name: 'String of Servitude', chaosValue: 0 },
    ])
  })

  it('returns nothing for a base with no known uniques', () => {
    expect(buildUnidCandidates('Rustic Sash')).toEqual([])
  })

  describe('generic "Map (Tier N)" base (unid unique maps)', () => {
    // Post-atlas-rework clients print every map base as "Map (Tier N)", which
    // cannot say WHICH unique map dropped, and listings for one unique span
    // several tiers (Death and Taxes sells at T13 and T16 at once), so the
    // tier cannot narrow the pool either. Offer every unique map instead --
    // same never-hide policy as #579.
    it('offers every unique map, priced ones first', () => {
      _setPricesForTests([
        { name: 'Cortex', chaos: 70 },
        { name: "Doryani's Machinarium", chaos: 65 },
      ])
      const candidates = buildUnidCandidates('Map (Tier 16)')
      expect(candidates[0]).toEqual({ name: 'Cortex', chaosValue: 70 })
      expect(candidates[1]).toEqual({ name: "Doryani's Machinarium", chaosValue: 65 })
      const names = candidates.map((c) => c.name)
      // Distant Memory maps never had a base key (their legacy base was their
      // own name) but drop on the generic base like every other unique map.
      expect(names).toContain('Altered Distant Memory')
      expect(names).toContain('The Beachhead')
      expect(names.length).toBeGreaterThanOrEqual(30)
    })

    it('matches any tier but not other map-like bases', () => {
      expect(buildUnidCandidates('Map (Tier 3)').length).toBeGreaterThan(0)
      expect(buildUnidCandidates('Valdo Map')).toEqual([])
      expect(buildUnidCandidates('Blighted Map (Tier 16)')).toEqual([])
    })

    it('does not apply to PoE2', () => {
      setPoeVersion(2)
      expect(buildUnidCandidates('Map (Tier 16)')).toEqual([])
      setPoeVersion(1)
    })

    it('feeds the unid price estimate through lookupBestUniquePrice', () => {
      _setPricesForTests([{ name: 'Cortex', chaos: 70 }])
      expect(lookupBestUniquePrice('Map (Tier 16)')?.chaosValue).toBe(70)
    })
  })
})

describe('getPriceEntries', () => {
  it('filters by category and reports them all when no filter is given', () => {
    _setPriceEntriesForTests(
      [
        { name: 'Divine Orb', category: 'currency', chaosValue: 200 },
        { name: 'The Doctor', category: 'divination-cards', chaosValue: 1000 },
      ],
      1717459200000,
    )
    expect(getPriceEntries('currency').prices.map((e) => e.name)).toEqual(['Divine Orb'])
    expect(getPriceEntries().prices).toHaveLength(2)
    expect(getPriceEntries().updatedAt).toBe(1717459200000)
  })

  it('notifies subscribers', () => {
    let calls = 0
    const off = subscribePriceUpdates(() => {
      calls++
    })
    _setPriceEntriesForTests([], 1) // helper also fires the emitter
    expect(calls).toBe(1)
    off()
    _setPriceEntriesForTests([], 2)
    expect(calls).toBe(1)
  })
})

describe('lookupItemPrice (identified vs unidentified uniques)', () => {
  beforeEach(() => {
    setPoeVersion(2)
    _setPricesForTests([
      { name: 'Whisper of the Brotherhood', variant: 'Sapphire Ring', chaos: 2 },
      { name: 'Pricey Ring Unique', variant: 'Sapphire Ring', chaos: 10 },
    ])
    _setUniquesByBaseForTests({ 'Sapphire Ring': ['Whisper of the Brotherhood', 'Pricey Ring Unique'] })
  })

  it('prices an identified unique by its own name, not the base best', () => {
    const price = lookupItemPrice({
      name: 'Whisper of the Brotherhood',
      baseType: 'Sapphire Ring',
      rarity: 'Unique',
      itemClass: 'Rings',
      identified: true,
    })
    expect(price?.chaosValue).toBe(2)
  })

  it('estimates an unidentified unique by the most valuable unique on its base', () => {
    const price = lookupItemPrice({
      name: 'Sapphire Ring',
      baseType: 'Sapphire Ring',
      rarity: 'Unique',
      itemClass: 'Rings',
      identified: false,
    })
    expect(price?.chaosValue).toBe(10)
  })
})

describe('processDenseResponse price entries', () => {
  beforeEach(() => {
    _setPricesForTests([])
  })

  it('tags currency entries with category "currency", keeps display names, backfills divine', () => {
    const resp = {
      currencyOverviews: [
        {
          type: 'Currency',
          lines: [
            { name: 'Divine Orb', chaos: 200, graph: [1, 2, 3] },
            { name: 'Chaos Orb', chaos: 1 },
          ],
        },
      ],
      itemOverviews: [{ type: 'DivinationCard', lines: [{ name: 'The Doctor', chaos: 1000 }] }],
    }
    const entries: PriceEntry[] = []
    processDenseResponse(resp as never, entries)

    const divine = entries.find((e) => e.name === 'Divine Orb')
    expect(divine).toMatchObject({ category: 'currency', chaosValue: 200, divineValue: 1 })
    expect(divine?.graph).toEqual([1, 2, 3])

    const chaos = entries.find((e) => e.name === 'Chaos Orb')
    expect(chaos).toMatchObject({ category: 'currency', chaosValue: 1, divineValue: 1 / 200 })

    const doctor = entries.find((e) => e.name === 'The Doctor')
    expect(doctor?.category).toBe('divination-cards')
  })

  it('carries the ninja variant onto plugin entries when a row has one', () => {
    const resp = {
      currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 200 }] }],
      itemOverviews: [
        {
          type: 'UniqueAccessory',
          lines: [
            { name: 'Mageblood', variant: '5 Flasks, Heavy Belt', chaos: 350000 },
            { name: 'Mageblood', variant: '2 Flasks, Heavy Belt', chaos: 10000 },
          ],
        },
      ],
    }
    const entries: PriceEntry[] = []
    processDenseResponse(resp as never, entries)
    expect(entries.filter((e) => e.name === 'Mageblood').map((e) => e.variant)).toEqual([
      '5 Flasks, Heavy Belt',
      '2 Flasks, Heavy Belt',
    ])
    expect(entries.find((e) => e.name === 'Divine Orb')).not.toHaveProperty('variant')
  })

  it('backfills divineValue for entries seen before Divine Orb in the response', () => {
    const resp = {
      currencyOverviews: [
        {
          type: 'Currency',
          lines: [
            { name: 'Chaos Orb', chaos: 1 },
            { name: 'Divine Orb', chaos: 200 },
          ],
        },
      ],
      itemOverviews: [],
    }
    const entries: PriceEntry[] = []
    processDenseResponse(resp as never, entries)
    expect(entries.find((e) => e.name === 'Chaos Orb')?.divineValue).toBe(1 / 200)
  })

  it('synthesizes a Chaos Orb entry when ninja omits the baseline currency', () => {
    const resp = {
      currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 220 }] }],
      itemOverviews: [],
    }
    const entries: PriceEntry[] = []
    processDenseResponse(resp as never, entries)
    expect(lookupPrice('Chaos Orb', 'Chaos Orb')).toMatchObject({ chaosValue: 1, divineValue: 1 / 220 })
    expect(entries.find((e) => e.name === 'Chaos Orb')).toMatchObject({
      category: 'currency',
      chaosValue: 1,
      divineValue: 1 / 220,
    })
  })

  it('does not synthesize a Chaos Orb entry when ninja already lists one', () => {
    const resp = {
      currencyOverviews: [
        {
          type: 'Currency',
          lines: [
            { name: 'Divine Orb', chaos: 220 },
            { name: 'Chaos Orb', chaos: 1, graph: [0, 1] },
          ],
        },
      ],
      itemOverviews: [],
    }
    const entries: PriceEntry[] = []
    processDenseResponse(resp as never, entries)
    expect(entries.filter((e) => e.name === 'Chaos Orb')).toHaveLength(1)
    expect(lookupPrice('Chaos Orb', 'Chaos Orb')?.graph).toEqual([0, 1])
  })

  it('prices Wombgifts by itemLevel tier variant', () => {
    const resp = {
      currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 135 }] }],
      itemOverviews: [
        {
          type: 'Wombgift',
          lines: [
            { name: 'Ancient Wombgift', variant: '40', chaos: 67.6 },
            { name: 'Ancient Wombgift', variant: '68', chaos: 18.6 },
            { name: 'Ancient Wombgift', variant: '75', chaos: 18 },
            { name: 'Ancient Wombgift', variant: '84', chaos: 18 },
          ],
        },
      ],
    }
    processDenseResponse(resp as never, [])

    const womb = (itemLevel: number) => ({
      name: 'Ancient Wombgift',
      baseType: 'Ancient Wombgift',
      rarity: 'Normal',
      itemClass: 'Wombgifts',
      itemLevel,
    })
    expect(lookupPriceForItem(womb(45))?.chaosValue).toBe(67.6)
    expect(lookupPriceForItem(womb(70))?.chaosValue).toBe(18.6)
    expect(lookupPriceForItem(womb(80))?.chaosValue).toBe(18)
    expect(lookupPriceForItem(womb(84))?.chaosValue).toBe(18)
  })

  it('prices Viscera variants by normalized implicit modifiers and backfills divineValue', () => {
    const resp = {
      currencyOverviews: [],
      itemOverviews: [
        {
          type: 'Viscera',
          lines: [
            { name: "Coven Queen's Crown", variant: '+# to maximum number of Spectres', chaos: 47210 },
            { name: "Coven Queen's Crown", variant: '#% more Maximum Life', chaos: 2025 },
            {
              name: 'Greater Solar Shield',
              variant:
                '#% of Cold Damage from Hits taken as Fire Damage / #% of Lightning Damage from Hits taken as Fire Damage',
              chaos: 405,
            },
          ],
        },
      ],
      // Put Divine Orb after Viscera so backfill is exercised on visceraPriceMap too
    }
    resp.currencyOverviews.push({ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 135 }] } as never)
    processDenseResponse(resp as never, [])

    const spectres = lookupPriceForItem({
      name: "Coven Queen's Crown",
      baseType: 'Head',
      rarity: 'Unique',
      itemClass: 'Viscera',
      implicits: ['+1 to maximum number of Spectres (implicit)'],
    })
    expect(spectres?.chaosValue).toBe(47210)
    expect(spectres?.divineValue).toBeCloseTo(47210 / 135)

    const life = lookupPriceForItem({
      name: "Coven Queen's Crown",
      baseType: 'Head',
      rarity: 'Unique',
      itemClass: 'Viscera',
      implicits: ['6% more Maximum Life (implicit)'],
    })
    expect(life?.chaosValue).toBe(2025)

    const multi = lookupPriceForItem({
      name: 'Greater Solar Shield',
      baseType: 'Torso',
      rarity: 'Normal',
      itemClass: 'Viscera',
      implicits: [
        '9% of Cold Damage from Hits taken as Fire Damage (implicit)',
        '8% of Lightning Damage from Hits taken as Fire Damage (implicit)',
      ],
    })
    expect(multi?.chaosValue).toBe(405)
    expect(multi?.divineValue).toBe(3)
  })

  it('tags known PoE1 overview types with ninjaCategory and omits it for BaseType', () => {
    const resp = {
      currencyOverviews: [],
      itemOverviews: [
        { type: 'Thread', lines: [{ name: 'Abyss Thread', chaos: 4.5 }] },
        { type: 'BaseType', lines: [{ name: 'Chain Belt', chaos: 5 }] },
      ],
    }
    const entries: PriceEntry[] = []
    processDenseResponse(resp as never, entries)
    expect(lookupPrice('Abyss Thread', 'Abyss Thread')?.ninjaCategory).toBe('threads')
    expect(lookupPrice('Chain Belt', 'Chain Belt')?.ninjaCategory).toBeUndefined()
  })

  it('prices ShrineBelt variants by sorted shrine explicit modifiers', () => {
    const resp = {
      currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 135 }] }],
      itemOverviews: [
        {
          type: 'ShrineBelt',
          lines: [
            { name: 'Screams of the Desiccated', variant: 'Echoing, Replenishing', chaos: 935900 },
            { name: 'Screams of the Desiccated', variant: 'Acceleration', chaos: 1000 },
          ],
        },
      ],
    }
    processDenseResponse(resp as never, [])

    expect(
      lookupPriceForItem({
        name: 'Screams of the Desiccated',
        baseType: 'Leather Belt',
        rarity: 'Unique',
        itemClass: 'Belts',
        explicits: [
          'Players have Replenishing Shrine Buff while affected by no Flasks',
          'Players have Echoing Shrine Buff while affected by no Flasks',
        ],
      })?.chaosValue,
    ).toBe(935900)
  })

  it('prices ForbiddenJewel variants by jewel name and allocated notable', () => {
    const resp = {
      currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 135 }] }],
      itemOverviews: [
        {
          type: 'ForbiddenJewel',
          lines: [
            { name: 'Profane Bloom', variant: 'Forbidden Flame, Profane Bloom', chaos: 42390 },
            { name: "Ngamahu, Flame's Advance", variant: "Forbidden Flesh, Ngamahu, Flame's Advance", chaos: 29700 },
          ],
        },
      ],
    }
    processDenseResponse(resp as never, [])

    expect(
      lookupPriceForItem({
        name: 'Forbidden Flame',
        baseType: 'Crimson Jewel',
        rarity: 'Unique',
        itemClass: 'Jewels',
        explicits: ['Allocates Profane Bloom if you have the matching modifier on Forbidden Flesh'],
      })?.chaosValue,
    ).toBe(42390)

    expect(
      lookupPriceForItem({
        name: 'Forbidden Flesh',
        baseType: 'Cobalt Jewel',
        rarity: 'Unique',
        itemClass: 'Jewels',
        explicits: ["Allocates Ngamahu, Flame's Advance if you have the matching modifier on Forbidden Flame"],
      })?.chaosValue,
    ).toBe(29700)
  })

  it('prices ImbuedGem variants by imbue support without colliding with regular SkillGem prices', () => {
    const resp = {
      currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 135 }] }],
      itemOverviews: [
        {
          // poe.ninja's live gem variants separate level and quality with "/".
          type: 'SkillGem',
          lines: [
            { name: 'Flame Surge', variant: '1', chaos: 1 },
            { name: 'Flame Surge', variant: '20/20', chaos: 15 },
            { name: 'Flame Surge', variant: '21/23c', chaos: 330 },
          ],
        },
        {
          // Listed after SkillGem, as in the live response.
          type: 'ImbuedGem',
          lines: [
            { name: 'Flame Surge', variant: 'Disempower', chaos: 1234689 },
            { name: 'Flame Surge', variant: 'Ice Bite', chaos: 26 },
          ],
        },
      ],
    }
    processDenseResponse(resp as never, [])

    expect(
      lookupPriceForItem({
        name: 'Flame Surge',
        baseType: 'Flame Surge',
        rarity: 'Gem',
        itemClass: 'Active Skill Gems',
        gemLevel: 20,
        quality: 20,
        imbues: ['Supported by Level 1 Disempower'],
      })?.chaosValue,
    ).toBe(1234689)

    expect(
      lookupPriceForItem({
        name: 'Flame Surge',
        baseType: 'Flame Surge',
        rarity: 'Gem',
        itemClass: 'Active Skill Gems',
        gemLevel: 20,
        quality: 20,
      })?.chaosValue,
    ).toBe(15)

    expect(
      lookupPriceForItem({
        name: 'Flame Surge',
        baseType: 'Flame Surge',
        rarity: 'Gem',
        itemClass: 'Active Skill Gems',
        gemLevel: 21,
        quality: 23,
        corrupted: true,
      })?.chaosValue,
    ).toBe(330)

    // The name-only fallback must never hold an imbued copy's price.
    expect(lookupPrice('Flame Surge', 'Flame Surge')?.chaosValue).not.toBe(26)
  })

  it('resolves a gem name to SkillGem even when ImbuedGem entries share it', () => {
    _setPriceEntriesForTests(
      [
        { name: 'Flame Surge', category: 'skill-gem', chaosValue: 15, ninjaType: 'SkillGem', variant: '20/20' },
        { name: 'Flame Surge', category: 'imbued-gem', chaosValue: 26, ninjaType: 'ImbuedGem', variant: 'Ice Bite' },
      ],
      Date.now(),
    )
    expect(getNinjaType('Flame Surge')).toBe('SkillGem')
  })
})

describe('Scrying Orb prices', () => {
  it('reads the ScryingOrb overview by bare area name, case-insensitively', () => {
    processDenseResponse(
      {
        currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 172 }] }],
        itemOverviews: [
          {
            type: 'ScryingOrb',
            lines: [
              { name: 'Necropolis', chaos: 1393 },
              { name: 'Dunes', chaos: 8 },
            ],
          },
        ],
      },
      [],
    )
    expect(lookupScryingOrbPrice('Necropolis')?.chaosValue).toBe(1393)
    expect(lookupScryingOrbPrice('dunes')?.chaosValue).toBe(8)
    expect(lookupScryingOrbPrice('Colonnade')).toBeUndefined()
  })

  it('keeps other overviews out of the scrying map', () => {
    processDenseResponse(
      {
        currencyOverviews: [],
        itemOverviews: [{ type: 'DivinationCard', lines: [{ name: 'Atoll', chaos: 3 }] }],
      },
      [],
    )
    expect(lookupScryingOrbPrice('Atoll')).toBeUndefined()
  })

  it('prices a Scrying Orb item by its bound area, and leaves an area-less one unpriced', () => {
    processDenseResponse(
      {
        currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 172 }] }],
        itemOverviews: [{ type: 'ScryingOrb', lines: [{ name: 'Sunken City', chaos: 5 }] }],
      },
      [],
    )
    const orb = (scryingArea?: string): Parameters<typeof lookupItemPrice>[0] => ({
      ...baseItem({
        name: 'Scrying Orb',
        baseType: 'Scrying Orb',
        rarity: 'Currency',
        itemClass: 'Stackable Currency',
      }),
      scryingArea,
    })
    expect(lookupItemPrice(orb('Sunken City'))?.chaosValue).toBe(5)
    expect(lookupPriceForItem(orb('Sunken City'))?.chaosValue).toBe(5)
    expect(lookupItemPrice(orb('Colonnade'))).toBeUndefined()
    expect(lookupItemPrice(orb())).toBeUndefined()
  })
})

describe('ninjaType capture', () => {
  it('records the dense overview type on each entry', () => {
    const entries: PriceEntry[] = []
    processDenseResponse(
      {
        currencyOverviews: [{ type: 'Currency', lines: [{ name: 'Divine Orb', chaos: 808 }] }],
        itemOverviews: [{ type: 'DivinationCard', lines: [{ name: 'The Doctor', chaos: 863.8 }] }],
      },
      entries,
    )
    expect(entries.find((e) => e.name === 'Divine Orb')?.ninjaType).toBe('Currency')
    expect(entries.find((e) => e.name === 'The Doctor')?.ninjaType).toBe('DivinationCard')
  })

  it('resolves a type by case-insensitive name', () => {
    _setPriceEntriesForTests(
      [{ name: "Omen of Death's Door", category: 'omens', chaosValue: 10, ninjaType: 'Omen' }],
      Date.now(),
    )
    expect(getNinjaType("omen of death's door")).toBe('Omen')
    expect(getNinjaType('Nonexistent Thing')).toBeUndefined()
  })
})
