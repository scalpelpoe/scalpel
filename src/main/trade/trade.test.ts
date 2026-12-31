import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Capture per-request state for the searchTrade assertions below. trade.ts imports
// electron's `net` at module scope, so the mock has to be installed before `./trade`
// is loaded. Tests that don't care about captured requests (e.g. buildGemTypeField)
// still work -- they just never call into a path that invokes net.request.
const capturedRequests: Array<{ url: string; method: string; body?: string; headers?: Record<string, string> }> = []

// Per-test override for the body the mocked net returns on a `/fetch/` request.
// Default (null) keeps the empty-result body so request-asserting tests are
// unaffected; response-parsing tests set this to feed a real fetch payload.
let mockFetchBody: string | null = null

// Same, for `/search/` requests -- error-body tests set this to a GGG rejection.
let mockSearchBody: string | null = null

// Bodies the mocked net returns on `/whisper` posts, in order; empty = `{"success":true}`.
let mockWhisperBodies: string[] = []

interface CapturedTradeFilterGroup {
  filters: Record<string, { min?: number; option?: string }>
}

interface CapturedTradeStatGroup {
  type: string
  filters?: Array<{ id: string; value?: Record<string, unknown> }>
  value?: { min?: number; max?: number }
}

interface CapturedTradeBody {
  query: {
    filters: {
      armour_filters: CapturedTradeFilterGroup
      equipment_filters: CapturedTradeFilterGroup
      socket_filters: CapturedTradeFilterGroup
      type_filters: CapturedTradeFilterGroup
      weapon_filters: CapturedTradeFilterGroup
      map_filters?: CapturedTradeFilterGroup
      misc_filters?: CapturedTradeFilterGroup
      trade_filters?: CapturedTradeFilterGroup
    }
    name?: string
    stats: Array<CapturedTradeStatGroup>
    type?: string
  }
}

function parseCapturedBody(req: { body?: string } | undefined): CapturedTradeBody {
  if (!req?.body) throw new Error('Expected captured request body')
  return JSON.parse(req.body) as CapturedTradeBody
}

vi.mock('electron', () => ({
  // overlay.ts (pulled in transitively via trade.ts -> icon-cache.ts) registers
  // an ipcMain listener at module scope, so the mock has to expose ipcMain even
  // though these tests never exercise it.
  ipcMain: { on: vi.fn(), handle: vi.fn(), removeListener: vi.fn() },
  // trade.ts reads `app.userAgentFallback` on every request so we set a UA
  // the way APT/EE2 do. Tests don't exercise the value, just need it to exist.
  // `on` covers the before-quit listener windowing/index.ts registers at module
  // scope (pulled in transitively via overlay.ts).
  // `isReady` is what diagnostics.ts gates on before touching userData; returning
  // false makes recordMainBreadcrumb a no-op instead of a crash on the error paths.
  app: { userAgentFallback: 'Scalpel-Test/1.0', on: vi.fn(), isReady: () => false },
  net: {
    request: vi.fn((opts: { url: string; method: string }) => {
      const entry = { url: opts.url, method: opts.method } as {
        url: string
        method: string
        body?: string
        headers?: Record<string, string>
      }
      capturedRequests.push(entry)
      let responseCb: ((resp: unknown) => void) | null = null
      return {
        on: (event: string, cb: unknown) => {
          if (event === 'response') responseCb = cb as typeof responseCb
        },
        setHeader: vi.fn((name: string, value: string) => {
          entry.headers = { ...entry.headers, [name]: value }
        }),
        write: vi.fn((body: string) => {
          entry.body = body
        }),
        end: vi.fn(() => {
          queueMicrotask(() => {
            if (!responseCb) return
            let dataCb: ((chunk: unknown) => void) | null = null
            let endCb: (() => void) | null = null
            responseCb({
              statusCode: 200,
              headers: {},
              on: (event: string, cb: unknown) => {
                if (event === 'data') dataCb = cb as typeof dataCb
                if (event === 'end') endCb = cb as typeof endCb
              },
            })
            const body = entry.url.endsWith('/whisper')
              ? (mockWhisperBodies.shift() ?? '{"success":true}')
              : mockSearchBody != null && entry.url.includes('/search/')
                ? mockSearchBody
                : mockFetchBody != null && entry.url.includes('/fetch/')
                  ? mockFetchBody
                  : '{"result":[],"total":0,"id":"q"}'
            ;(dataCb as ((chunk: unknown) => void) | null)?.(body)
            ;(endCb as (() => void) | null)?.()
          })
        }),
      }
    }),
  },
}))

// Skip the real stats fetch (would hang on the mocked net). Everything else from
// stat-matcher (ITEM_CLASS_TO_CATEGORY, etc.) comes through unchanged.
vi.mock('./stat-matcher', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>
  return { ...actual, ensureStatsLoaded: vi.fn().mockResolvedValue(undefined) }
})

import {
  buildGemTypeField,
  buildRegexStatGroups,
  fetchMoreListings,
  hasTradeLogin,
  getBulkExchangeId,
  isBulkExchangeItem,
  modEntryText,
  parseFetchedListings,
  searchTrade,
  searchMapsByRegex,
  searchTabletsByRegex,
  searchWaystonesByRegex,
  searchNeedsLogin,
  stripTradeTokens,
  _resetRateLimitsForTests,
  _resetListingActionsForTests,
  sendListingAction,
  setOnTradeLoginChange,
  setTradeAuthCookie,
  type FetchEntry,
  type StatFilter,
} from './trade'
import { parseItemText } from './clipboard'
import { TRANSFIGURED_GEM_DISC } from '@shared/data/trade/transfigured-gems'
import { setPoeVersion } from '../game-state'
import { getUniquesByBase, _setUniquesByBaseForTests } from './prices'
import { matchItemMods, _setStatEntriesForTests } from './stat-matcher'
import { _setIndexedEndgameKeysForTests } from './endgame-filter-support'

// Shared rare-body-armour fixture for the searchTrade describes below. The
// evasion/energyShield feed the defence-filter tests and are harmless to the
// pseudo tests (which pass no defence filters).
const bodyArmourItem = {
  name: '',
  baseType: "Falconer's Jacket",
  itemClass: 'Body Armours',
  rarity: 'Rare',
  evasion: 542,
  energyShield: 203,
}

describe('buildGemTypeField', () => {
  it('returns baseType as a plain string for a regular gem', () => {
    expect(buildGemTypeField('Fireball', false)).toBe('Fireball')
    expect(buildGemTypeField('Fireball', undefined)).toBe('Fireball')
  })

  it('returns discriminator form for a transfigured gem', () => {
    // Spark of Unpredictability is alt_y in TRANSFIGURED_GEM_DISC.
    expect(buildGemTypeField('Spark of Unpredictability', false)).toEqual({
      option: 'Spark',
      discriminator: 'alt_y',
    })
  })

  it('prepends "Vaal " to the option for a Vaal-corrupted transfigured gem', () => {
    // The case that originally prompted the fix: the trade site wants the
    // `option` to be the Vaal base skill, not the transfigured name.
    expect(buildGemTypeField('Spark of Unpredictability', true)).toEqual({
      option: 'Vaal Spark',
      discriminator: 'alt_y',
    })
  })

  it('prepends "Vaal " to baseType for a Vaal-corrupted non-transfigured gem', () => {
    expect(buildGemTypeField('Fireball', true)).toBe('Vaal Fireball')
  })

  it('does not double-prepend "Vaal " when baseType already starts with it', () => {
    expect(buildGemTypeField('Vaal Fireball', true)).toBe('Vaal Fireball')
  })

  // A base skill whose own name contains " of " makes the first " of " the wrong
  // split point -- "Wave of Conviction of Trarthus" is Wave of Conviction, not Wave.
  // The truncated option is rejected outright: "Discriminator did not match the
  // specified item base type" (#589).
  it.each([
    ['Wave of Conviction of Trarthus', 'Wave of Conviction', 'alt_y'],
    ['Eye of Winter of Finality', 'Eye of Winter', 'alt_x'],
    ['Eye of Winter of Transience', 'Eye of Winter', 'alt_y'],
    ['Orb of Storms of Squalls', 'Orb of Storms', 'alt_x'],
    ['Rain of Arrows of Artillery', 'Rain of Arrows', 'alt_x'],
    ['Rain of Arrows of Saturation', 'Rain of Arrows', 'alt_y'],
  ])('splits %s on the transfiguration suffix, not the first " of "', (baseType, option, discriminator) => {
    expect(buildGemTypeField(baseType, false)).toEqual({ option, discriminator })
  })

  // GGG renamed a handful of Vaal halves, so "Vaal " + base skill is a base type the
  // trade API does not know ("Vaal Purity of Fire"). The clipboard names a hybrid gem
  // by its non-Vaal half, which is what reaches buildGemTypeField (#589).
  it.each([
    ['Purity of Fire', 'Vaal Impurity of Fire'],
    ['Purity of Ice', 'Vaal Impurity of Ice'],
    ['Purity of Lightning', 'Vaal Impurity of Lightning'],
    ['Dominating Blow', 'Vaal Domination'],
  ])('resolves the renamed Vaal half of %s', (baseType, expected) => {
    expect(buildGemTypeField(baseType, true)).toBe(expected)
  })

  it('resolves the renamed Vaal half of a transfigured gem', () => {
    // Vaal Domination (Dominating Blow of Inspiring) on trade.
    expect(buildGemTypeField('Dominating Blow of Inspiring', true)).toEqual({
      option: 'Vaal Domination',
      discriminator: 'alt_x',
    })
  })

  it('knows the transfigured gems added after the map was last refreshed', () => {
    expect(buildGemTypeField('Reap of Butchery', false)).toEqual({ option: 'Reap', discriminator: 'alt_x' })
    expect(buildGemTypeField('Chain Hook of Angling', false)).toEqual({ option: 'Chain Hook', discriminator: 'alt_x' })
    expect(buildGemTypeField('Divine Blast of Radiance', false)).toEqual({
      option: 'Divine Blast',
      discriminator: 'alt_x',
    })
    expect(buildGemTypeField('Holy Hammers of Spirals', false)).toEqual({
      option: 'Holy Hammers',
      discriminator: 'alt_x',
    })
    expect(buildGemTypeField('Holy Sweep of Hammerfalls', false)).toEqual({
      option: 'Holy Sweep',
      discriminator: 'alt_x',
    })
  })

  // Generic guard for the truncation class above: whatever the map grows to, the
  // option has to be the whole base skill and the remainder a single suffix.
  it('derives a whole base skill for every transfigured gem in the map', () => {
    for (const name of Object.keys(TRANSFIGURED_GEM_DISC)) {
      const field = buildGemTypeField(name, false) as { option: string }
      expect(field.option, name).not.toBe('')
      expect(name.startsWith(`${field.option} of `), name).toBe(true)
      const suffix = name.slice(field.option.length + 4)
      expect(suffix.includes(' of '), name).toBe(false)
    }
  })
})

describe('stripTradeTokens', () => {
  it('replaces [key|display] with display', () => {
    expect(stripTradeTokens('30% reduced [Attributes|Attribute] Requirements')).toBe(
      '30% reduced Attribute Requirements',
    )
  })

  it('replaces [key] with key when no pipe', () => {
    expect(stripTradeTokens('+48 to [Spirit]')).toBe('+48 to Spirit')
  })

  it('handles multiple tokens in one line', () => {
    expect(stripTradeTokens('85% increased [Evasion] and [EnergyShield|Energy Shield]')).toBe(
      '85% increased Evasion and Energy Shield',
    )
  })

  it('leaves PoE1 strings unchanged (no brackets to match)', () => {
    expect(stripTradeTokens('+186 to maximum Life')).toBe('+186 to maximum Life')
  })
})

describe('modEntryText', () => {
  it('returns a plain string entry as-is (PoE1 / PoE2 implicit shape)', () => {
    expect(modEntryText('+34 to maximum Life')).toBe('+34 to maximum Life')
  })

  it('extracts description from the PoE2 object-shaped mod entry', () => {
    expect(modEntryText({ description: '10% increased [Armour|Armour]', hash: 'x', mods: [] })).toBe(
      '10% increased [Armour|Armour]',
    )
  })

  it('is null-safe', () => {
    expect(modEntryText(undefined)).toBe('')
  })
})

// Regression for the GGG trade2 change (2026-06) that broke every PoE2 price
// check with `t.replace is not a function`: explicit-family mods switched from
// string[] to objects carrying text in `description` plus inline tier/magnitude
// data (extended.mods.explicit no longer exists). The fixtures below are real
// shapes captured from /api/trade2/fetch.
describe('parseFetchedListings', () => {
  it('reads tokenized PoE2 gem levels for exact-level price comparisons', () => {
    const [listing] = parseFetchedListings([
      {
        id: 'skill',
        listing: { account: { name: 'seller' } },
        item: { baseType: 'Hollow Shell', properties: [{ name: '[Level]', values: [['20', 0]] }] },
      } as FetchEntry,
    ])
    expect(listing.itemData?.gemLevel).toBe(20)
  })

  it.each([
    ['PoE1', [{ name: 'Level', values: [['65', 0]] }], 65],
    ['PoE2 tagged', [{ name: '[Level]', values: [['65', 0]] }], 65],
    ['attribute-only', [{ name: '[Dexterity|Dex]', values: [['163', 1]] }], undefined],
    ['missing', undefined, undefined],
  ])('reads the level requirement from %s requirements', (_label, requirements, expected) => {
    const [listing] = parseFetchedListings([
      {
        id: 'req',
        listing: { account: { name: 'seller' } },
        item: { baseType: 'Steelmail Gauntlets', ilvl: 82, requirements },
      } as FetchEntry,
    ])
    expect(listing.itemData?.requiredLevel).toBe(expected)
  })

  const baseListing: FetchEntry['listing'] = {
    price: { amount: 5, currency: 'exalted' },
    account: { name: 'Tester', lastCharacterName: 'Hero', online: { status: 'online' } },
    indexed: '2026-06-18T00:00:00Z',
    whisper: '@Hero hi',
  }

  it('keeps each veiled mod slot so the preview can show a Veiled Mod line (#693)', () => {
    // Shape from a live 3.30 Paradoxica fetch: description is the slot, not mod text.
    const veiled = (description: string, hash: string, name: string) => ({
      description,
      domain: 'veiled',
      hash,
      mods: [{ name, tier: description.startsWith('P') ? 'P14' : 'S8', magnitudes: null }],
    })
    const [listing] = parseFetchedListings([
      {
        id: 'v1',
        listing: baseListing,
        item: {
          name: 'Paradoxica',
          baseType: 'Vaal Rapier',
          frameType: 3,
          explicitMods: ['Attacks with this Weapon deal Double Damage'],
          veiledMods: [
            veiled('Prefix04', 'stat.veiled.mod_65000', 'Veiled'),
            veiled('Suffix04', 'stat.veiled.mod_63099', 'of the Veil'),
          ],
        },
      } as unknown as FetchEntry,
    ])
    expect(listing.itemData?.veiledSlots).toEqual(['prefix', 'suffix'])
    expect(listing.itemData?.explicitMods).toEqual(['Attacks with this Weapon deal Double Damage'])
  })

  it('gives each granted skill its support sockets', () => {
    const skill = (text: string) => ({ name: 'Grants Skill', values: [[text, 25]], icon: 'i.png' })
    const [listing] = parseFetchedListings([
      {
        id: 'g1',
        listing: baseListing,
        item: {
          grantedSkills: [skill('Spear Throw'), skill('Level 16 [ChaoticSurge|Chaotic Surge]')],
          socketedItems: [
            { typeLine: 'Greater Iron Rune', frameTypeId: 'Currency', socket: 0 },
            { typeLine: 'Spear Throw', frameTypeId: 'Gem' },
            { typeLine: 'Chaotic Surge', frameTypeId: 'Gem', gemSockets: ['W', 'W', 'W', 'W'] },
          ],
        },
      } as unknown as FetchEntry,
    ])
    expect(listing.itemData?.grantedSkills).toEqual([
      { text: 'Spear Throw', icon: 'i.png', sockets: undefined },
      { text: 'Level 16 Chaotic Surge', icon: 'i.png', sockets: 4 },
    ])
  })

  it('attaches each PoE2 rune to the socket it sits in', () => {
    const rune = {
      typeLine: 'Perfect Iron Rune',
      icon: 'icon.png',
      socketedIcon: 'socketed.png',
      socket: 1,
      explicitMods: [{ description: 'Armour: 20% increased [Armour|Armour]' }],
      bondedMods: ['[ShamanOnlyMods|Bonded]:', '+20 to maximum Life'],
    }
    const entry = {
      id: 'r1',
      listing: baseListing,
      item: {
        sockets: [
          { group: 0, type: 'rune' },
          { group: 1, type: 'rune' },
          { group: 2, type: 'gem' },
        ],
        socketedItems: [rune, { typeLine: 'Spear Throw' }, { typeLine: 'Some Gem', socket: 2 }],
      },
    } as unknown as FetchEntry
    const before = structuredClone(entry)

    const [listing] = parseFetchedListings([entry])

    expect(listing.itemData?.sockets).toEqual([
      { group: 0, type: 'rune' },
      {
        group: 1,
        type: 'rune',
        rune: {
          name: 'Perfect Iron Rune',
          icon: 'icon.png',
          socketedIcon: 'socketed.png',
          mods: ['Armour: 20% increased Armour'],
          bondedMods: ['Bonded:', '+20 to maximum Life'],
        },
      },
      { group: 2, type: 'gem' },
    ])
    expect(entry).toEqual(before)
  })

  it('parses PoE2 object-shaped explicit mods without throwing, extracting text + inline tiers', () => {
    const entry: FetchEntry = {
      id: 'a1',
      listing: baseListing,
      item: {
        name: 'Sanguine Wide Belt of the Seal',
        baseType: 'Wide Belt',
        typeLine: 'Wide Belt',
        frameType: 1,
        explicitMods: [
          {
            description: '+34 to maximum Life',
            hash: 'stat.explicit.stat_3299347043',
            mods: [{ name: 'Sanguine', tier: 'P8', level: 16, magnitudes: [{ min: '30', max: '39' }] }],
          },
          {
            description: '10% increased [Armour|Armour]',
            hash: 'stat.explicit.stat_1062208444',
            mods: [{ name: "Oyster's", tier: 'P6', level: 8, magnitudes: [{ min: '8', max: '12' }] }],
          },
        ],
        implicitMods: ['Has 1 [Charm] Slot'],
        // extended.mods.explicit is absent in the new shape; only implicit remains.
        extended: {
          mods: { implicit: [] },
          hashes: { explicit: [], implicit: [] },
        },
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    // Text is extracted from `description` and tokens stripped.
    expect(data.explicitMods).toContain('+34 to maximum Life')
    expect(data.explicitMods).toContain('10% increased Armour')
    expect(data.implicitMods).toEqual(['Has 1 Charm Slot'])
    expect(data.modStatIds?.explicit['10% increased Armour']).toBe('explicit.stat_1062208444')
    // Tier/range data is read from the inline `mods` array, keyed by stripped text.
    expect(data.modTiers?.['+34 to maximum Life']).toEqual({ tier: 'P8', name: 'Sanguine', ranges: '30-39' })
    expect(data.modTiers?.['10% increased Armour']).toEqual({ tier: 'P6', name: "Oyster's", ranges: '8-12' })
  })

  it('maps PoE2 socketed rune mods into itemData.runeMods (separate from enchants)', () => {
    const entry: FetchEntry = {
      id: 'rune1',
      listing: baseListing,
      item: {
        name: 'Goldrim',
        baseType: 'Felt Cap',
        typeLine: 'Felt Cap',
        frameType: 3,
        runeMods: ['+18% to Fire Resistance'],
      },
    }
    const [listing] = parseFetchedListings([entry])
    expect(listing.itemData?.runeMods).toEqual(['+18% to Fire Resistance'])
  })

  it('still parses the legacy PoE1 string shape via extended.mods/hashes', () => {
    const entry: FetchEntry = {
      id: 'b2',
      listing: baseListing,
      item: {
        name: 'Crest of Perandus',
        baseType: 'Pine Buckler',
        typeLine: 'Pine Buckler',
        frameType: 3,
        explicitMods: ['+76 to maximum Life'],
        extended: {
          mods: {
            explicit: [{ name: 'Hale', tier: 'P2', level: 50, magnitudes: [{ hash: 's', min: '70', max: '79' }] }],
          },
          hashes: { explicit: [['explicit.stat_3299347043', [0]]] },
        },
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.explicitMods).toEqual(['+76 to maximum Life'])
    expect(data.modStatIds?.explicit['+76 to maximum Life']).toBe('explicit.stat_3299347043')
    expect(data.modTiers?.['+76 to maximum Life']).toEqual({ tier: 'P2', name: 'Hale', ranges: '70-79' })
  })

  it('handles PoE2 unique mods whose inline objects carry no tier/name (only magnitudes)', () => {
    // Real shape from /api/trade2/fetch for a unique (Atziri's Disdain): the
    // inline mod object has just `magnitudes` -- no `tier`, no `name`. Reading
    // `.startsWith` on the missing tier was the `Cannot read properties of
    // undefined (reading 'startsWith')` crash.
    const entry: FetchEntry = {
      id: 'u4',
      listing: baseListing,
      item: {
        name: "Atziri's Disdain",
        baseType: 'Gold Circlet',
        typeLine: 'Gold Circlet',
        frameType: 3,
        explicitMods: [
          { description: '+86 to maximum Mana', mods: [{ magnitudes: [{ min: '60', max: '100' }] }] },
          {
            description: '15% increased [ItemRarity|Rarity of Items] found',
            mods: [{ magnitudes: [{ min: '10', max: '20' }] }],
          },
        ],
        extended: { mods: {}, hashes: { explicit: [] } },
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.explicitMods).toContain('+86 to maximum Mana')
    // tier/name normalized to '' (never undefined) so the renderer's `.startsWith` is safe.
    expect(data.modTiers?.['+86 to maximum Mana']).toEqual({ tier: '', name: '', ranges: '60-100' })
    expect(data.modTiers?.['15% increased Rarity of Items found']).toEqual({ tier: '', name: '', ranges: '10-20' })
  })

  it('drops null fetch entries without NPE', () => {
    const entry: FetchEntry = { id: 'c3', listing: baseListing, item: { name: 'X', frameType: 0 } }
    const out = parseFetchedListings([null as unknown as FetchEntry, entry].filter(Boolean) as FetchEntry[])
    expect(out).toHaveLength(1)
  })

  it('extracts a chart zone from its unnamed type-105 property without disturbing named lookups', () => {
    // Charts carry their zone as an UNNAMED property (name: '') tagged with GGG's
    // type code 105 -- there's no name to match on. Area Level sits alongside it
    // as a normal named property, so this also proves the unnamed lookup doesn't
    // clobber the named one.
    const entry: FetchEntry = {
      id: 'd5',
      listing: baseListing,
      item: {
        name: '',
        baseType: 'Coral Forest Chart',
        typeLine: 'Freezing Coral Forest Chart of Impedance',
        frameType: 1,
        properties: [
          { name: '', values: [['Sea Pillars', 30]], type: 105 },
          { name: 'Area Level', values: [['53', 0]] },
        ],
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.chartZone).toBe('Sea Pillars')
    expect(data.areaLevel).toBe(53)
  })

  it('extracts Memory Strands from gear dropped inside a Memory (#546)', () => {
    // Real shape from /api/trade/fetch for a memory-stranded Sapphire Ring
    // (league Allflame). The item also carries a top-level `memoryItem: true`
    // flag, which we don't need -- the strand count is what matters.
    const entry: FetchEntry = {
      id: 'f7',
      listing: baseListing,
      item: {
        name: '',
        baseType: 'Sapphire Ring',
        typeLine: 'Sapphire Ring',
        frameType: 0,
        properties: [{ name: 'Memory Strands', values: [['26', 0]], type: 99 }],
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.memoryStrands).toBe(26)
  })

  it('extracts Allflame intangibility, whose property name ships in raw tag form (#588)', () => {
    // Real shape from /api/trade/fetch: GGG has not localised this one yet, so the
    // name arrives as "[Intangibility|Intangibility]" -- type 110 is what to match on.
    const entry: FetchEntry = {
      id: 'f8',
      listing: baseListing,
      item: {
        name: 'Oblivion Grip',
        baseType: 'Manifold Ring',
        typeLine: 'Manifold Ring',
        frameType: 2,
        properties: [{ name: '[Intangibility|Intangibility]', values: [['67%', 0]], type: 110 }],
      },
    }

    const [listing] = parseFetchedListings([entry])
    expect(listing.itemData!.intangibility).toBe(67)
  })

  it('carries a Mercenary Warrant kit onto the listing, supports and tiers intact', () => {
    // Real shape from /api/trade/fetch: `mercenarySkills`, each with an icon and
    // the supports linked to it. An aura ships with no `supports` array at all.
    const entry: FetchEntry = {
      id: 'w1',
      listing: baseListing,
      item: {
        name: '',
        baseType: 'Mercenary Warrant',
        typeLine: 'Mercenary Warrant',
        frameType: 0,
        mercenarySkills: [
          {
            name: 'Bladefall',
            icon: 'https://web.poecdn.com/bladefall.png',
            supports: [
              { name: 'Brutality', tier: 2 },
              { name: 'Greater Faster Casting', tier: 3 },
            ],
          },
          { name: 'Grace', icon: 'https://web.poecdn.com/grace.png' },
        ],
      },
    }

    const [listing] = parseFetchedListings([entry])

    expect(listing.itemData!.mercenarySkills).toEqual([
      {
        name: 'Bladefall',
        icon: 'https://web.poecdn.com/bladefall.png',
        supports: [
          { name: 'Brutality', tier: 2 },
          { name: 'Greater Faster Casting', tier: 3 },
        ],
      },
      { name: 'Grace', icon: 'https://web.poecdn.com/grace.png', supports: [] },
    ])
  })

  it('leaves memoryStrands undefined for an item without the property', () => {
    const entry: FetchEntry = {
      id: 'f8',
      listing: baseListing,
      item: {
        name: '',
        baseType: 'Sapphire Ring',
        typeLine: 'Sapphire Ring',
        frameType: 0,
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.memoryStrands).toBeUndefined()
  })

  // GGG changed the trade fetch response again (2026-07): the dedicated
  // fracturedMods/craftedMods/desecratedMods/mutatedMods arrays are gone and every
  // entry is folded into explicitMods, tagged via flags/domain. #512.
  it("splits GGG's folded explicitMods into fractured/crafted buckets (#512)", () => {
    const entry: FetchEntry = {
      id: 'e6',
      listing: baseListing,
      item: {
        name: 'Fated End',
        baseType: 'Leather Belt',
        typeLine: 'Leather Belt',
        frameType: 2,
        explicitMods: [
          {
            description: '+50 to maximum Life',
            domain: 'explicit',
            mods: [{ name: 'Foo', tier: 'P1', magnitudes: [{ min: '45', max: '55' }] }],
          },
          {
            description: '+20 to maximum Mana',
            domain: 'explicit',
            mods: [{ name: 'Bar', tier: 'S1', magnitudes: [{ min: '15', max: '25' }] }],
          },
          {
            description: '+28 to Intelligence',
            flags: { crafted: true },
            domain: 'crafted',
            mods: [{ name: 'of Craft', tier: 'R3', level: 40, magnitudes: [{ min: '26', max: '30' }] }],
          },
          {
            description: '+26% to Chaos Resistance',
            flags: { fractured: true },
            domain: 'fractured',
            mods: [{ name: 'of Exile', tier: 'S2', level: 65, magnitudes: [{ min: '26', max: '30' }] }],
          },
        ],
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.fracturedMods).toEqual(['+26% to Chaos Resistance'])
    expect(data.craftedMods).toEqual(['+28 to Intelligence'])
    expect(data.explicitMods).toEqual([
      '+26% to Chaos Resistance',
      '+50 to maximum Life',
      '+20 to maximum Mana',
      '+28 to Intelligence',
    ])
    expect(data.modTiers?.['+26% to Chaos Resistance']).toEqual({ tier: 'S2', name: 'of Exile', ranges: '26-30' })
  })

  it('classifies foulborn by flags.mutated even though its domain stays explicit (#512)', () => {
    const entry: FetchEntry = {
      id: 'e7',
      listing: baseListing,
      item: {
        name: 'Mutated Wraps',
        baseType: 'Wool Gloves',
        typeLine: 'Wool Gloves',
        frameType: 2,
        explicitMods: [
          { description: '+10 to Strength', domain: 'explicit' },
          { description: '+127 to maximum Mana', domain: 'explicit', flags: { mutated: true } },
        ],
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.foulbornMods).toEqual(['+127 to maximum Mana'])
    expect(data.foulbornMods).not.toContain('+10 to Strength')
  })

  it('still reads the legacy dedicated fracturedMods array', () => {
    const entry: FetchEntry = {
      id: 'e8',
      listing: baseListing,
      item: {
        name: 'Old Buckler',
        baseType: 'Pine Buckler',
        typeLine: 'Pine Buckler',
        frameType: 2,
        explicitMods: ['+50 to maximum Life'],
        fracturedMods: ['+26% to Chaos Resistance'],
      },
    }

    const [listing] = parseFetchedListings([entry])
    const data = listing.itemData!
    expect(data.fracturedMods).toEqual(['+26% to Chaos Resistance'])
    expect(data.explicitMods).toContain('+26% to Chaos Resistance')
    expect(data.explicitMods).toContain('+50 to maximum Life')
  })
})

// "Load more" serves price checks and regex map searches. A price check's later pages use
// parseFetchedListings like its first; map searches (`mapSearch`) have their own, leaner mapper.
describe('fetchMoreListings', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    mockFetchBody = null
    // The proactive rate limiter's seed buckets live across the test module, so a
    // test that fires a request leaves a used slot behind for the next one.
    _resetRateLimitsForTests()
  })

  it('maps a price check like its first page, granted skills and all', async () => {
    const entry = {
      id: 'p0',
      listing: { account: { name: 'A' }, price: { amount: 60, currency: 'divine' } },
      item: {
        name: 'Gloomform',
        baseType: 'Waxed Jacket',
        frameType: 3,
        properties: [{ name: '[Quality]', values: [['+20%', 1]], type: 6 }],
        grantedSkills: [{ name: 'Grants Skill', values: [['Level 20 Shadow Illusion', 25]], icon: 'i.png' }],
        socketedItems: [{ typeLine: 'Shadow Illusion', frameTypeId: 'Gem', gemSockets: ['W', 'W', 'W', 'W'] }],
        explicitMods: [
          {
            description: '+75 to maximum Life',
            hash: 'stat.explicit.stat_3299347043',
            mods: [{ name: 'Sanguine', tier: 'P8', magnitudes: [{ min: '70', max: '84' }] }],
          },
        ],
        extended: { ev: 168, es: 79 },
      },
    }
    mockFetchBody = JSON.stringify({ result: [entry] })

    const { listings } = await fetchMoreListings('query-id', ['p0'])
    expect(listings).toEqual(parseFetchedListings([entry as unknown as FetchEntry]))
    expect(listings[0].itemData?.grantedSkills).toEqual([
      { text: 'Level 20 Shadow Illusion', icon: 'i.png', sockets: 4 },
    ])
  })

  it('maps PoE2 object-shaped mods without throwing', async () => {
    mockFetchBody = JSON.stringify({
      result: [
        {
          id: 'p1',
          listing: { account: { name: 'A' }, price: { amount: 1, currency: 'exalted' } },
          item: {
            name: '',
            typeLine: 'Glaciated Wide Belt',
            baseType: 'Wide Belt',
            frameType: 1,
            properties: [{ name: '[Quality]', values: [['+20%', 1]] }],
            runeMods: [
              { description: '+18% to [Fire] Resistance', domain: 'rune' },
              { description: '[ShamanOnlyMods|Bonded]: +20 to maximum [Life]', domain: 'rune' },
            ],
            implicitMods: ['Has 1 [Charm] Slot'],
            explicitMods: [
              {
                description: '+34 to maximum [Life|Life]',
                hash: 'stat.explicit.stat_3299347043',
                mods: [{ name: 'Sanguine', tier: 'P8' }],
              },
            ],
          },
        },
      ],
    })

    const { listings } = await fetchMoreListings('query-id', ['p1'], true)
    expect(listings).toHaveLength(1)
    expect(listings[0].itemData?.explicitMods).toEqual(['+34 to maximum Life'])
    expect(listings[0].itemData?.modStatIds?.explicit['+34 to maximum Life']).toBe('explicit.stat_3299347043')
    expect(listings[0].itemData?.mapProperties).toEqual([{ name: 'Quality', value: '+20%' }])
    expect(listings[0].itemData?.runeMods).toEqual(['+18% to Fire Resistance', 'Bonded: +20 to maximum Life'])
    expect(listings[0].itemData?.implicitMods).toEqual(['Has 1 Charm Slot'])
  })

  it('splits folded mod categories for map searches too (#512)', async () => {
    mockFetchBody = JSON.stringify({
      result: [
        {
          id: 'p2',
          listing: { account: { name: 'A' }, price: { amount: 1, currency: 'exalted' } },
          item: {
            name: '',
            typeLine: 'Fractured Wide Belt',
            baseType: 'Wide Belt',
            frameType: 1,
            explicitMods: [
              { description: '+34 to maximum Life', domain: 'explicit' },
              {
                description: '+26% to Chaos Resistance',
                hash: 'stat.explicit.stat_chaos',
                domain: 'fractured',
                flags: { fractured: true },
              },
            ],
          },
        },
      ],
    })

    const { listings } = await fetchMoreListings('query-id', ['p2'], true)
    expect(listings).toHaveLength(1)
    expect(listings[0].itemData?.fracturedMods).toEqual(['+26% to Chaos Resistance'])
    expect(listings[0].itemData?.modStatIds?.fractured['+26% to Chaos Resistance']).toBe('explicit.stat_chaos')
    expect(listings[0].itemData?.explicitMods).toEqual(['+34 to maximum Life', '+26% to Chaos Resistance'])
  })

  it.each([
    false,
    true,
  ])('keeps sockets and their runes past the first page (#725), map search: %s', async (mapSearch) => {
    mockFetchBody = JSON.stringify({
      result: [
        {
          id: 'p3',
          listing: { account: { name: 'A' }, price: { amount: 1, currency: 'exalted' } },
          item: {
            typeLine: 'Vile Robe',
            baseType: 'Vile Robe',
            frameType: 2,
            sockets: [
              { group: 0, type: 'rune' },
              { group: 1, type: 'rune' },
            ],
            socketedItems: [{ typeLine: 'Perfect Iron Rune', socket: 1 }],
          },
        },
      ],
    })

    const { listings } = await fetchMoreListings('query-id', ['p3'], mapSearch)
    expect(listings[0].itemData?.sockets?.map((s) => s.rune?.name)).toEqual([undefined, 'Perfect Iron Rune'])
  })
})

// Catches the exact regression that broke PoE2 search on first ship: PoE1 used
// `armour_filters` / `weapon_filters` but the PoE2 API returns 400 "Unknown filter
// group" and demands everything under `equipment_filters`. Anyone who edits
// TRADE_DIALECTS or the defence/weapon filter branches has this test as a guard.
describe('searchTrade filter-group dispatch', () => {
  const defenceFilters: StatFilter[] = [
    {
      id: 'defence.evasion',
      text: '',
      type: 'defence',
      enabled: true,
      value: 542,
      min: 487,
      max: null,
    },
    {
      id: 'defence.energy_shield',
      text: '',
      type: 'defence',
      enabled: true,
      value: 203,
      min: 182,
      max: null,
    },
  ]

  beforeEach(() => {
    capturedRequests.length = 0
    // The proactive rate limiter's seed buckets live across the test module,
    // so a test that fires a request leaves a used slot behind for the next
    // one. Reset them each case or the second test hits the 5-second window
    // wait and fails the default 5s vitest timeout.
    _resetRateLimitsForTests()
  })

  it('PoE1 rare body armour uses armour_filters, never equipment_filters', async () => {
    setPoeVersion(1)
    await searchTrade('Mirage', bodyArmourItem, defenceFilters, {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    expect(req?.url).toContain('/api/trade/search/')
    const body = parseCapturedBody(req)
    expect(body.query.filters.armour_filters).toBeDefined()
    expect(body.query.filters.armour_filters.filters.ev.min).toBe(487)
    expect(body.query.filters.equipment_filters).toBeUndefined()
  })

  it('PoE1 maps the base percentile chip into armour_filters', async () => {
    setPoeVersion(1)
    const percentileFilter: StatFilter[] = [
      {
        id: 'defence.base_percentile',
        text: '',
        type: 'defence',
        enabled: true,
        value: 100,
        min: 100,
        max: null,
      },
    ]
    await searchTrade('Mirage', bodyArmourItem, percentileFilter, {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.armour_filters.filters.base_defence_percentile).toEqual({ min: 100 })
    expect(body.query.filters.equipment_filters).toBeUndefined()
  })

  it('PoE2 rare body armour uses equipment_filters, never armour_filters or weapon_filters', async () => {
    setPoeVersion(2)
    await searchTrade('Fate of the Vaal', bodyArmourItem, defenceFilters, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    expect(req?.url).toContain('/api/trade2/search/')
    // Realm segment belongs in the browser URL only, not the API URL (per EE2).
    expect(req?.url).not.toContain('/poe2/')
    const body = parseCapturedBody(req)
    expect(body.query.filters.equipment_filters).toBeDefined()
    expect(body.query.filters.equipment_filters.filters.ev.min).toBe(487)
    expect(body.query.filters.equipment_filters.filters.es.min).toBe(182)
    expect(body.query.filters.armour_filters).toBeUndefined()
    expect(body.query.filters.weapon_filters).toBeUndefined()
  })

  it('Large Cluster Jewel routes to jewel.cluster category (not generic jewel)', async () => {
    setPoeVersion(1)
    const clusterItem = {
      name: '',
      baseType: 'Large Cluster Jewel',
      itemClass: 'Jewels',
      rarity: 'Rare',
    }
    await searchTrade('Mirage', clusterItem, [], { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'jewel.cluster' })
  })

  it('PoE2 rare Quarterstaff routes to weapon.warstaff category, not a base-type-only search', async () => {
    setPoeVersion(2)
    // The in-game clipboard reports "Item Class: Quarterstaves"; the trade
    // category id is still weapon.warstaff. Before the fix the class name was
    // keyed as "Warstaves", so the lookup missed and the query fell back to
    // query.type = baseType, restricting results to the same base.
    const quarterstaff = {
      name: '',
      baseType: 'Slicing Quarterstaff',
      itemClass: 'Quarterstaves',
      rarity: 'Rare',
    }
    await searchTrade('Fate of the Vaal', quarterstaff, [], {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'weapon.warstaff' })
    expect(body.query.type).toBeUndefined()
  })

  it('PoE2 Relic routes to sanctum.relic category and sends sanctum stat filters', async () => {
    setPoeVersion(2)
    const relic = {
      name: '',
      baseType: 'Urn Relic',
      itemClass: 'Relics',
      rarity: 'Magic',
    }
    const relicStats: StatFilter[] = [
      {
        id: 'sanctum.stat_1583320325',
        text: '10% increased Honour restored',
        type: 'sanctum',
        enabled: true,
        value: 10,
        min: 9,
        max: null,
      },
    ]
    await searchTrade('Fate of the Vaal', relic, relicStats, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'sanctum.relic' })
    expect(body.query.type).toBeUndefined()
    const andGroup = body.query.stats.find((g) => g.type === 'and')
    expect(andGroup).toBeDefined()
    expect(andGroup?.filters?.map((f) => f.id)).toContain('sanctum.stat_1583320325')
  })

  it('PoE2 Tablet routes to map.tablet category, not a base-type-only search', async () => {
    setPoeVersion(2)
    const tablet = {
      name: '',
      baseType: 'Overseer Tablet',
      itemClass: 'Tablet',
      rarity: 'Magic',
    }
    await searchTrade('Fate of the Vaal', tablet, [], {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'map.tablet' })
    expect(body.query.type).toBeUndefined()
  })

  it('PoE2 Waystone routes to map.waystone category with an enabled tier map_filter', async () => {
    setPoeVersion(2)
    const waystone = {
      name: '',
      baseType: 'Waystone (Tier 15)',
      itemClass: 'Waystones',
      rarity: 'Rare',
    }
    const waystoneFilters: StatFilter[] = [
      { id: 'map.map_tier', text: 'Tier: 15', type: 'map', enabled: true, value: 15, min: 15, max: 15 },
      { id: 'map.map_iir', text: 'Rarity: 60', type: 'map', enabled: false, value: 60, min: 54, max: null },
    ]
    await searchTrade('Fate of the Vaal', waystone, waystoneFilters, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'map.waystone' })
    expect(body.query.type).toBeUndefined()
    // Enabled tier lands in map_filters; disabled rarity does not.
    const mapFilters = (body.query.filters as Record<string, { filters: Record<string, unknown> }>).map_filters
    expect(mapFilters.filters.map_tier).toEqual({ min: 15, max: 15 })
    expect(mapFilters.filters.map_iir).toBeUndefined()
  })

  it('unique captured beast searches by type only (no name field)', async () => {
    setPoeVersion(1)
    // Beasts arrive from clipboard with rarity Unique, itemClass Stackable Currency,
    // and name == baseType (no separate base-type line in the clipboard text). The
    // trade API's beast listings have an empty name field, so adding query.name
    // AND-filters every result out -- match APT and search by type only.
    const beast = {
      name: 'Craiceann, First of the Deep',
      baseType: 'Craiceann, First of the Deep',
      itemClass: 'Stackable Currency',
      rarity: 'Unique',
    }
    await searchTrade('Mirage', beast, [], { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.type).toBe('Craiceann, First of the Deep')
    expect(body.query.name).toBeUndefined()
  })

  it('unidentified unique searches by type + rarity:unique, not by name', async () => {
    setPoeVersion(2)
    // An unidentified unique has no name line in the clipboard, so the parser sets
    // name == baseType. Sending that as query.name searches for a unique literally
    // named "Heavy Belt" (no such unique) -> 0 results. Search by base + rarity unique.
    const unidUnique = {
      name: 'Heavy Belt',
      baseType: 'Heavy Belt',
      itemClass: 'Belts',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
    ]
    await searchTrade('Fate of the Vaal', unidUnique, filters, { tradeStatus: 'any' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.name).toBeUndefined()
    expect(body.query.type).toBe('Heavy Belt')
    expect(body.query.filters.type_filters.filters.rarity).toEqual({ option: 'unique' })
  })

  it('unidentified unique with a known name (clicked from the uniques list) searches by name', async () => {
    setPoeVersion(2)
    // Clicking a specific unique in the UniquesForBase list builds an unidentified
    // synthetic whose name is the real unique name (name != baseType). The unid chip
    // is on, but we DO know which unique it is, so the search must filter by name --
    // not fall back to the base + rarity:unique catch-all.
    const clickedUnique = {
      name: 'Gifts from Above',
      baseType: 'Prismatic Ring',
      itemClass: 'Rings',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
    ]
    await searchTrade('Runes of Aldur', clickedUnique, filters, { tradeStatus: 'any' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.name).toBe('Gifts from Above')
    expect(body.query.type).toBe('Prismatic Ring')
    expect(body.query.filters?.type_filters?.filters?.rarity).toBeUndefined()
  })

  it('vestigial unique sends the stripped name/type and misc_filters.vestigial (#533)', async () => {
    setPoeVersion(1)
    const vestigialUnique = {
      name: 'Tabula Rasa',
      baseType: 'Simple Robe',
      itemClass: 'Body Armours',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      {
        id: 'misc.vestigial',
        text: 'Vestigial',
        type: 'misc',
        enabled: false,
        chipState: 'yes',
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Allflame', vestigialUnique, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.name).toBe('Tabula Rasa')
    expect(body.query.type).toBe('Simple Robe')
    expect(body.query.filters.misc_filters?.filters.vestigial).toEqual({ option: 'true' })
  })

  it('an enabled intangibility row sends misc_filters.intangibility as a bare max (#588)', async () => {
    setPoeVersion(1)
    const craftedRing = { name: '', baseType: 'Diamond Ring', itemClass: 'Rings', rarity: 'Rare' }
    const filters: StatFilter[] = [
      { id: 'misc.intangibility', text: 'Intangibility', type: 'gem', enabled: true, value: 12, min: null, max: 12 },
    ]
    await searchTrade('Allflame', craftedRing, filters, { tradeStatus: 'any' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    // No min: listings that never got Allflame-crafted carry no Intangibility property
    // at all, and a min would drop those -- they are the best comps, not the worst.
    expect(body.query.filters.misc_filters?.filters.intangibility).toEqual({ max: 12 })
  })

  it('leaves intangibility out of the query while the row is off', async () => {
    setPoeVersion(1)
    const craftedRing = { name: '', baseType: 'Diamond Ring', itemClass: 'Rings', rarity: 'Rare' }
    const filters: StatFilter[] = [
      { id: 'misc.intangibility', text: 'Intangibility', type: 'gem', enabled: false, value: 12, min: null, max: 12 },
    ]
    await searchTrade('Allflame', craftedRing, filters, { tradeStatus: 'any' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.filters.misc_filters?.filters.intangibility).toBeUndefined()
  })

  it('flipping the vestigial chip to "no" sends misc_filters.vestigial with option false', async () => {
    setPoeVersion(1)
    const vestigialUnique = {
      name: 'Tabula Rasa',
      baseType: 'Simple Robe',
      itemClass: 'Body Armours',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      {
        id: 'misc.vestigial',
        text: 'Vestigial',
        type: 'misc',
        enabled: false,
        chipState: 'no',
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Allflame', vestigialUnique, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.misc_filters?.filters.vestigial).toEqual({ option: 'false' })
  })

  it('foulborn chipState "no" sends misc_filters.mutated:false and the bare query.name (#532)', async () => {
    setPoeVersion(1)
    const foulbornUnique = {
      name: 'Foulborn Headhunter',
      baseType: 'Leather Belt',
      itemClass: 'Belts',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      {
        id: 'misc.foulborn',
        text: 'Foulborn',
        type: 'misc',
        enabled: false,
        chipState: 'no',
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Allflame', foulbornUnique, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.name).toBe('Headhunter')
    expect(body.query.filters.misc_filters?.filters.mutated).toEqual({ option: 'false' })
  })

  it('foulborn chipState "yes" sends misc_filters.mutated:true (#532)', async () => {
    setPoeVersion(1)
    const foulbornUnique = {
      name: 'Foulborn Headhunter',
      baseType: 'Leather Belt',
      itemClass: 'Belts',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      {
        id: 'misc.foulborn',
        text: 'Foulborn',
        type: 'misc',
        enabled: false,
        chipState: 'yes',
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Allflame', foulbornUnique, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.name).toBe('Headhunter')
    expect(body.query.filters.misc_filters?.filters.mutated).toEqual({ option: 'true' })
  })

  it.each([
    ['yes', 'true'],
    ['no', 'false'],
  ] as const)('sanctified chipState "%s" sends misc_filters.sanctified:%s on a PoE2 rare (#597)', async (chipState, option) => {
    setPoeVersion(2)
    const sanctifiedRare = {
      name: 'Storm Caller',
      baseType: 'Sapphire Ring',
      itemClass: 'Rings',
      rarity: 'Rare',
    }
    const filters: StatFilter[] = [
      {
        id: 'misc.sanctified',
        text: 'Sanctified',
        type: 'misc',
        enabled: false,
        chipState,
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Runes of Aldur', sanctifiedRare, filters, {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.misc_filters?.filters.sanctified).toEqual({ option })
  })

  it.each([
    ['yes', 'true'],
    ['no', 'false'],
  ] as const)('twice-corrupted chipState "%s" sends misc_filters.twice_corrupted:%s (#694)', async (chipState, option) => {
    setPoeVersion(1)
    const unique = { name: 'Mageblood', baseType: 'Heavy Belt', itemClass: 'Belts', rarity: 'Unique' }
    const chip = (id: string, text: string, state: 'yes' | 'no'): StatFilter => ({
      id,
      text,
      type: 'misc',
      enabled: false,
      chipState: state,
      value: null,
      min: null,
      max: null,
    })
    const filters = [
      chip('misc.corrupted', 'Corrupted', 'yes'),
      chip('misc.twice_corrupted', 'Twice Corrupted', chipState),
    ]
    await searchTrade('Standard', unique, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.misc_filters?.filters.corrupted).toEqual({ option: 'true' })
    expect(body.query.filters.misc_filters?.filters.twice_corrupted).toEqual({ option })
  })

  it('a sanctified chip left on "any" (no chipState) sends no sanctified filter', async () => {
    setPoeVersion(2)
    const rare = { name: 'Storm Caller', baseType: 'Sapphire Ring', itemClass: 'Rings', rarity: 'Rare' }
    const filters: StatFilter[] = [
      { id: 'misc.sanctified', text: 'Sanctified', type: 'misc', enabled: false, value: null, min: null, max: null },
    ]
    await searchTrade('Runes of Aldur', rare, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.misc_filters?.filters?.sanctified).toBeUndefined()
  })

  describe('unidentified unique map name resolution (#470)', () => {
    // trade.ts didn't import prices.ts before #470, so no other test in this file
    // depends on uniques-by-base content -- safe to seed per-test and restore after.
    // Caveat: the restore writes the PoE1 snapshot into BOTH versions' slots
    // (_setUniquesByBaseForTests seeds both), so it round-trips content, not
    // per-version state. Fine while no other test here reads uniques-by-base.
    let realUniquesByBase: Record<string, string[]>

    beforeEach(() => {
      realUniquesByBase = getUniquesByBase()
    })

    afterEach(() => {
      _setUniquesByBaseForTests(realUniquesByBase)
    })

    it('unidentified unique map resolves the unique name from uniques-by-base', async () => {
      setPoeVersion(1)
      _setUniquesByBaseForTests({ 'Machinarium Map': ["Doryani's Machinarium"] })
      const unidUniqueMap = {
        name: 'Machinarium Map',
        baseType: 'Machinarium Map',
        itemClass: 'Maps',
        rarity: 'Unique',
      }
      const filters: StatFilter[] = [
        { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      ]
      await searchTrade('Mirage', unidUniqueMap, filters, { tradeStatus: 'any' })
      const req = capturedRequests.find((r) => r.url.includes('/search/'))
      const body = parseCapturedBody(req)
      expect(body.query.name).toBe("Doryani's Machinarium")
      expect(body.query.type).toBeUndefined()
    })

    it('unid unique map on a shared base prefers the droppable (non-Replica/Infused) candidate: Relic Chambers', async () => {
      setPoeVersion(1)
      _setUniquesByBaseForTests({
        'Relic Chambers Map': ['Cortex', 'Replica Cortex'],
        'Harbinger Map': ['Infused Beachhead', 'The Beachhead'],
      })
      const filters: StatFilter[] = [
        { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      ]

      const relicChambers = {
        name: 'Relic Chambers Map',
        baseType: 'Relic Chambers Map',
        itemClass: 'Maps',
        rarity: 'Unique',
      }
      await searchTrade('Mirage', relicChambers, filters, { tradeStatus: 'any' })
      const relicReq = capturedRequests.find((r) => r.url.includes('/search/'))
      const relicBody = parseCapturedBody(relicReq)
      expect(relicBody.query.name).toBe('Cortex')
    })

    it('unid unique map on a shared base prefers the droppable (non-Replica/Infused) candidate: Harbinger', async () => {
      setPoeVersion(1)
      _setUniquesByBaseForTests({
        'Relic Chambers Map': ['Cortex', 'Replica Cortex'],
        'Harbinger Map': ['Infused Beachhead', 'The Beachhead'],
      })
      const filters: StatFilter[] = [
        { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      ]

      const harbinger = {
        name: 'Harbinger Map',
        baseType: 'Harbinger Map',
        itemClass: 'Maps',
        rarity: 'Unique',
      }
      await searchTrade('Mirage', harbinger, filters, { tradeStatus: 'any' })
      const harbingerReq = capturedRequests.find((r) => r.url.includes('/search/'))
      const harbingerBody = parseCapturedBody(harbingerReq)
      expect(harbingerBody.query.name).toBe('The Beachhead')
    })

    it('unid unique map on the generic "Map (Tier N)" base searches Map type at unique rarity', async () => {
      // Post-atlas-rework clients print every map base as "Map (Tier N)" -- the
      // base no longer says WHICH unique map dropped, so there is no name to
      // resolve and the by-name path cannot work. The search must go out as the
      // generic Map type at unique rarity with the tier pinned; the unid chip
      // narrows the comps to unidentified listings (the gamble market).
      setPoeVersion(1)
      _setUniquesByBaseForTests({ 'Machinarium Map': ["Doryani's Machinarium"] })
      const unidUniqueMap = {
        name: 'Map (Tier 16)',
        baseType: 'Map (Tier 16)',
        itemClass: 'Maps',
        rarity: 'Unique',
      }
      const filters: StatFilter[] = [
        { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      ]
      await searchTrade('Mirage', unidUniqueMap, filters, { tradeStatus: 'any' })
      const req = capturedRequests.find((r) => r.url.includes('/search/'))
      const body = parseCapturedBody(req)
      expect(body.query.name).toBeUndefined()
      expect(body.query.type).toEqual({ option: 'Map', discriminator: 'map' })
      expect(body.query.filters.type_filters.filters.rarity).toEqual({ option: 'unique' })
      expect(body.query.filters.map_filters?.filters.map_tier).toEqual({ min: 16, max: 16 })
      expect(body.query.filters.misc_filters?.filters.identified).toEqual({ option: 'false' })
    })

    it('unid unique map with an unknown tierless base still avoids the name GGG rejects', async () => {
      // Sending a map base as query.name is a guaranteed "Unknown item name"
      // rejection, so even a base we cannot parse a tier from must go out as
      // the generic unique-map search, just without the tier pin.
      setPoeVersion(1)
      _setUniquesByBaseForTests({})
      const unidUniqueMap = {
        name: 'Some Future Map',
        baseType: 'Some Future Map',
        itemClass: 'Maps',
        rarity: 'Unique',
      }
      const filters: StatFilter[] = [
        { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      ]
      await searchTrade('Mirage', unidUniqueMap, filters, { tradeStatus: 'any' })
      const req = capturedRequests.find((r) => r.url.includes('/search/'))
      const body = parseCapturedBody(req)
      expect(body.query.name).toBeUndefined()
      expect(body.query.type).toEqual({ option: 'Map', discriminator: 'map' })
      expect(body.query.filters.type_filters.filters.rarity).toEqual({ option: 'unique' })
      expect(body.query.filters.map_filters?.filters?.map_tier).toBeUndefined()
    })

    it('identified unique map still searches by its real name', async () => {
      setPoeVersion(1)
      _setUniquesByBaseForTests({ 'Machinarium Map': ["Doryani's Machinarium"] })
      const identifiedUniqueMap = {
        name: "Doryani's Machinarium",
        baseType: 'Machinarium Map',
        itemClass: 'Maps',
        rarity: 'Unique',
      }
      await searchTrade('Mirage', identifiedUniqueMap, [], { tradeStatus: 'any' })
      const req = capturedRequests.find((r) => r.url.includes('/search/'))
      const body = parseCapturedBody(req)
      expect(body.query.name).toBe("Doryani's Machinarium")
    })
  })

  it('unidentified item still sends enchant filters (cluster jewel passive count survives id)', async () => {
    setPoeVersion(1)
    const unidCluster = {
      name: '',
      baseType: 'Large Cluster Jewel',
      itemClass: 'Jewels',
      rarity: 'Rare',
    }
    const filters: StatFilter[] = [
      { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      {
        id: 'enchant.stat_3086156145',
        text: 'Adds 8 Passive Skills',
        type: 'enchant',
        enabled: true,
        value: 8,
        min: null,
        max: 8,
      },
      {
        id: 'explicit.stat_2828710986',
        text: 'Added Small Passive Skills also grant: ...',
        type: 'explicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Mirage', unidCluster, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const sentIds = body.query.stats[0].filters?.map((f) => f.id)
    // Enchant survives the unid drop, regular explicit does not.
    expect(sentIds).toContain('enchant.stat_3086156145')
    expect(sentIds).not.toContain('explicit.stat_2828710986')
  })

  it('an enabled misc.rarity chip on a rare map overrides the Maps branch nonunique default (#541)', async () => {
    setPoeVersion(1)
    const originatorMap = {
      name: 'Map (Tier 12)',
      baseType: 'Map (Tier 12)',
      itemClass: 'Maps',
      rarity: 'Rare',
    }
    const filters: StatFilter[] = [
      { id: 'misc.rarity', text: 'Rare', type: 'misc', enabled: true, value: null, min: null, max: null },
    ]
    await searchTrade('Mirage', originatorMap, filters, { tradeStatus: 'any' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.rarity).toEqual({ option: 'rare' })
  })

  it('a white originator map pins rarity:normal, tier 16, and the originator implicit stat (#545)', async () => {
    setPoeVersion(1)
    const originatorMap = {
      name: 'Map (Tier 16)',
      baseType: 'Map (Tier 16)',
      itemClass: 'Maps',
      rarity: 'Normal',
    }
    const filters: StatFilter[] = [
      { id: 'misc.rarity', text: 'Normal', type: 'misc', enabled: true, value: null, min: null, max: null },
      {
        id: 'implicit.stat_2696470877',
        text: "Area is Influenced by the Originator's Memories",
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Mirage', originatorMap, filters, { tradeStatus: 'any' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.rarity).toEqual({ option: 'normal' })
    expect(body.query.filters.map_filters?.filters.map_tier).toEqual({ min: 16, max: 16 })
    const sentIds = body.query.stats.flatMap((g) => g.filters?.map((f) => f.id) ?? [])
    expect(sentIds).toContain('implicit.stat_2696470877')
  })

  it('unidentified map implicits survive for all influence/occupied/citadel variants', async () => {
    setPoeVersion(1)
    const unidMap = {
      name: 'Map (Tier 16)',
      baseType: 'Map (Tier 16)',
      itemClass: 'Maps',
      rarity: 'Normal',
    }
    // GGG's PoE1 /data/stats flattens these option stats into one entry per choice
    // ("implicit.stat_2563183002|3" = Al-Hezmin) with no `option` group attached, so
    // the producer leaves StatFilter.option unset and the query ships the bare id.
    // That shape matters: pairing a flattened `|N` id with `value: {option: N}`
    // matches zero listings on the live API.
    const mapImplicits: StatFilter[] = [
      {
        id: 'implicit.stat_1792283443|1',
        text: 'Area is influenced by The Shaper',
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_1792283443|2',
        text: 'Area is influenced by The Elder',
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_3624393862|1',
        text: 'Map is occupied by The Enslaver',
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_3624393862|2',
        text: 'Map is occupied by The Eradicator',
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_3624393862|3',
        text: 'Map is occupied by The Constrictor',
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_3624393862|4',
        text: 'Map is occupied by The Purifier',
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_2563183002|1',
        text: "Map contains Baran's Citadel",
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_2563183002|2',
        text: "Map contains Veritania's Citadel",
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_2563183002|3',
        text: "Map contains Al-Hezmin's Citadel",
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
      {
        id: 'implicit.stat_2563183002|4',
        text: "Map contains Drox's Citadel",
        type: 'implicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
    ]
    const filters: StatFilter[] = [
      { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      ...mapImplicits,
      {
        id: 'explicit.stat_999999',
        text: 'Hidden rolled map mod',
        type: 'explicit',
        enabled: true,
        value: null,
        min: null,
        max: null,
      },
    ]
    await searchTrade('Allflame', unidMap, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const sentFilters = body.query.stats[0]?.filters ?? []
    const sentIds = sentFilters.map((f) => f.id)
    for (const f of mapImplicits) {
      expect(sentIds).toContain(f.id)
    }
    expect(sentIds).not.toContain('explicit.stat_999999')
    // A flattened `|N` id already encodes the choice -- shipping value.option too
    // returns nothing on the live API, so guard the emitted shape, not just the ids.
    for (const f of sentFilters) {
      if (f.id.includes('|')) expect(f.value?.option).toBeUndefined()
    }
    // The rest of the unid map query is untouched by the stat-filter gate.
    expect(body.query.filters.map_filters?.filters.map_tier).toEqual({ min: 16, max: 16 })
    expect(body.query.filters.misc_filters?.filters.identified).toEqual({ option: 'false' })
  })

  it('unidentified item still sends an enabled rune filter (rune mods survive id)', async () => {
    setPoeVersion(2)
    const unidHelm = {
      name: '',
      baseType: 'Felt Cap',
      itemClass: 'Helmets',
      rarity: 'Rare',
    }
    const filters: StatFilter[] = [
      { id: 'misc.identified', text: 'Unidentified', type: 'misc', enabled: true, value: null, min: null, max: null },
      {
        id: 'rune.stat_2901986750',
        text: '+34% to all Elemental Resistances',
        type: 'rune',
        enabled: true,
        value: 34,
        min: 34,
        max: null,
      },
      {
        id: 'explicit.stat_3261801346',
        text: '+9 to Dexterity',
        type: 'explicit',
        enabled: true,
        value: 9,
        min: 9,
        max: null,
      },
    ]
    await searchTrade('Mirage', unidHelm, filters, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const sentIds = body.query.stats[0].filters?.map((f) => f.id)
    // Rune survives the unid drop, regular explicit does not.
    expect(sentIds).toContain('rune.stat_2901986750')
    expect(sentIds).not.toContain('explicit.stat_3261801346')
  })

  it('non-cluster Jewels still route to plain jewel category', async () => {
    setPoeVersion(1)
    const abyssJewel = {
      name: '',
      baseType: 'Cobalt Jewel',
      itemClass: 'Jewels',
      rarity: 'Rare',
    }
    await searchTrade('Mirage', abyssJewel, [], { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'jewel' })
  })

  it('Abyss Jewels route to jewel.abyss category', async () => {
    setPoeVersion(1)
    const eye = {
      name: '',
      baseType: 'Murderous Eye Jewel',
      itemClass: 'Abyss Jewels',
      rarity: 'Rare',
    }
    await searchTrade('Mirage', eye, [], { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'jewel.abyss' })
    expect(body.query.type).toBeUndefined()
  })

  it('Flasks route to flask category', async () => {
    setPoeVersion(1)
    const flask = {
      name: '',
      baseType: 'Divine Life Flask',
      itemClass: 'Flasks',
      rarity: 'Magic',
    }
    await searchTrade('Mirage', flask, [], { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'flask' })
  })

  it('Utility Flasks route to flask category with the base pinned', async () => {
    // PoE1 splits the flask family on the "Item Class:" line; Utility/Hybrid were
    // missing from the category map. The basetype chip defaults on for flasks, so
    // the category search stays pinned to the base -- flask bases are separate
    // markets and an unpinned mod search would mix them.
    setPoeVersion(1)
    const flask = {
      name: '',
      baseType: 'Granite Flask',
      itemClass: 'Utility Flasks',
      rarity: 'Magic',
    }
    const baseChip: StatFilter = {
      id: 'misc.basetype',
      text: 'Granite Flask',
      type: 'misc',
      enabled: true,
      value: null,
      min: null,
      max: null,
    }
    await searchTrade('Mirage', flask, [baseChip], { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'flask' })
    expect(body.query.type).toBe('Granite Flask')
  })

  it('Tinctures route to tincture category', async () => {
    setPoeVersion(1)
    const tincture = {
      name: '',
      baseType: 'Ashbark Tincture',
      itemClass: 'Tinctures',
      rarity: 'Magic',
    }
    await searchTrade('Mirage', tincture, [], { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'tincture' })
  })

  it('PoE2 Life Flasks route to flask category', async () => {
    setPoeVersion(2)
    const flask = {
      name: '',
      baseType: 'Transcendent Life Flask',
      itemClass: 'Life Flasks',
      rarity: 'Magic',
    }
    await searchTrade('Fate of the Vaal', flask, [], { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'flask' })
  })

  // A category the API doesn't publish is worse than no category at all: the
  // router drops the query.type fallback whenever it has one, so the search
  // goes out with an unknown category and nothing to fall back on.
  it('PoE2 Charms route to flask.charm category', async () => {
    setPoeVersion(2)
    const charm = {
      name: '',
      baseType: 'Amethyst Charm',
      itemClass: 'Charms',
      rarity: 'Magic',
    }
    await searchTrade('Fate of the Vaal', charm, [], { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'flask.charm' })
  })

  it('PoE2 rune_sockets filter lands under equipment_filters alongside defence stats', async () => {
    setPoeVersion(2)
    const withRunes: StatFilter[] = [
      ...defenceFilters,
      {
        id: 'socket.rune_sockets',
        text: '2 Augmentable Sockets',
        type: 'socket',
        enabled: true,
        value: 2,
        min: 2,
        max: null,
      },
    ]
    await searchTrade('Fate of the Vaal', bodyArmourItem, withRunes, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.equipment_filters.filters.rune_sockets).toEqual({ min: 2 })
    expect(body.query.filters.equipment_filters.filters.ev.min).toBe(487)
    expect(body.query.filters.socket_filters).toBeUndefined()
  })

  it('enabled misc.unidentified_tier filter lands in misc_filters.filters.unidentified_tier', async () => {
    setPoeVersion(2)
    const crossbow = {
      name: '',
      baseType: 'Trarthan Cannon',
      itemClass: 'Crossbows',
      rarity: 'Magic',
    }
    const unidTierFilter: StatFilter[] = [
      {
        id: 'misc.unidentified_tier',
        text: 'Unid Tier',
        type: 'gem',
        enabled: true,
        value: 4,
        min: 2,
        max: 4,
      },
    ]
    await searchTrade('Fate of the Vaal', crossbow, unidTierFilter, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const miscFilters = (body.query.filters as Record<string, { filters: Record<string, unknown> }>).misc_filters
    expect(miscFilters).toBeDefined()
    expect(miscFilters.filters.unidentified_tier).toEqual({ min: 2, max: 4 })
  })

  it('pseudo-typed misc.area_level (Djinn Barya row) lands in misc_filters and NOT in stats and-group', async () => {
    // Djinn Barya emits area_level with type: 'pseudo' so the renderer shows it
    // as an editable row rather than a chip. The query builder must still route it
    // to misc_filters (by id, not by type) and must NOT let it flow into the stats
    // and-group where 'misc.area_level' is an invalid stat id.
    setPoeVersion(2)
    const barya = {
      name: '',
      baseType: 'Djinn Barya',
      itemClass: 'Trial Coins',
      rarity: 'Normal',
    }
    const areaLevelRow: StatFilter[] = [
      {
        id: 'misc.area_level',
        text: 'Area Level: 75',
        type: 'pseudo',
        enabled: true,
        value: 75,
        min: 75,
        max: 75,
      },
    ]
    await searchTrade('Fate of the Vaal', barya, areaLevelRow, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    // (1) area_level lands in misc_filters with both min and max
    const miscFilters = (body.query.filters as Record<string, { filters: Record<string, unknown> }>).misc_filters
    expect(miscFilters).toBeDefined()
    expect(miscFilters.filters.area_level).toEqual({ min: 75, max: 75 })
    // (2) misc.area_level must NOT appear in the stats and-group
    const andGroup = body.query.stats.find((g: { type: string }) => g.type === 'and')
    const andIds = ((andGroup as { filters: Array<{ id: string }> } | undefined)?.filters ?? []).map((f) => f.id)
    expect(andIds).not.toContain('misc.area_level')
  })

  it('enabled misc.gem_sockets row lands in misc_filters.filters.gem_sockets and NOT in stats and-group', async () => {
    // PoE2 support-socket count segments gem prices (5-socket premium). The
    // query builder must route misc.gem_sockets to misc_filters by id and must
    // not let it leak into the stats and-group where it is not a valid stat id.
    setPoeVersion(2)
    const gem = {
      name: '',
      baseType: 'Fireball',
      itemClass: 'Active Skill Gems',
      rarity: 'Normal',
    }
    const socketRow: StatFilter[] = [
      {
        id: 'misc.gem_sockets',
        text: 'Sockets: 3',
        type: 'gem',
        enabled: true,
        value: 3,
        min: 3,
        max: null,
      },
    ]
    await searchTrade('', gem, socketRow, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const miscFilters = (body.query.filters as Record<string, { filters: Record<string, unknown> }>).misc_filters
    expect(miscFilters).toBeDefined()
    expect(miscFilters.filters.gem_sockets).toEqual({ min: 3 })
    // Must not appear in the stats and-group
    const andGroup = body.query.stats.find((g: { type: string }) => g.type === 'and')
    const andIds = ((andGroup as { filters: Array<{ id: string }> } | undefined)?.filters ?? []).map((f) => f.id)
    expect(andIds).not.toContain('misc.gem_sockets')
  })

  it('PoE1 enabled weapon.damage filter lands under weapon_filters.damage', async () => {
    setPoeVersion(1)
    const sword = {
      name: '',
      baseType: 'Jewelled Foil',
      itemClass: 'Thrusting One Hand Swords',
      rarity: 'Rare',
    }
    const damageFilter: StatFilter[] = [
      {
        id: 'weapon.damage',
        text: 'Damage: 200',
        type: 'weapon',
        enabled: true,
        value: 200,
        min: 180,
        max: null,
        aggregated: true,
      },
    ]
    await searchTrade('Mirage', sword, damageFilter, { tradeStatus: 'any', tradePriceOption: 'chaos_divine' })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.weapon_filters).toBeDefined()
    expect(body.query.filters.weapon_filters.filters.damage).toEqual({ min: 180 })
  })

  it('PoE2 enabled weapon.damage filter lands under equipment_filters.damage', async () => {
    setPoeVersion(2)
    const quarterstaff = {
      name: '',
      baseType: 'Slicing Quarterstaff',
      itemClass: 'Quarterstaves',
      rarity: 'Rare',
    }
    const damageFilter: StatFilter[] = [
      {
        id: 'weapon.damage',
        text: 'Damage: 200',
        type: 'weapon',
        enabled: true,
        value: 200,
        min: 180,
        max: null,
        aggregated: true,
      },
    ]
    await searchTrade('Fate of the Vaal', quarterstaff, damageFilter, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.equipment_filters).toBeDefined()
    expect(body.query.filters.equipment_filters.filters.damage).toEqual({ min: 180 })
    expect(body.query.filters.weapon_filters).toBeUndefined()
  })

  it('PoE2 enabled misc.ilvl row lands in type_filters.filters.ilvl and NOT in misc_filters.filters.ilvl', async () => {
    setPoeVersion(2)
    const bow = {
      name: '',
      baseType: 'Advanced Dualstring Bow',
      itemClass: 'Bows',
      rarity: 'Rare',
    }
    const ilvlRow: StatFilter[] = [
      {
        id: 'misc.ilvl',
        text: 'Item Level: 80',
        type: 'misc',
        enabled: true,
        value: 80,
        min: 80,
        max: null,
      },
    ]
    await searchTrade('Fate of the Vaal', bow, ilvlRow, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    // ilvl must be under type_filters on PoE2
    expect(allFilters.type_filters).toBeDefined()
    expect(allFilters.type_filters.filters.ilvl).toEqual({ min: 80 })
    // must NOT appear under misc_filters
    expect(allFilters.misc_filters?.filters?.ilvl).toBeUndefined()
  })

  it('PoE1 enabled misc.ilvl row lands in misc_filters.filters.ilvl and NOT in type_filters.filters.ilvl', async () => {
    setPoeVersion(1)
    const ring = {
      name: '',
      baseType: 'Diamond Ring',
      itemClass: 'Rings',
      rarity: 'Rare',
    }
    const ilvlRow: StatFilter[] = [
      {
        id: 'misc.ilvl',
        text: 'Item Level: 80',
        type: 'misc',
        enabled: true,
        value: 80,
        min: 80,
        max: null,
      },
    ]
    await searchTrade('Mirage', ring, ilvlRow, {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    // ilvl must be under misc_filters on PoE1
    expect(allFilters.misc_filters).toBeDefined()
    expect(allFilters.misc_filters.filters.ilvl).toEqual({ min: 80 })
    // must NOT appear under type_filters
    expect(allFilters.type_filters?.filters?.ilvl).toBeUndefined()
  })

  it('PoE2 enabled misc.ilvl row with max-only semantics lands as type_filters.filters.ilvl = {max: 80}', async () => {
    setPoeVersion(2)
    const bow = {
      name: '',
      baseType: 'Advanced Dualstring Bow',
      itemClass: 'Bows',
      rarity: 'Rare',
    }
    const ilvlRow: StatFilter[] = [
      {
        id: 'misc.ilvl',
        text: 'Item Level: 80',
        type: 'misc',
        enabled: true,
        value: 80,
        min: null,
        max: 80,
      },
    ]
    await searchTrade('Fate of the Vaal', bow, ilvlRow, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    expect(allFilters.type_filters).toBeDefined()
    expect(allFilters.type_filters.filters.ilvl).toEqual({ max: 80 })
  })

  it.each([
    1, 2,
  ] as const)('PoE%i enabled misc.req_level row lands in req_filters.filters.lvl as a max cap', async (version) => {
    setPoeVersion(version)
    const helmet = {
      name: '',
      baseType: 'Iron Hat',
      itemClass: 'Helmets',
      rarity: 'Rare',
    }
    const reqLevelRow: StatFilter[] = [
      {
        id: 'misc.req_level',
        text: 'Level Requirement',
        type: 'gem',
        enabled: true,
        value: 40,
        min: null,
        max: 40,
      },
    ]
    await searchTrade('Dread Visor', helmet, reqLevelRow, {
      tradeStatus: 'any',
      tradePriceOption: version === 1 ? 'chaos_divine' : 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    expect(allFilters.req_filters).toBeDefined()
    expect(allFilters.req_filters.filters.lvl).toEqual({ max: 40 })
    // misc_filters has no lvl key -- routing it there would be silently dropped
    expect(allFilters.misc_filters?.filters?.lvl).toBeUndefined()
    expect(allFilters.type_filters?.filters?.lvl).toBeUndefined()
  })

  it('disabled misc.req_level row leaves req_filters out of the query', async () => {
    setPoeVersion(1)
    const helmet = {
      name: '',
      baseType: 'Iron Hat',
      itemClass: 'Helmets',
      rarity: 'Rare',
    }
    const reqLevelRow: StatFilter[] = [
      {
        id: 'misc.req_level',
        text: 'Level Requirement',
        type: 'gem',
        enabled: false,
        value: 40,
        min: null,
        max: 40,
      },
    ]
    await searchTrade('Dread Visor', helmet, reqLevelRow, {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    expect(allFilters.req_filters).toBeUndefined()
  })

  it('PoE2 enabled misc.quality (equipment) row lands in type_filters.filters.quality and NOT in misc_filters.filters.quality', async () => {
    setPoeVersion(2)
    const armour = {
      name: '',
      baseType: 'Advanced Plate Armour',
      itemClass: 'Body Armours',
      rarity: 'Rare',
    }
    const qualityRow: StatFilter[] = [
      {
        id: 'misc.quality',
        text: 'Quality: 20',
        type: 'misc',
        enabled: true,
        value: 20,
        min: 20,
        max: null,
      },
    ]
    await searchTrade('Fate of the Vaal', armour, qualityRow, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    // quality must be under type_filters on PoE2
    expect(allFilters.type_filters).toBeDefined()
    expect(allFilters.type_filters.filters.quality).toEqual({ min: 20 })
    // must NOT appear under misc_filters
    expect(allFilters.misc_filters?.filters?.quality).toBeUndefined()
  })

  it('PoE1 enabled misc.quality row lands in misc_filters.filters.quality and NOT in type_filters.filters.quality', async () => {
    setPoeVersion(1)
    const ring = {
      name: '',
      baseType: 'Diamond Ring',
      itemClass: 'Rings',
      rarity: 'Rare',
    }
    const qualityRow: StatFilter[] = [
      {
        id: 'misc.quality',
        text: 'Quality: 20',
        type: 'misc',
        enabled: true,
        value: 20,
        min: 20,
        max: null,
      },
    ]
    await searchTrade('Mirage', ring, qualityRow, {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    // quality must be under misc_filters on PoE1
    expect(allFilters.misc_filters).toBeDefined()
    expect(allFilters.misc_filters.filters.quality).toEqual({ min: 20 })
    // must NOT appear under type_filters
    expect(allFilters.type_filters?.filters?.quality).toBeUndefined()
  })

  it('PoE2 enabled misc.quality (gem quality) row lands in type_filters.filters.quality', async () => {
    setPoeVersion(2)
    const gem = {
      name: '',
      baseType: 'Fireball',
      itemClass: 'Active Skill Gems',
      rarity: 'Normal',
    }
    const qualityRow: StatFilter[] = [
      {
        id: 'misc.quality',
        text: 'Quality: 20',
        type: 'gem',
        enabled: true,
        value: 20,
        min: 20,
        max: null,
      },
    ]
    await searchTrade('', gem, qualityRow, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const allFilters = body.query.filters as Record<string, { filters: Record<string, unknown> }>
    // gem quality must also be routed to type_filters on PoE2
    expect(allFilters.type_filters).toBeDefined()
    expect(allFilters.type_filters.filters.quality).toEqual({ min: 20 })
    expect(allFilters.misc_filters?.filters?.quality).toBeUndefined()
  })
})

// Mageblood: 4 Mage's Legacy mods share one trade stat (option selects the Legacy,
// count how many copies). stat-matcher's postProcessMageblood collapses same-Legacy
// duplicates to one mageblood-legacy chip per distinct Legacy plus a synthetic
// mageblood-dup chip (duplicates = 4 - distinctCount); these tests build that chip
// shape directly and assert the query.stats groups trade.ts emits from it.
describe('searchTrade Mageblood handling', () => {
  const mageblood = {
    name: 'Mageblood',
    baseType: 'Heavy Belt',
    itemClass: 'Belts',
    rarity: 'Unique',
  }

  // Live trade2 bakes the specific Legacy into the id as an "|N" suffix (no option
  // field). Each Legacy is queried by its own suffixed id.
  const LEGACY_BASE = 'explicit.stat_264262054'
  function legacyChip(n: number): StatFilter {
    return {
      id: `${LEGACY_BASE}|${n}`,
      text: `Legacy of ${n}`,
      type: 'mageblood-legacy',
      enabled: true,
      value: null,
      min: null,
      max: null,
      premium: true,
    }
  }

  function dupChip(n: number, enabled = n > 0): StatFilter {
    return {
      id: 'mageblood-duplicates',
      text: `Duplicates: ${n}`,
      type: 'mageblood-dup',
      enabled,
      value: n,
      min: n,
      max: null,
    }
  }

  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(2)
  })

  it('4 distinct / 0 duplicates: each Legacy present with min:1, no count group', async () => {
    const filters = [legacyChip(1), legacyChip(5), legacyChip(7), legacyChip(14), dupChip(0)]
    await searchTrade('Standard', mageblood, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    const andGroup = body.query.stats.find(
      (g) => g.type === 'and' && g.filters?.some((f) => f.id.startsWith(LEGACY_BASE)),
    )
    expect(andGroup?.filters).toEqual([
      { id: 'explicit.stat_264262054|1', value: { min: 1 } },
      { id: 'explicit.stat_264262054|5', value: { min: 1 } },
      { id: 'explicit.stat_264262054|7', value: { min: 1 } },
      { id: 'explicit.stat_264262054|14', value: { min: 1 } },
    ])
    expect(body.query.stats.some((g) => g.type === 'count')).toBe(false)
  })

  it('1 distinct / 3 duplicates: the single Legacy present with min:4, no count group', async () => {
    const filters = [legacyChip(14), dupChip(3)]
    await searchTrade('Standard', mageblood, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    const andGroup = body.query.stats.find(
      (g) => g.type === 'and' && g.filters?.some((f) => f.id.startsWith(LEGACY_BASE)),
    )
    expect(andGroup?.filters).toEqual([{ id: 'explicit.stat_264262054|14', value: { min: 4 } }])
    expect(body.query.stats.some((g) => g.type === 'count')).toBe(false)
  })

  it('2 distinct / 2 duplicates: present-only and group + count group value:{min:4}', async () => {
    const filters = [legacyChip(5), legacyChip(14), dupChip(2)]
    await searchTrade('Standard', mageblood, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    const andGroup = body.query.stats.find(
      (g) => g.type === 'and' && g.filters?.some((f) => f.id.startsWith(LEGACY_BASE)),
    )
    expect(andGroup?.filters).toEqual([{ id: 'explicit.stat_264262054|5' }, { id: 'explicit.stat_264262054|14' }])
    const countGroup = body.query.stats.find((g) => g.type === 'count')
    expect(countGroup?.value).toEqual({ min: 4 })
    expect(countGroup?.filters).toEqual([
      { id: 'explicit.stat_264262054|5', value: { min: 1 } },
      { id: 'explicit.stat_264262054|5', value: { min: 2 } },
      { id: 'explicit.stat_264262054|5', value: { min: 3 } },
      { id: 'explicit.stat_264262054|14', value: { min: 1 } },
      { id: 'explicit.stat_264262054|14', value: { min: 2 } },
      { id: 'explicit.stat_264262054|14', value: { min: 3 } },
    ])
  })

  it('3 distinct / 1 duplicate: present-only and group + count group value:{min:7}', async () => {
    const filters = [legacyChip(1), legacyChip(5), legacyChip(14), dupChip(1)]
    await searchTrade('Standard', mageblood, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    const andGroup = body.query.stats.find(
      (g) => g.type === 'and' && g.filters?.some((f) => f.id.startsWith(LEGACY_BASE)),
    )
    expect(andGroup?.filters).toEqual([
      { id: 'explicit.stat_264262054|1' },
      { id: 'explicit.stat_264262054|5' },
      { id: 'explicit.stat_264262054|14' },
    ])
    const countGroup = body.query.stats.find((g) => g.type === 'count')
    expect(countGroup?.value).toEqual({ min: 7 })
    expect(countGroup?.filters).toEqual([
      { id: 'explicit.stat_264262054|1', value: { min: 1 } },
      { id: 'explicit.stat_264262054|1', value: { min: 2 } },
      { id: 'explicit.stat_264262054|1', value: { max: 2 } },
      { id: 'explicit.stat_264262054|5', value: { min: 1 } },
      { id: 'explicit.stat_264262054|5', value: { min: 2 } },
      { id: 'explicit.stat_264262054|5', value: { max: 2 } },
      { id: 'explicit.stat_264262054|14', value: { min: 1 } },
      { id: 'explicit.stat_264262054|14', value: { min: 2 } },
      { id: 'explicit.stat_264262054|14', value: { max: 2 } },
    ])
  })

  it('hard case: a Legacy row deselected while Duplicates stays on -> present-only, no count group', async () => {
    // User manually disabled one of the two enabled Legacy rows. legacyChips only
    // sees the enabled one, so knownCount=1 but dupCount is still 2 -> 1+2 != 4,
    // not an easy case -> present-only, no count group.
    const filters = [legacyChip(5), { ...legacyChip(14), enabled: false }, dupChip(2)]
    await searchTrade('Standard', mageblood, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    const andGroup = body.query.stats.find(
      (g) => g.type === 'and' && g.filters?.some((f) => f.id.startsWith(LEGACY_BASE)),
    )
    expect(andGroup?.filters).toEqual([{ id: 'explicit.stat_264262054|5' }])
    expect(body.query.stats.some((g) => g.type === 'count')).toBe(false)
  })

  it('dup chip disabled: present-only filters, no count group', async () => {
    const filters = [legacyChip(5), legacyChip(14), { ...dupChip(2), enabled: false }]
    await searchTrade('Standard', mageblood, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    const andGroup = body.query.stats.find(
      (g) => g.type === 'and' && g.filters?.some((f) => f.id.startsWith(LEGACY_BASE)),
    )
    expect(andGroup?.filters).toEqual([{ id: 'explicit.stat_264262054|5' }, { id: 'explicit.stat_264262054|14' }])
    expect(body.query.stats.some((g) => g.type === 'count')).toBe(false)
  })

  it('unidentified search: no Legacy and/count groups (explicit mods drop pre-ID)', async () => {
    // Legacy mods are explicit, hidden before ID -- an unid search must not leak
    // them, mirroring the timeless-jewel unid gate.
    const unidChip: StatFilter = {
      id: 'misc.identified',
      text: 'Unidentified',
      type: 'misc',
      enabled: true,
      value: null,
      min: null,
      max: null,
    }
    const filters = [legacyChip(5), legacyChip(14), dupChip(2), unidChip]
    await searchTrade('Standard', mageblood, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.stats.some((g) => g.filters?.some((f) => f.id.startsWith(LEGACY_BASE)))).toBe(false)
    expect(body.query.stats.some((g) => g.type === 'count')).toBe(false)
  })
})

describe('searchTrade pseudo emission', () => {
  const lifePseudo: StatFilter = {
    id: 'pseudo.pseudo_total_life',
    text: 'Total Life: 120',
    type: 'pseudo',
    enabled: true,
    value: 120,
    min: 108,
    max: null,
    weightFilters: [{ id: 'explicit.stat_life' }, { id: 'explicit.stat_str' }],
  }

  // Added elemental damage is NOT a native PoE2 pseudo id (it 400s), so it is
  // the one that must go out as a Weighted Sum group on PoE2.
  const addsElePseudo: StatFilter = {
    id: 'pseudo.pseudo_adds_elemental_damage',
    text: 'Adds # to # Elemental Damage: 40',
    type: 'pseudo',
    enabled: true,
    value: 40,
    min: 36,
    max: null,
    weightFilters: [{ id: 'explicit.stat_fire_add' }, { id: 'explicit.stat_cold_add' }],
  }

  const addsEleSpellsPseudo: StatFilter = {
    id: 'pseudo.pseudo_adds_elemental_damage_to_spells',
    text: 'Adds # to # Elemental Damage to Spells: 60',
    type: 'pseudo',
    enabled: true,
    value: 60,
    min: 54,
    max: null,
    weightFilters: [{ id: 'explicit.stat_fire_spell' }, { id: 'explicit.stat_cold_spell' }],
  }

  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
  })

  it('PoE2 emits an unsupported pseudo (added ele damage) as a Weighted Sum group, never a native pseudo id', async () => {
    setPoeVersion(2)
    await searchTrade('Fate of the Vaal', bodyArmourItem, [addsElePseudo], {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = JSON.parse(req!.body!)
    const groups = body.query.stats as Array<{
      type: string
      filters: Array<{ id: string; value?: Record<string, unknown>; disabled?: boolean }>
      value?: Record<string, unknown>
      disabled?: boolean
    }>
    const weightGroup = groups.find((g) => g.type === 'weight')
    expect(weightGroup).toBeDefined()
    expect(weightGroup!.disabled).toBe(false)
    // trade2 weight-group filters are {id, disabled:false} -- summed at the
    // implicit default weight of 1, no per-filter value:{weight}.
    expect(weightGroup!.filters).toEqual([
      { id: 'explicit.stat_fire_add', disabled: false },
      { id: 'explicit.stat_cold_add', disabled: false },
    ])
    expect(weightGroup!.value).toEqual({ min: 36 })
    // The native pseudo id must not leak into any and-group.
    const andGroup = groups.find((g) => g.type === 'and')
    const ids = (andGroup?.filters ?? []).map((f) => f.id)
    expect(ids).not.toContain('pseudo.pseudo_adds_elemental_damage')
  })

  it('PoE2 emits one Weighted Sum group per enabled unsupported pseudo', async () => {
    setPoeVersion(2)
    await searchTrade('Fate of the Vaal', bodyArmourItem, [addsElePseudo, addsEleSpellsPseudo], {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const body = JSON.parse(capturedRequests.find((r) => r.url.includes('/search/'))!.body!)
    const weightGroups = (
      body.query.stats as Array<{
        type: string
        filters: Array<{ id: string; value?: Record<string, unknown>; disabled?: boolean }>
        value?: Record<string, unknown>
        disabled?: boolean
      }>
    ).filter((g) => g.type === 'weight')
    expect(weightGroups).toHaveLength(2)
    // Groups preserve input order.
    expect(weightGroups[0].filters).toEqual([
      { id: 'explicit.stat_fire_add', disabled: false },
      { id: 'explicit.stat_cold_add', disabled: false },
    ])
    expect(weightGroups[0].value).toEqual({ min: 36 })
    expect(weightGroups[1].filters).toEqual([
      { id: 'explicit.stat_fire_spell', disabled: false },
      { id: 'explicit.stat_cold_spell', disabled: false },
    ])
    expect(weightGroups[1].value).toEqual({ min: 54 })
  })

  it('PoE2 keeps a natively-supported pseudo (Total Life) on the native pseudo path', async () => {
    setPoeVersion(2)
    await searchTrade('Fate of the Vaal', bodyArmourItem, [lifePseudo], {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const body = JSON.parse(capturedRequests.find((r) => r.url.includes('/search/'))!.body!)
    const groups = body.query.stats as Array<{ type: string; filters: Array<{ id: string }> }>
    // No weight group: Total Life is a valid PoE2 pseudo id.
    expect(groups.find((g) => g.type === 'weight')).toBeUndefined()
    const andGroup = groups.find((g) => g.type === 'and')
    expect(andGroup).toBeDefined()
    expect(andGroup!.filters.map((f) => f.id)).toContain('pseudo.pseudo_total_life')
  })

  it('PoE1 keeps all calculated pseudos as native pseudo ids in the and group', async () => {
    setPoeVersion(1)
    await searchTrade('Mirage', bodyArmourItem, [lifePseudo, addsElePseudo], {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const body = JSON.parse(capturedRequests.find((r) => r.url.includes('/search/'))!.body!)
    const groups = body.query.stats as Array<{ type: string; filters: Array<{ id: string }> }>
    expect(groups.find((g) => g.type === 'weight')).toBeUndefined()
    const andGroup = groups.find((g) => g.type === 'and')
    expect(andGroup).toBeDefined()
    const ids = andGroup!.filters.map((f) => f.id)
    expect(ids).toContain('pseudo.pseudo_total_life')
    expect(ids).toContain('pseudo.pseudo_adds_elemental_damage')
  })

  it('PoE2: a real matchItemMods supported pseudo stays on the native path', async () => {
    // Fire Resistance feeds Total Elemental Resistance, which IS a valid PoE2
    // pseudo id, so it must stay native -- the regression guard for the
    // over-eager weighted-sum routing that broke supported pseudos.
    _setStatEntriesForTests([{ id: 'explicit.stat_fire', text: '+#% to Fire Resistance', type: 'explicit' }])
    const chips = matchItemMods(['+40% to Fire Resistance'], [], undefined, {
      sockets: '',
      linkedSockets: 0,
      quality: 0,
      itemLevel: 0,
      baseType: '',
      rarity: 'Rare',
      itemClass: 'Body Armours',
      gemLevel: 0,
      corrupted: false,
      mirrored: false,
    })
    const elePseudo = chips.find((f) => f.id === 'pseudo.pseudo_total_elemental_resistance')
    // Guard: if matchItemMods didn't produce the chip we expected, fail loudly.
    expect(elePseudo).toBeDefined()

    setPoeVersion(2)
    await searchTrade('Fate of the Vaal', bodyArmourItem, chips, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = JSON.parse(req!.body!)
    const groups = body.query.stats as Array<{
      type: string
      filters: Array<{ id: string; value: Record<string, unknown> }>
      value?: Record<string, unknown>
    }>
    // No weight group from a natively-supported pseudo...
    expect(groups.find((g) => g.type === 'weight')).toBeUndefined()
    // ...and the native id IS present on the wire.
    const allFilterIds = groups.flatMap((g) => g.filters.map((f) => f.id))
    expect(allFilterIds).toContain('pseudo.pseudo_total_elemental_resistance')
  })

  it('PoE2 drops the weighted pseudo and flags the result when not logged in', async () => {
    setPoeVersion(2)
    const result = await searchTrade('Fate of the Vaal', bodyArmourItem, [addsElePseudo], {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
      loggedIn: false, // not logged in
    })
    const body = JSON.parse(capturedRequests.find((r) => r.url.includes('/search/'))!.body!)
    const groups = body.query.stats as Array<{ type: string }>
    // No weight group is sent (the API would reject it for an anonymous user)...
    expect(groups.find((g) => g.type === 'weight')).toBeUndefined()
    // ...and the result reports the dropped pseudo id so the UI can prompt a login.
    expect(result.loginRequiredPseudoIds).toEqual(['pseudo.pseudo_adds_elemental_damage'])
  })

  it('PoE2 emits the weighted pseudo and sets no flag when logged in', async () => {
    setPoeVersion(2)
    const result = await searchTrade('Fate of the Vaal', bodyArmourItem, [addsElePseudo], {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
      loggedIn: true, // logged in
    })
    const body = JSON.parse(capturedRequests.find((r) => r.url.includes('/search/'))!.body!)
    const groups = body.query.stats as Array<{ type: string }>
    expect(groups.find((g) => g.type === 'weight')).toBeDefined()
    expect(result.loginRequiredPseudoIds).toBeUndefined()
  })

  it('reports the rows it sent on the no-results path', async () => {
    setPoeVersion(2)
    const result = await searchTrade('Fate of the Vaal', bodyArmourItem, [lifePseudo, addsElePseudo], {
      tradeStatus: 'any',
      loggedIn: false,
    })
    expect(result.listings).toEqual([])
    expect(result.sentFilterIndexes).toEqual([0])
  })

  it('reports the rows it sent on the results path', async () => {
    setPoeVersion(2)
    mockSearchBody = JSON.stringify({ id: 'q1', total: 1, result: ['listing-a'] })
    try {
      const result = await searchTrade('Fate of the Vaal', bodyArmourItem, [lifePseudo, addsElePseudo], {
        tradeStatus: 'any',
        loggedIn: true,
      })
      expect(result.queryId).toBe('q1')
      expect(result.sentFilterIndexes).toEqual([0, 1])
    } finally {
      mockSearchBody = null
    }
  })

  it('searchNeedsLogin: true only for an enabled weighted pseudo on PoE2', () => {
    setPoeVersion(2)
    expect(searchNeedsLogin([addsElePseudo])).toBe(true)
    // Natively-supported pseudo needs no login.
    expect(searchNeedsLogin([lifePseudo])).toBe(false)
    // Disabled weighted pseudo needs no login.
    expect(searchNeedsLogin([{ ...addsElePseudo, enabled: false }])).toBe(false)
  })

  it('searchNeedsLogin: false on PoE1 even for an otherwise-weighted pseudo id', () => {
    setPoeVersion(1)
    expect(searchNeedsLogin([addsElePseudo])).toBe(false)
  })
})

describe('isBulkExchangeItem (PoE2 slug-gated routing)', () => {
  it('routes an exchange-eligible item to bulk when it has an exchange ID', () => {
    setPoeVersion(2)
    // Verisium is stackable currency with a seeded exchange slug.
    expect(isBulkExchangeItem('Stackable Currency', 'Verisium', 'Verisium')).toBe(true)
  })

  it('does NOT route an exchange-eligible item to bulk when it has no exchange ID', () => {
    setPoeVersion(2)
    // Panther Idol is class-eligible (Idols) but isn't on the exchange / has no
    // slug -- it should fall through to regular search (AngeBanner still shows).
    expect(isBulkExchangeItem('Idols', 'Panther Idol', 'Panther Idol')).toBe(false)
  })

  it('routes a Normal waystone to bulk (plain tier stacks are exchangeable)', () => {
    setPoeVersion(2)
    expect(isBulkExchangeItem('Waystones', 'Waystone (Tier 13)', 'Waystone (Tier 13)', 'Normal')).toBe(true)
  })

  it('does NOT route a modified waystone to bulk -- its mods carry the value', () => {
    setPoeVersion(2)
    // Rare/Magic waystones aren't stackable, so they can't be on the exchange even
    // though the plain tier slug exists in the bulk map. Regular search instead.
    expect(isBulkExchangeItem('Waystones', 'Cursed Resolve', 'Waystone (Tier 13)', 'Rare')).toBe(false)
    expect(isBulkExchangeItem('Waystones', 'Cursed Resolve', 'Waystone (Tier 13)', 'Magic')).toBe(false)
  })

  it('routes a Normal PoE1 map with a slug to bulk (symmetric with waystones)', () => {
    setPoeVersion(1)
    expect(isBulkExchangeItem('Maps', 'Vaal Temple Map', 'Vaal Temple Map', 'Normal')).toBe(true)
  })

  it('does NOT route a modified PoE1 map to bulk -- mods/name carry the value', () => {
    setPoeVersion(1)
    expect(isBulkExchangeItem('Maps', 'Vaal Temple Map', 'Vaal Temple Map', 'Rare')).toBe(false)
    expect(isBulkExchangeItem('Maps', 'Vaal Temple Map', 'Vaal Temple Map', 'Magic')).toBe(false)
    expect(isBulkExchangeItem('Maps', 'Maze of the Minotaur', 'Vaal Temple Map', 'Unique')).toBe(false)
  })

  it('leaves a plain slugless PoE1 map on regular search (no exchange listing)', () => {
    setPoeVersion(1)
    // Farmable white maps have no slug, so the fallback returns null -> regular.
    expect(isBulkExchangeItem('Maps', 'Cemetery Map', 'Cemetery Map', 'Normal')).toBe(false)
  })

  it('does NOT route a Scrying Orb to bulk -- its bound map area carries the value (#513)', () => {
    setPoeVersion(1)
    expect(isBulkExchangeItem('Stackable Currency', 'Scrying Orb', 'Scrying Orb', 'Currency')).toBe(false)
  })

  it('does NOT route a slugless PoE1 currency to bulk -- Incursion vials have no exchange market (#550)', () => {
    setPoeVersion(1)
    // Driven off the real clipboard rather than hand-built arguments, so the
    // parser's own name/baseType/rarity for a currency item is what gets routed.
    const vial = parseItemText(
      [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        'Vial of Transcendence',
        '--------',
        'Stack Size: 1/10',
        '--------',
        'It is not our flesh, our thoughts, or our soul that limits us;',
        'it is the distinction between them.',
        '--------',
        'Sacrifice this item on the Altar of Sacrifice along with any Tempered Flesh, Tempered Spirit or Tempered Mind to transform it. ',
        '--------',
        'Note: ~b/o 45 chaos',
        '',
      ].join('\n'),
    )
    // Pin the parsed shape: without this the routing assertion below could pass
    // for the wrong reason (e.g. an empty itemClass never reaching the slug check).
    expect(vial).toMatchObject({
      itemClass: 'Stackable Currency',
      rarity: 'Currency',
      name: 'Vial of Transcendence',
      baseType: 'Vial of Transcendence',
    })
    // GGG's static list carries no Vial entry at all, so there is no id to query
    // with -- routing one to bulk could only ever render an empty panel.
    expect(getBulkExchangeId(vial!.name, vial!.baseType)).toBeNull()
    expect(isBulkExchangeItem(vial!.itemClass, vial!.name, vial!.baseType, vial!.rarity)).toBe(false)
    // Currency that IS on the exchange keeps bulking.
    expect(isBulkExchangeItem('Stackable Currency', 'Divine Orb', 'Divine Orb', 'Currency')).toBe(true)
    expect(isBulkExchangeItem('Map Fragments', 'Divine Vessel', 'Divine Vessel', 'Normal')).toBe(true)
  })

  it('does NOT route a unique Sanctum relic to bulk -- regular search carries the real listings (#600)', () => {
    setPoeVersion(1)
    // GGG lists an exchange slug per unique relic NAME, and Unique rarity has no
    // generated-name skip, so the name lookup finds it -- same shape as Vaal
    // Aspects (#551). The regular search indexes the exchange offers too, so
    // routing to it loses nothing, while several relic markets are near-empty
    // (The Gilded Chalice: 1 offer measured mid-league).
    expect(isBulkExchangeItem('Relics', 'The Night Lamp', 'Urn Relic', 'Unique')).toBe(false)
    expect(isBulkExchangeItem('Relics', 'The Gilded Chalice', 'Processional Relic', 'Unique')).toBe(false)
    // The slugs stay in the map -- they are real GGG exchange ids, it is the
    // routing that must not use them.
    expect(getBulkExchangeId('The Night Lamp', 'Urn Relic')).toBe('the-night-lamp')
  })

  it('does NOT route a Vaal Aspect piece to bulk -- the exchange market is dead (#551)', () => {
    setPoeVersion(1)
    for (const name of ['Ambition', 'Beauty', 'Cooperation', 'Curiosity']) {
      expect(isBulkExchangeItem('Pieces', name, 'Vaal Aspect', 'Unique')).toBe(false)
    }
    // The slugs themselves stay in the map -- they are real GGG exchange ids,
    // it is the routing that must not use them.
    expect(getBulkExchangeId('Ambition', 'Vaal Aspect')).toBe('ambition')
  })

  it('routes only Voidborn among PoE1 reliquary keys to bulk -- the rest have dead exchange markets', () => {
    setPoeVersion(1)
    // Faustus only trades the commodity key. The foil boss keys and legacy keys
    // carry slugs but had 0 exchange offers in the 3.29 league AND Standard,
    // against live regular-search markets (Visceral: 17+ divine web listings).
    expect(isBulkExchangeItem('Vault Keys', 'Voidborn Reliquary Key', 'Voidborn Reliquary Key', 'Normal')).toBe(true)
    for (const key of [
      'Visceral Reliquary Key',
      'Ancient Reliquary Key',
      'Timeworn Reliquary Key',
      'Shiny Reliquary Key',
    ]) {
      expect(isBulkExchangeItem('Vault Keys', key, key, 'Normal')).toBe(false)
      // Slugs stay in the map; the routing must not use them.
      expect(getBulkExchangeId(key, key)).not.toBeNull()
    }
    // PoE2 reliquary keys share the "Vault Keys" class but DO trade on Ange --
    // the exclusion is PoE1-only.
    setPoeVersion(2)
    expect(isBulkExchangeItem('Vault Keys', 'Azmeri Reliquary Key', 'Azmeri Reliquary Key', 'Normal')).toBe(true)
  })

  it('routes the 3.30 Threads and their companions to bulk with live exchange ids', () => {
    setPoeVersion(1)
    // 3.30 replaced scarabs with Threads. Ids are GGG's own, from the live
    // /api/trade/data/static list on launch day.
    const added: Array<[string, string]> = [
      ['Abyss Thread', 'abyss-thread'],
      ['Incursion Thread', 'incursion-thread'],
      ['Frayed Thread', 'frayed-thread'],
      ["Maven's Chisel of Threads", 'mavens-chisel-of-threads'],
      ['Threaded Delirium Orb', 'threaded-delirium-orb'],
      ['Royal Visage', 'royal-visage'],
      ['Soul Core of Might', 'soul-core-of-might'],
      ['Cryptic Astrolabe', 'cryptic-astrolabe'],
      ['Allflame Ember of the Divine', 'allflame-ember-of-the-divine'],
    ]
    for (const [name, id] of added) {
      expect(getBulkExchangeId(name, name)).toBe(id)
      expect(isBulkExchangeItem('Stackable Currency', name, name, 'Currency')).toBe(true)
    }
  })

  it('sends what 3.30 delisted from the exchange to regular search', () => {
    setPoeVersion(1)
    // A delisted id silently blanks the exchange query (#471), so everything the
    // live list dropped must lose its slug: every scarab, the Sacrifice and
    // Mortal fragments, the Ducats, the three rotated-out Astrolabes.
    for (const name of [
      'Abyss Scarab of Descending',
      'Trarthan Scarab',
      'Harbinger Scarab',
      'Sacrifice at Dusk',
      'Mortal Hope',
      'Mortal Set',
      "Merrick's Ducat",
      'Skittering Delirium Orb',
      'Templar Astrolabe',
    ]) {
      expect(getBulkExchangeId(name, name)).toBeNull()
      expect(isBulkExchangeItem('Stackable Currency', name, name, 'Currency')).toBe(false)
    }
    // Mortal Hope's old slug now belongs to the divination card.
    expect(getBulkExchangeId('Hope', 'Hope')).toBe('hope')
  })

  it('does NOT route a Rare item whose generated title collides with a currency name (#501)', () => {
    setPoeVersion(1)
    // A Rare Hypnotic Eye Jewel whose randomly generated title happens to be
    // "Ancient Orb" must not be treated as the currency of the same name.
    expect(isBulkExchangeItem('Abyss Jewels', 'Ancient Orb', 'Hypnotic Eye Jewel', 'Rare')).toBe(false)
    expect(getBulkExchangeId('Ancient Orb', 'Hypnotic Eye Jewel', 'Rare')).toBeNull()
    // The real currency still resolves.
    expect(getBulkExchangeId('Ancient Orb', 'Ancient Orb')).toBe('ancient-orb')
  })

  it('routes a Normal Originator (Zana memory) map to the zana- exchange market, not the plain one (#545)', () => {
    setPoeVersion(1)
    // A plain white map keeps the stripped id -- the ordinary T16 market.
    expect(getBulkExchangeId('Map (Tier 16)', 'Map (Tier 16)', 'Normal')).toBe('map-tier-16')
    // A Normal Originator map is the same base plus the implicit -- it must stay
    // on the zana- market, which is a distinct, separately-priced listing set.
    expect(getBulkExchangeId('Map (Tier 16)', 'Map (Tier 16)', 'Normal', true)).toBe('zana-map-tier-16')
    // A non-map id is unaffected by the flag.
    expect(getBulkExchangeId('Divine Orb', 'Divine Orb', 'Currency', true)).toBe('divine')
  })

  it('does NOT route a Normal Originator (Zana memory) map to bulk at all -- regular search only', () => {
    setPoeVersion(1)
    // The zana- exchange market only exposes a bulk ratio that reads identically to
    // the plain map market at the cheap end, so an Originator map of any rarity must
    // go through regular trade, where the originator implicit/tier/rarity are real
    // filters. The same map without the flag still bulks (plain map exchange).
    expect(isBulkExchangeItem('Maps', 'Map (Tier 16)', 'Map (Tier 16)', 'Normal', true)).toBe(false)
    expect(isBulkExchangeItem('Maps', 'Map (Tier 16)', 'Map (Tier 16)', 'Normal')).toBe(true)
    // Magic/Rare originator maps already routed to regular trade before this change
    // via the Magic/Rare/Unique gate above; the flag is a no-op for them.
    expect(isBulkExchangeItem('Maps', 'Cursed Resolve', 'Map (Tier 16)', 'Rare', true)).toBe(false)
  })
})

describe('buildRegexStatGroups', () => {
  beforeEach(() => {
    _setStatEntriesForTests([
      { id: 'explicit.stat_avoid_one', text: 'Players cannot Regenerate Life', type: 'explicit' },
      { id: 'explicit.stat_want_one', text: 'Area contains # additional packs', type: 'explicit' },
    ])
  })

  it('avoid text produces a single not group with the resolved filter', () => {
    const groups = buildRegexStatGroups(['Players cannot Regenerate Life'], [], 'any')
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('not')
    expect(groups[0].filters).toEqual([{ id: 'explicit.stat_avoid_one', value: {} }])
    expect(groups[0].value).toBeUndefined()
  })

  it('want text with wantMode any produces a count group with value { min: 1 }', () => {
    const groups = buildRegexStatGroups([], ['Area contains # additional packs'], 'any')
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('count')
    expect(groups[0].filters).toEqual([{ id: 'explicit.stat_want_one', value: {} }])
    expect(groups[0].value).toEqual({ min: 1 })
  })

  it('want text with wantMode all produces an and group with no value field', () => {
    const groups = buildRegexStatGroups([], ['Area contains # additional packs'], 'all')
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('and')
    expect(groups[0].filters).toEqual([{ id: 'explicit.stat_want_one', value: {} }])
    expect(groups[0].value).toBeUndefined()
  })

  it('unresolved text is dropped and produces no groups', () => {
    const groups = buildRegexStatGroups(['This mod text does not exist anywhere'], [], 'any')
    expect(groups).toEqual([])
  })

  it('modTextOverrides maps a poe.re text to the correct trade API stat', () => {
    _setStatEntriesForTests([
      { id: 'explicit.stat_grasping_vine', text: 'Monsters inflict # Grasping Vine on Hit', type: 'explicit' },
    ])
    const groups = buildRegexStatGroups(['Monsters inflict # Grasping Vines on Hit'], [], 'any', {
      'Monsters inflict # Grasping Vines on Hit': 'Monsters inflict # Grasping Vine on Hit',
    })
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('not')
    expect(groups[0].filters[0].id).toBe('explicit.stat_grasping_vine')
  })

  it('custom resolveText replaces the default matchModToStat-based resolver', () => {
    // Seeding a stat that would match by default, but the custom resolver returns a
    // completely different id -- verifies the override replaces, not augments.
    _setStatEntriesForTests([{ id: 'explicit.stat_default', text: 'Players cannot Regenerate Life', type: 'explicit' }])
    const customResolver = (_text: string) => 'explicit.stat_custom_id'
    const groups = buildRegexStatGroups([], ['Players cannot Regenerate Life'], 'any', {}, customResolver)
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('count')
    expect(groups[0].filters[0].id).toBe('explicit.stat_custom_id')
  })
})

it('sends Maps reward minimums to the corresponding trade filters', async () => {
  capturedRequests.length = 0
  _resetRateLimitsForTests()
  setPoeVersion(1)
  await searchMapsByRegex(
    'Standard',
    16,
    [],
    [],
    'any',
    { quantity: 80, morecurrency: 90, rarity: 70 },
    false,
    false,
    false,
    'any',
    'divine',
  )
  const { query } = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
  expect(query.filters.map_filters?.filters).toEqual({
    map_tier: { min: 16, max: 16 },
    map_bonus: { min: 80 },
    map_iir: { min: 70 },
  })
  expect(query.stats).toContainEqual({
    type: 'and',
    filters: [{ id: 'pseudo.pseudo_map_more_currency_drops', value: { min: 90 } }],
  })
})

describe('searchWaystonesByRegex', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(2)
  })

  it('routes to map.waystone with tier map_filter and corrupted misc_filter', async () => {
    await searchWaystonesByRegex(
      'Standard',
      14,
      [],
      [],
      'any',
      {
        corrupted: true,
        uncorrupted: false,
        delirious: false,
        anyPack: false,
      },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'map.waystone' })
    expect(body.query.filters.map_filters?.filters.map_tier).toEqual({ min: 14, max: 14 })
    expect(body.query.filters.misc_filters?.filters.corrupted).toEqual({ option: 'true' })
  })

  // The regex builders used to send the price filter only for the exalted/divine
  // pair, silently ignoring every other buyout currency the user picked.
  it.each(['mirror', 'chaos', 'annul'])('sends the %s buyout currency', async (option) => {
    await searchWaystonesByRegex(
      'Standard',
      14,
      [],
      [],
      'any',
      { corrupted: false, uncorrupted: false, delirious: false, anyPack: false },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      option,
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.filters.trade_filters?.filters.price).toEqual({ min: null, max: null, option })
  })

  it('omits the price filter for the equivalent pseudo-option', async () => {
    await searchWaystonesByRegex(
      'Standard',
      14,
      [],
      [],
      'any',
      { corrupted: false, uncorrupted: false, delirious: false, anyPack: false },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_equivalent',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.filters.trade_filters?.filters.price).toBeUndefined()
  })

  it('matches the exact waystone stat, not a tablet-scoped fuzzy match', async () => {
    // Regression: "#% increased Magic Monsters" must resolve to the plain waystone stat,
    // not the breach/tablet "Breaches in your Maps spawn #% increased Magic Monsters".
    // The raw-first resolver matches the placeholder form exactly; strip-first would
    // fuzzy-match the longer scoped stat.
    _setStatEntriesForTests([
      { id: 'explicit.stat_mm', text: '#% increased Magic Monsters', type: 'explicit' },
      { id: 'explicit.stat_breach', text: 'Breaches in your Maps spawn #% increased Magic Monsters', type: 'explicit' },
    ])
    await searchWaystonesByRegex(
      'Standard',
      14,
      [],
      ['#% increased Magic Monsters|Area has patches of Ignited Ground'],
      'any',
      {
        corrupted: false,
        uncorrupted: false,
        delirious: false,
        anyPack: false,
      },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const countGroup = body.query.stats.find((g) => g.type === 'count')
    expect(countGroup?.filters).toEqual([{ id: 'explicit.stat_mm', value: {} }])
  })

  it('omits misc_filters entirely when neither corrupted nor uncorrupted is set', async () => {
    await searchWaystonesByRegex(
      'Standard',
      10,
      [],
      [],
      'any',
      {
        corrupted: false,
        uncorrupted: false,
        delirious: false,
        anyPack: false,
      },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.misc_filters).toBeUndefined()
  })

  it('sets corrupted option to false when uncorrupted only', async () => {
    await searchWaystonesByRegex(
      'Standard',
      5,
      [],
      [],
      'any',
      {
        corrupted: false,
        uncorrupted: true,
        delirious: false,
        anyPack: false,
      },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.misc_filters?.filters.corrupted).toEqual({ option: 'false' })
  })

  describe('waystone properties', () => {
    afterEach(() => _setIndexedEndgameKeysForTests(null))

    const NO_QUANTITIES = {
      packSize: null,
      monsterEffectiveness: null,
      monsterRarity: null,
      itemRarity: null,
      dropChance: null,
    }
    const searchFilters = async (
      quantities: Parameters<typeof searchWaystonesByRegex>[6],
      extra: Partial<Parameters<typeof searchWaystonesByRegex>[5]> = {},
    ) => {
      capturedRequests.length = 0
      // One search per 5s otherwise, and some tests here run two.
      _resetRateLimitsForTests()
      await searchWaystonesByRegex(
        'Standard',
        14,
        [],
        [],
        'any',
        { corrupted: false, uncorrupted: false, delirious: false, anyPack: false, ...extra },
        quantities,
        'any',
        'exalted_divine',
        true,
      )
      return parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/'))).query.filters
    }

    it('sends the Quantity & yield minimums, leaving out unset ones', async () => {
      const all = { packSize: 30, monsterEffectiveness: 40, monsterRarity: 25, itemRarity: 50, dropChance: 100 }
      expect((await searchFilters(all)).map_filters?.filters).toEqual({
        map_tier: { min: 14, max: 14 },
        map_packsize: { min: 30 },
        map_magic_monsters: { min: 40 },
        map_rare_monsters: { min: 25 },
        map_iir: { min: 50 },
        map_bonus: { min: 100 },
      })
      expect((await searchFilters({ ...NO_QUANTITIES, packSize: 0, itemRarity: 20 })).map_filters?.filters).toEqual({
        map_tier: { min: 14, max: 14 },
        map_iir: { min: 20 },
      })
    })

    it('leaves out a property trade no longer indexes', async () => {
      _setIndexedEndgameKeysForTests(['map.map_iir'])
      const filters = await searchFilters(
        { ...NO_QUANTITIES, packSize: 30, itemRarity: 50 },
        { revives: { min: 2, max: 4 } },
      )
      expect(filters.map_filters?.filters).toEqual({ map_tier: { min: 14, max: 14 }, map_iir: { min: 50 } })
    })

    it.each([
      [
        { min: 2, max: 4 },
        { min: 2, max: 4 },
      ],
      [
        { min: 0, max: 0 },
        { min: 0, max: 0 },
      ],
      // The full span and an inverted range are no-ops in the regex too.
      [{ min: 0, max: 6 }, undefined],
      [{ min: 4, max: 2 }, undefined],
    ])('revives %o sends %o', async (revives, expected) => {
      expect((await searchFilters(NO_QUANTITIES, { revives })).map_filters?.filters.map_revives).toEqual(expected)
    })

    it('narrows by rarity only when exactly one is ticked', async () => {
      const one = await searchFilters(NO_QUANTITIES, { rarity: { normal: false, magic: true, rare: false } })
      expect(one.type_filters.filters.rarity).toEqual({ option: 'magic' })
      const two = await searchFilters(NO_QUANTITIES, { rarity: { normal: false, magic: true, rare: true } })
      expect(two.type_filters.filters.rarity).toBeUndefined()
    })
  })

  it('empty texts produce the empty and stats group fallback', async () => {
    await searchWaystonesByRegex(
      'Standard',
      14,
      [],
      [],
      'any',
      {
        corrupted: false,
        uncorrupted: false,
        delirious: false,
        anyPack: false,
      },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.stats).toEqual([{ type: 'and', filters: [] }])
  })

  it('any-mode folds delirious into the want count group (matches regex OR semantics)', async () => {
    _setStatEntriesForTests([
      { id: 'explicit.stat_dmg', text: '#% increased Monster Damage', type: 'explicit' },
      { id: 'explicit.stat_delir', text: 'Players in Area are Delirious', type: 'explicit' },
    ])
    await searchWaystonesByRegex(
      'Standard',
      14,
      [],
      ['#% increased Monster Damage'],
      'any',
      { corrupted: false, uncorrupted: false, delirious: true, anyPack: false },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    const countGroup = body.query.stats.find((g) => g.type === 'count')
    // Delirious rides in the count group (optional, part of the any-set), not a separate required group.
    expect(countGroup?.filters?.map((f) => f.id).sort()).toEqual(['explicit.stat_delir', 'explicit.stat_dmg'])
    expect(body.query.stats.some((g) => g.type === 'and' && (g.filters?.length ?? 0) > 0)).toBe(false)
  })

  it('all-mode keeps delirious as a separate required and group', async () => {
    _setStatEntriesForTests([
      { id: 'explicit.stat_dmg', text: '#% increased Monster Damage', type: 'explicit' },
      { id: 'explicit.stat_delir', text: 'Players in Area are Delirious', type: 'explicit' },
    ])
    await searchWaystonesByRegex(
      'Standard',
      14,
      [],
      ['#% increased Monster Damage'],
      'all',
      { corrupted: false, uncorrupted: false, delirious: true, anyPack: false },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    // In all-mode delirious is a required term: its own `and` group holding just the delir stat.
    expect(
      body.query.stats.some(
        (g) => g.type === 'and' && (g.filters?.length ?? 0) === 1 && g.filters?.[0]?.id === 'explicit.stat_delir',
      ),
    ).toBe(true)
  })

  it('sends a set minimum for wanted and avoided mods', async () => {
    _setStatEntriesForTests([
      { id: 'explicit.stat_dmg', text: '#% increased Monster Damage', type: 'explicit' },
      { id: 'explicit.stat_res', text: '#% maximum Player Resistances', type: 'explicit' },
      { id: 'explicit.stat_cdr', text: 'Players have #% more Cooldown Recovery Rate', type: 'explicit' },
      { id: 'explicit.stat_curse', text: '#% less effect of Curses on Monsters', type: 'explicit' },
    ])
    await searchWaystonesByRegex(
      'Standard',
      14,
      [
        { text: '-#% maximum Player Resistances', min: 7 },
        { text: 'Players have #% less Cooldown Recovery Rate', min: 20 },
      ],
      [
        { text: '#% increased Monster Damage', min: 15 },
        { text: '#% less effect of Curses on Monsters', min: 30 },
      ],
      'any',
      { corrupted: false, uncorrupted: false, delirious: false, anyPack: false },
      { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.stats).toEqual([
      {
        type: 'not',
        filters: [
          // Trade stores these two as negative rolls, so "at least 7" is a max of -7.
          { id: 'explicit.stat_res', value: { max: -7 } },
          { id: 'explicit.stat_cdr', value: { max: -20 } },
        ],
      },
      {
        type: 'count',
        filters: [
          { id: 'explicit.stat_dmg', value: { min: 15 } },
          { id: 'explicit.stat_curse', value: { min: 30 } },
        ],
        value: { min: 1 },
      },
    ])
  })
})

describe('searchTabletsByRegex', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(2)
  })

  it('routes to map.tablet with magic rarity, want count group, no not group', async () => {
    // "#% increased pack size in map" is a real key in tablet-mods.json;
    // normalizeTabletModKey("20% increased Pack Size in Map") -> "#% increased pack size in map"
    // which maps to "explicit.stat_2017682521".
    await searchTabletsByRegex(
      'Standard',
      ['20% increased Pack Size in Map'],
      'any',
      { normal: false, magic: true, rare: false },
      {},
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    expect(req).toBeDefined()
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'map.tablet' })
    expect(body.query.filters.type_filters.filters.rarity).toEqual({ option: 'magic' })
    const countGroup = body.query.stats.find((g: { type: string }) => g.type === 'count')
    expect(countGroup).toBeDefined()
    expect(countGroup?.value).toEqual({ min: 1 })
    expect(body.query.stats.every((g: { type: string }) => g.type !== 'not')).toBe(true)
  })

  it('resolves a mod that only matches after stripping " in Map" scoping', async () => {
    // A mod absent from tablet-mods.json whose live stat text lacks the " in Map"
    // scoping the tablet clipboard carries. The raw text must miss; the strip fallback
    // (stripTabletMapScoping, placeholders kept) must resolve it to the seeded stat.
    _setStatEntriesForTests([
      { id: 'explicit.stat_womb', text: '#% increased Quantity of Wombgifts found', type: 'explicit' },
    ])
    await searchTabletsByRegex(
      'Standard',
      ['#% increased Quantity of Wombgifts found in Map'],
      'any',
      { normal: false, magic: false, rare: false },
      {},
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const countGroup = body.query.stats.find((g: { type: string }) => g.type === 'count') as
      | { filters: Array<{ id: string }> }
      | undefined
    expect(countGroup?.filters).toEqual([{ id: 'explicit.stat_womb', value: {} }])
  })

  it('single type flag sets query.type to the base name', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: true, rare: false },
      { breach: true },
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.type).toBe('Breach Tablet')
  })

  it('multiple type flags leave query.type unset', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: true, rare: false },
      { breach: true, delirium: true },
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.type).toBeUndefined()
  })

  it('no rarity flag omits rarity from type_filters', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: false, rare: false },
      {},
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.rarity).toBeUndefined()
  })

  it('rare rarity narrows type_filters to rare', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: false, rare: true },
      {},
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.filters.type_filters.filters.rarity).toEqual({ option: 'rare' })
  })

  it('abyss type flag maps to the Abyss Tablet base name', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: false, rare: false },
      { abyss: true },
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.type).toBe('Abyss Tablet')
  })

  it('temple type flag maps to the Temple Tablet base name', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: false, rare: false },
      { temple: true },
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.type).toBe('Temple Tablet')
  })

  it('expedition type flag maps to the Expedition Tablet base name', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: false, rare: false },
      { expedition: true },
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.type).toBe('Expedition Tablet')
  })

  it('minimum uses is a required filter, separate from the any-of mod group', async () => {
    await searchTabletsByRegex(
      'Standard',
      ['20% increased Pack Size in Map'],
      'any',
      { normal: false, magic: false, rare: false },
      {},
      { enabled: true, value: 10 },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.stats).toEqual([
      { type: 'count', filters: [{ id: 'explicit.stat_2017682521', value: {} }], value: { min: 1 } },
      { type: 'and', filters: [{ id: 'pseudo.pseudo_number_of_uses_remaining', value: { min: 10 } }] },
    ])
  })

  it('unticked minimum uses sends no uses filter', async () => {
    await searchTabletsByRegex(
      'Standard',
      [],
      'any',
      { normal: false, magic: false, rare: false },
      {},
      { enabled: false, value: 10 },
      'any',
      'exalted_divine',
      true,
    )
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.stats).toEqual([{ type: 'and', filters: [] }])
  })

  const searchWants = async (wants: Parameters<typeof searchTabletsByRegex>[1]) => {
    await searchTabletsByRegex(
      'Standard',
      wants,
      'all',
      { normal: false, magic: false, rare: false },
      {},
      { enabled: false, value: 1 },
      'any',
      'exalted_divine',
      true,
    )
    return parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/'))).query.stats
  }

  it('sends each mod its own minimum', async () => {
    _setStatEntriesForTests([
      { id: 'explicit.stat_2065500219', text: 'Monsters have #% increased Effectiveness', type: 'explicit' },
      { id: 'explicit.stat_2017682521', text: '#% increased Pack Size in Map', type: 'explicit' },
    ])
    expect(
      await searchWants([
        { text: '#% increased Pack Size in Map' },
        { text: 'Monsters have #% increased Effectiveness', min: 15 },
      ]),
    ).toEqual([
      {
        type: 'and',
        filters: [
          { id: 'explicit.stat_2017682521', value: {} },
          { id: 'explicit.stat_2065500219', value: { min: 15 } },
        ],
      },
    ])
  })

  it('turns the minimum of a mod trade stores as a negative roll into a max', async () => {
    _setStatEntriesForTests([
      {
        id: 'explicit.stat_2282052746',
        text: 'Rerolling Favours at Ritual Altars in Area costs #% increased Tribute',
        type: 'explicit',
      },
      { id: 'explicit.stat_3350944114', text: 'Delirium Fog in Area dissipates #% faster', type: 'explicit' },
    ])
    expect(
      await searchWants([
        { text: 'Rerolling Favours at Ritual Altars in Map costs #% reduced Tribute', min: 25 },
        { text: 'Delirium Fog in Map dissipates #% slower', min: 22 },
      ]),
    ).toEqual([
      {
        type: 'and',
        filters: [
          { id: 'explicit.stat_2282052746', value: { max: -25 } },
          { id: 'explicit.stat_3350944114', value: { max: -22 } },
        ],
      },
    ])
  })

  it('searches the numbered encounter mods on the Overseer stat, which holds the rolls of 2', async () => {
    expect(
      await searchWants([
        { text: 'Map contains # additional Shrines', min: 2 },
        { text: 'Map contains # additional Strongboxes', min: 2 },
        { text: 'Map contains # additional Essences', min: 2 },
        { text: 'Map contains # additional Azmeri Spirits', min: 2 },
        // Separate rows for the mods every tablet type can roll: these keep the regular stat.
        { text: 'Map contains an additional Shrine' },
        { text: 'Map contains # additional Azmeri Spirit' },
      ]),
    ).toEqual([
      {
        type: 'and',
        filters: [
          { id: 'explicit.stat_3042527515', value: { min: 2 } },
          { id: 'explicit.stat_3040603554', value: { min: 2 } },
          { id: 'explicit.stat_2162684861', value: { min: 2 } },
          { id: 'explicit.stat_775597083', value: { min: 2 } },
          { id: 'explicit.stat_1468737867', value: {} },
          { id: 'explicit.stat_358129101', value: {} },
        ],
      },
    ])
  })

  it('finds mods whose trade text hard-codes the number', async () => {
    _setStatEntriesForTests([
      { id: 'explicit.stat_relic', text: 'Expeditions contain 1 Vaal Relic in Map', type: 'explicit' },
      {
        id: 'explicit.stat_stabilised',
        text: 'Unstable Breaches in Map spawn an additional Rare Monster when Stabilised',
        type: 'explicit',
      },
      {
        id: 'explicit.stat_runic',
        text: 'The first unearthed Runic Monster will be a Rare Monster in Map',
        type: 'explicit',
      },
      {
        id: 'explicit.stat_pit',
        text: 'Abyssal Monsters have #% increased Effectiveness for each closed Pit, up to 100%',
        type: 'explicit',
      },
    ])
    expect(
      await searchWants([
        { text: 'Expeditions contain # Vaal Relics in Map', min: 2 },
        { text: 'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised', min: 2 },
        { text: 'The first # unearthed Runic Monsters will be Rare Monsters in Map', min: 2 },
        { text: 'Abyssal Monsters have #% increased Effectiveness for each closed Pit, up to #%', min: 10 },
      ]),
    ).toEqual([
      {
        type: 'and',
        filters: [
          { id: 'explicit.stat_relic', value: { min: 2 } },
          { id: 'explicit.stat_stabilised', value: { min: 2 } },
          { id: 'explicit.stat_runic', value: { min: 2 } },
          { id: 'explicit.stat_pit', value: { min: 10 } },
        ],
      },
    ])
  })
})

describe('searchTrade rune-base handling', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(2)
  })

  it('runemastered unique with rune chip enabled sends type as discriminator object', async () => {
    const runedUnique = {
      name: 'Eventide Petals',
      baseType: 'Runemastered Veridical Chain',
      itemClass: 'Amulets',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      { id: 'misc.rune_base', text: 'Runemastered', type: 'misc', enabled: true, value: null, min: null, max: null },
    ]
    await searchTrade('Runes of Aldur', runedUnique, filters, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.name).toBe('Eventide Petals')
    expect(body.query.type).toEqual({ option: 'Runemastered Veridical Chain', discriminator: 'legacy' })
  })

  it('runemastered unique with rune chip disabled sends the bare base as a plain string', async () => {
    const runedUnique = {
      name: 'Eventide Petals',
      baseType: 'Runemastered Veridical Chain',
      itemClass: 'Amulets',
      rarity: 'Unique',
    }
    const filters: StatFilter[] = [
      { id: 'misc.rune_base', text: 'Runemastered', type: 'misc', enabled: false, value: null, min: null, max: null },
    ]
    await searchTrade('Runes of Aldur', runedUnique, filters, {
      tradeStatus: 'any',
      tradePriceOption: 'exalted_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.name).toBe('Eventide Petals')
    expect(body.query.type).toBe('Veridical Chain')
  })

  // For rares the basetype chip carries the BARE base; the rune chip composes the
  // prefix back on at query time (orthogonal chips). The rune chip only takes
  // effect while the basetype chip is on.
  const runedRare = {
    name: 'Runeforged Faithful Leggings',
    baseType: 'Runeforged Faithful Leggings',
    itemClass: 'Body Armours',
    rarity: 'Rare',
  }
  const bareBaseChip: StatFilter = {
    id: 'misc.basetype',
    text: 'Faithful Leggings',
    type: 'misc',
    enabled: true,
    value: null,
    min: null,
    max: null,
  }

  it('runeforged rare composes the rune prefix when both chips are on', async () => {
    const filters: StatFilter[] = [
      { ...bareBaseChip },
      { id: 'misc.rune_base', text: 'Runeforged', type: 'misc', enabled: true, value: null, min: null, max: null },
    ]
    await searchTrade('Runes of Aldur', runedRare, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.type).toBe('Runeforged Faithful Leggings')
  })

  it('runeforged rare sends the bare base when the rune chip is off', async () => {
    const filters: StatFilter[] = [
      { ...bareBaseChip },
      { id: 'misc.rune_base', text: 'Runeforged', type: 'misc', enabled: false, value: null, min: null, max: null },
    ]
    await searchTrade('Runes of Aldur', runedRare, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.type).toBe('Faithful Leggings')
  })

  it('rune chip is inert when the basetype chip is off (category search)', async () => {
    const filters: StatFilter[] = [
      { ...bareBaseChip, enabled: false },
      { id: 'misc.rune_base', text: 'Runeforged', type: 'misc', enabled: true, value: null, min: null, max: null },
    ]
    await searchTrade('Runes of Aldur', runedRare, filters, { tradeStatus: 'any', tradePriceOption: 'exalted_divine' })
    const body = parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
    expect(body.query.type).toBeUndefined()
    expect(body.query.filters.type_filters.filters.category).toBeDefined()
  })
})

describe('searchTrade chart handling', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(1)
  })

  const chartItem = {
    name: 'Fecund Coral Forest Chart',
    baseType: 'Coral Forest Chart',
    itemClass: 'Chart',
    rarity: 'Magic',
  }

  const zoneChip: StatFilter = {
    id: 'misc.chart_zone',
    text: 'Sea Pillars',
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'misc',
  }

  const baseChip: StatFilter = {
    id: 'misc.basetype',
    text: 'Coral Forest Chart',
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'misc',
  }

  async function chartSearchBody(filters: StatFilter[]) {
    await searchTrade('Allflame', chartItem, filters, { tradeStatus: 'any' })
    return parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
  }

  it('sends the zone discriminator when the zone chip is enabled', async () => {
    const body = await chartSearchBody([zoneChip, baseChip])

    expect(body.query.type).toEqual({ option: 'SeaPillars', discriminator: 'chart_coral_forest' })
  })

  it('falls back to the plain base type when only the base chip is enabled', async () => {
    const body = await chartSearchBody([{ ...zoneChip, enabled: false }, baseChip])

    expect(body.query.type).toBe('Coral Forest Chart')
  })

  it('searches the chart category when both chips are disabled', async () => {
    const body = await chartSearchBody([
      { ...zoneChip, enabled: false },
      { ...baseChip, enabled: false },
    ])

    expect(body.query.type).toBeUndefined()
    expect(body.query.filters.type_filters.filters.category).toEqual({ option: 'chart' })
  })

  it('ignores a zone chip whose text is not a known zone', async () => {
    const body = await chartSearchBody([{ ...zoneChip, text: 'Atlantis' }, baseChip])

    expect(body.query.type).toBe('Coral Forest Chart')
  })

  it('sends chart_shape as an option inside map_filters, not as a stat', async () => {
    const shapeChip: StatFilter = {
      id: 'map.chart_shape',
      text: 'Shape: Straight',
      value: null,
      min: null,
      max: null,
      enabled: true,
      type: 'map',
      option: '3',
    }

    const body = await chartSearchBody([zoneChip, shapeChip])

    expect(body.query.filters.map_filters?.filters.chart_shape).toEqual({ option: '3' })
    const andIds = (body.query.stats[0]?.filters ?? []).map((f) => f.id)
    expect(andIds).not.toContain('map.chart_shape')
  })
})

describe('searchTrade scrying orb handling (#513)', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(1)
  })

  const scryingOrb = {
    name: 'Scrying Orb',
    baseType: 'Scrying Orb',
    itemClass: 'Stackable Currency',
    rarity: 'Currency',
  }

  const areaChip: StatFilter = {
    id: 'misc.scrying_area',
    text: 'Dunes',
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'misc',
  }

  async function scryingSearchBody(filters: StatFilter[]) {
    await searchTrade('Allflame', scryingOrb, filters, { tradeStatus: 'any' })
    return parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/')))
  }

  it('sends the map-area discriminator when the area chip is enabled', async () => {
    const body = await scryingSearchBody([areaChip])

    expect(body.query.type).toEqual({ option: '53116', discriminator: 'scrying_orb' })
  })

  it('falls back to the all-areas base type when the chip is disabled', async () => {
    const body = await scryingSearchBody([{ ...areaChip, enabled: false }])

    expect(body.query.type).toBe('Scrying Orb')
  })

  it('ignores an area chip whose text is not a scryable area', async () => {
    const body = await scryingSearchBody([{ ...areaChip, text: 'Wharf' }])

    expect(body.query.type).toBe('Scrying Orb')
  })

  it('does not constrain a currency-frame item to nonunique rarity', async () => {
    const body = await scryingSearchBody([areaChip])

    expect(body.query.filters?.type_filters?.filters?.rarity).toBeUndefined()
  })

  it('lets the area chip win over an enabled base-type chip', async () => {
    const baseChip: StatFilter = {
      id: 'misc.basetype',
      text: 'Scrying Orb',
      value: null,
      min: null,
      max: null,
      enabled: true,
      type: 'misc',
    }

    const body = await scryingSearchBody([areaChip, baseChip])

    expect(body.query.type).toEqual({ option: '53116', discriminator: 'scrying_orb' })
  })
})

describe('searchTrade mercenary warrant handling', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    mockSearchBody = null
    _resetRateLimitsForTests()
    setPoeVersion(1)
  })

  const warrant = {
    name: 'Mercenary Warrant',
    baseType: 'Mercenary Warrant',
    itemClass: 'Map Fragments',
    rarity: 'Normal',
  }

  const buildChip: StatFilter = {
    id: 'misc.mercenary_build',
    text: 'Mysterious Diver',
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'misc',
  }

  const levelChip: StatFilter = {
    id: 'misc.ilvl',
    text: 'Mercenary Level',
    value: 83,
    min: 83,
    max: null,
    enabled: true,
    type: 'gem',
  }

  async function warrantSearch(filters: StatFilter[], opts: { loggedIn?: boolean } = {}) {
    const result = await searchTrade('Allflame', warrant, filters, { tradeStatus: 'any', ...opts })
    return { result, body: parseCapturedBody(capturedRequests.find((r) => r.url.includes('/search/'))) }
  }

  async function warrantSearchBody(filters: StatFilter[]) {
    return (await warrantSearch(filters)).body
  }

  const skillChip = (id: string, text: string, enabled = true): StatFilter => ({
    id,
    text,
    value: null,
    min: null,
    max: null,
    enabled,
    type: 'mercenary',
  })

  const supportChip = (id: string, text: string, skillId: string, enabled = true): StatFilter => ({
    ...skillChip(id, text, enabled),
    mercenarySkillId: skillId,
  })

  const BLADEFALL = 'mercenary.skill_37202'
  const TRARTHUS = 'mercenary.skill_59477'
  const BRUTALITY = 'mercenary.support_64271'
  const GR_FASTER_CAST = 'mercenary.support_8607'

  it('sends the build discriminator when the build chip is enabled', async () => {
    const body = await warrantSearchBody([buildChip])

    expect(body.query.type).toEqual({ option: 'DivingDuelist', discriminator: 'mercenary_warrant' })
  })

  it('sends the Infamous build as its own type', async () => {
    const body = await warrantSearchBody([{ ...buildChip, text: 'Infamous Mysterious Diver' }])

    expect(body.query.type).toEqual({ option: 'DivingDuelistNoble', discriminator: 'mercenary_warrant' })
  })

  it('falls back to the all-builds base type when the chip is disabled', async () => {
    const body = await warrantSearchBody([{ ...buildChip, enabled: false }])

    expect(body.query.type).toBe('Mercenary Warrant')
  })

  it('ignores a build chip whose text is not an indexed build', async () => {
    const body = await warrantSearchBody([{ ...buildChip, text: 'Chronomancer' }])

    expect(body.query.type).toBe('Mercenary Warrant')
  })

  it('does not fall back to a Map Fragments category search', async () => {
    const body = await warrantSearchBody([])

    expect(body.query.type).toBe('Mercenary Warrant')
    expect(body.query.filters?.type_filters?.filters?.category).toBeUndefined()
  })

  it('lets the build chip win over an enabled base-type chip', async () => {
    const baseChip: StatFilter = {
      id: 'misc.basetype',
      text: 'Mercenary Warrant',
      value: null,
      min: null,
      max: null,
      enabled: true,
      type: 'misc',
    }

    const body = await warrantSearchBody([buildChip, baseChip])

    expect(body.query.type).toEqual({ option: 'DivingDuelist', discriminator: 'mercenary_warrant' })
  })

  it('sends the mercenary level as misc_filters.ilvl', async () => {
    const body = await warrantSearchBody([buildChip, levelChip])

    expect(body.query.filters?.misc_filters?.filters?.ilvl).toEqual({ min: 83 })
  })

  it('sends bare skills as plain presence stats in the and group', async () => {
    const body = await warrantSearchBody([
      buildChip,
      levelChip,
      skillChip(BLADEFALL, 'Bladefall'),
      skillChip(TRARTHUS, 'Bladefall of Trarthus'),
    ])

    // No value on either: presence-only stats.
    expect(body.query.stats).toEqual([
      {
        type: 'and',
        filters: [
          { id: BLADEFALL, value: {} },
          { id: TRARTHUS, value: {} },
        ],
      },
    ])
  })

  it('scopes an enabled support to its skill in a mercenary group', async () => {
    const body = await warrantSearchBody([
      buildChip,
      levelChip,
      skillChip(BLADEFALL, 'Bladefall'),
      supportChip(GR_FASTER_CAST, 'Greater Faster Casting (Tier: 3)', BLADEFALL),
    ])

    // The skill heads the group, so it must not also ride in the and group -- and
    // the group takes no value (sending one made it match every warrant).
    expect(body.query.stats).toEqual([{ type: 'mercenary', filters: [{ id: BLADEFALL }, { id: GR_FASTER_CAST }] }])
  })

  it('gives each skill its own group, so a shared support scopes to both', async () => {
    const body = await warrantSearchBody([
      buildChip,
      skillChip(BLADEFALL, 'Bladefall'),
      supportChip(BRUTALITY, 'Brutality (Tier: 2)', BLADEFALL),
      skillChip(TRARTHUS, 'Bladefall of Trarthus'),
      supportChip(BRUTALITY, 'Brutality (Tier: 2)', TRARTHUS),
    ])

    expect(body.query.stats).toEqual([
      { type: 'mercenary', filters: [{ id: BLADEFALL }, { id: BRUTALITY }] },
      { type: 'mercenary', filters: [{ id: TRARTHUS }, { id: BRUTALITY }] },
    ])
  })

  it('keeps the skill in the group even when its own row is off', async () => {
    // A support-only group matches every warrant, so the head is not optional.
    const body = await warrantSearchBody([
      buildChip,
      skillChip(BLADEFALL, 'Bladefall', false),
      supportChip(GR_FASTER_CAST, 'Greater Faster Casting (Tier: 3)', BLADEFALL),
    ])

    expect(body.query.stats).toEqual([{ type: 'mercenary', filters: [{ id: BLADEFALL }, { id: GR_FASTER_CAST }] }])
  })

  it('degrades supports to unscoped and flags the result when not logged in', async () => {
    // An anonymous query fits exactly one stat group, so scoping is off the table;
    // the supports still filter, just anywhere on the mercenary.
    const { body, result } = await warrantSearch(
      [
        buildChip,
        skillChip(BLADEFALL, 'Bladefall'),
        supportChip(GR_FASTER_CAST, 'Greater Faster Casting (Tier: 3)', BLADEFALL),
      ],
      { loggedIn: false },
    )

    expect(body.query.stats).toEqual([
      {
        type: 'and',
        filters: [
          { id: BLADEFALL, value: {} },
          { id: GR_FASTER_CAST, value: {} },
        ],
      },
    ])
    expect(result.loginRequiredMercenaryIds).toEqual([GR_FASTER_CAST])
  })

  it('sets no login flag when logged in', async () => {
    const { result } = await warrantSearch([
      buildChip,
      skillChip(BLADEFALL, 'Bladefall'),
      supportChip(GR_FASTER_CAST, 'Greater Faster Casting (Tier: 3)', BLADEFALL),
    ])

    expect(result.loginRequiredMercenaryIds).toBeUndefined()
  })

  it('searchNeedsLogin: true only when an enabled support would scope a group', () => {
    // Without the login check the handler defaults to loggedIn: true, which
    // emits scoped groups anonymously -- two of those 400 on the guest
    // complexity budget and the search comes back as a silent zero.
    expect(
      searchNeedsLogin([
        buildChip,
        skillChip(BLADEFALL, 'Bladefall'),
        supportChip(GR_FASTER_CAST, 'Greater Faster Casting (Tier: 3)', BLADEFALL),
      ]),
    ).toBe(true)
    // Bare skills stay flat in the and group at any login state.
    expect(searchNeedsLogin([buildChip, skillChip(BLADEFALL, 'Bladefall')])).toBe(false)
    // Disabled support rows never enter the query.
    expect(searchNeedsLogin([supportChip(GR_FASTER_CAST, 'Greater Faster Casting (Tier: 3)', BLADEFALL, false)])).toBe(
      false,
    )
  })

  it('gives a complexity rejection the Greg wording instead of reporting zero results', async () => {
    mockSearchBody = JSON.stringify({
      error: { code: 2, message: 'Query is too complex.\nLogging in will increase this limit.' },
    })

    await expect(warrantSearch([buildChip, skillChip(BLADEFALL, 'Bladefall')])).rejects.toThrow(
      'This trade is too complicated for the API unless you are logged in. Blame Greg. Log in.',
    )
  })

  it('passes other trade-API rejections through with their own message', async () => {
    mockSearchBody = JSON.stringify({ error: { code: 2, message: 'Invalid query' } })

    await expect(warrantSearch([buildChip, skillChip(BLADEFALL, 'Bladefall')])).rejects.toThrow(
      "GGG's trade API rejected this search: Invalid query",
    )
  })

  it('reports the build, the scoped skill head and its support as sent when logged in', async () => {
    const { result } = await warrantSearch(
      [
        buildChip,
        skillChip(BLADEFALL, 'Bladefall', false),
        supportChip(BRUTALITY, 'Brutality', BLADEFALL),
        skillChip(TRARTHUS, 'Trarthus', false),
      ],
      { loggedIn: true },
    )

    // The unticked Bladefall row still heads the group its support needs; Trarthus is left out.
    expect(result.sentFilterIndexes).toEqual([0, 1, 2])
  })

  it('reports an unscoped support as sent when logged out (it still filters, item-wide)', async () => {
    const { result } = await warrantSearch(
      [skillChip(BLADEFALL, 'Bladefall'), supportChip(BRUTALITY, 'Brutality', BLADEFALL)],
      {
        loggedIn: false,
      },
    )

    expect(result.loginRequiredMercenaryIds).toEqual([BRUTALITY])
    expect(result.sentFilterIndexes).toEqual([0, 1])
  })

  it('reports an unknown build as not sent', async () => {
    const { result } = await warrantSearch([{ ...buildChip, text: 'Chronomancer' }])

    expect(result.sentFilterIndexes).toEqual([])
  })

  it('leaves disabled skill and support rows out of the query', async () => {
    const body = await warrantSearchBody([
      buildChip,
      skillChip(BLADEFALL, 'Bladefall', false),
      supportChip(GR_FASTER_CAST, 'Greater Faster Casting (Tier: 3)', BLADEFALL, false),
    ])

    // Only the empty and group the query always carries -- no mercenary group.
    expect(body.query.stats).toEqual([{ type: 'and', filters: [] }])
  })

  it('keeps warrants off the bulk exchange', () => {
    // Map Fragments bulk by default, but a warrant is one specific mercenary --
    // there is no fungible exchange listing for it.
    expect(isBulkExchangeItem('Map Fragments', 'Mercenary Warrant', 'Mercenary Warrant', 'Normal')).toBe(false)
  })
})

describe('searchTrade unenchanted Blueprint NOT Enchant Modifiers', () => {
  const blueprintItem = {
    name: 'Blueprint: Bunker',
    baseType: 'Blueprint: Bunker',
    itemClass: 'Blueprints',
    rarity: 'Normal',
  }

  const wingsChips: StatFilter[] = [
    {
      id: 'heist.heist_wings',
      text: 'Wings Revealed: 3',
      value: 3,
      min: 3,
      max: null,
      enabled: true,
      type: 'heist',
    },
    {
      id: 'heist.heist_max_wings',
      text: 'Total Wings: 3',
      value: 3,
      min: 3,
      max: null,
      enabled: true,
      type: 'heist',
    },
  ]

  const excludeOn: StatFilter = {
    id: 'misc.exclude_enchanted',
    text: 'Exclude Enchanted',
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'misc',
  }

  const excludeOff: StatFilter = { ...excludeOn, enabled: false }

  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(1)
    _setStatEntriesForTests([
      { id: 'pseudo.pseudo_number_of_enchant_mods', text: '# Enchant Modifiers', type: 'pseudo' },
    ])
  })

  it('injects a not group with Enchant Modifiers when Exclude Enchanted is on', async () => {
    await searchTrade('Mirage', blueprintItem, [...wingsChips, excludeOn], {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const notGroup = body.query.stats.find((g) => g.type === 'not')
    expect(notGroup).toBeDefined()
    expect(notGroup?.filters).toEqual([{ id: 'pseudo.pseudo_number_of_enchant_mods', value: {} }])
    // Chip must not leak into heist_filters or misc_filters
    const heist = (body.query.filters as { heist_filters?: CapturedTradeFilterGroup }).heist_filters
    expect(heist?.filters.heist_wings).toEqual({ min: 3 })
    expect(heist?.filters.exclude_enchanted).toBeUndefined()
    const misc = (body.query.filters as { misc_filters?: CapturedTradeFilterGroup }).misc_filters
    expect(misc?.filters.exclude_enchanted).toBeUndefined()
  })

  it('omits the not group when Exclude Enchanted is off', async () => {
    await searchTrade('Mirage', blueprintItem, [...wingsChips, excludeOff], {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.stats.find((g) => g.type === 'not')).toBeUndefined()
  })

  it('omits the not group when the chip is absent (enchanted default)', async () => {
    await searchTrade('Mirage', blueprintItem, wingsChips, {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.stats.find((g) => g.type === 'not')).toBeUndefined()
  })
})

describe('searchTrade plain originator map NOT Elder influence (#556)', () => {
  const mapItem = {
    name: '',
    baseType: 'Map (Tier 16)',
    itemClass: 'Maps',
    rarity: 'Rare',
    zanaMemory: true,
  }

  const originatorChip: StatFilter = {
    id: 'implicit.stat_2696470877',
    text: "Area is Influenced by the Originator's Memories",
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'implicit',
  }

  const excludeOn: StatFilter = {
    id: 'misc.exclude_elder',
    text: 'Exclude Elder',
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'misc',
  }

  const excludeOff: StatFilter = { ...excludeOn, enabled: false }

  beforeEach(() => {
    capturedRequests.length = 0
    _resetRateLimitsForTests()
    setPoeVersion(1)
    // The real catalog flattens this stat: the option is baked into the id and the
    // entry carries no option group. Seeded verbatim so the assertions below prove
    // the id ships bare (a `|N` id paired with value.option matches nothing).
    _setStatEntriesForTests([
      { id: 'implicit.stat_1792283443|2', text: 'Area is influenced by The Elder', type: 'implicit' },
    ])
  })

  it('injects a not group with the bare Elder implicit id when Exclude Elder is on', async () => {
    await searchTrade('Mirage', mapItem, [originatorChip, excludeOn], {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    const notGroup = body.query.stats.find((g) => g.type === 'not')
    expect(notGroup).toBeDefined()
    expect(notGroup?.filters).toEqual([{ id: 'implicit.stat_1792283443|2', value: {} }])
    // The originator implicit still has to reach the and group -- the exclusion narrows
    // the originator market, it does not replace it.
    const andGroup = body.query.stats.find((g) => g.type === 'and')
    expect(andGroup?.filters).toEqual([{ id: 'implicit.stat_2696470877', value: {} }])
    // Chip must not leak into misc_filters
    const misc = (body.query.filters as { misc_filters?: CapturedTradeFilterGroup }).misc_filters
    expect(misc?.filters.exclude_elder).toBeUndefined()
  })

  it('omits the not group when Exclude Elder is off', async () => {
    await searchTrade('Mirage', mapItem, [originatorChip, excludeOff], {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.stats.find((g) => g.type === 'not')).toBeUndefined()
  })

  it('omits the not group when the chip is absent (Elder map, or a plain map)', async () => {
    await searchTrade('Mirage', mapItem, [originatorChip], {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.stats.find((g) => g.type === 'not')).toBeUndefined()
  })

  it('breadcrumbs instead of emitting a broken group when the stat is missing from the catalog', async () => {
    _setStatEntriesForTests([])
    await searchTrade('Mirage', mapItem, [originatorChip, excludeOn], {
      tradeStatus: 'any',
      tradePriceOption: 'chaos_divine',
    })
    const req = capturedRequests.find((r) => r.url.includes('/search/'))
    const body = parseCapturedBody(req)
    expect(body.query.stats.find((g) => g.type === 'not')).toBeUndefined()
  })
})

describe('trade login', () => {
  afterEach(() => {
    setOnTradeLoginChange(null)
    setTradeAuthCookie(null)
  })

  it('reports a change only when logging in or out, after the new value counts', () => {
    const seen: boolean[] = []
    setOnTradeLoginChange(() => seen.push(hasTradeLogin()))
    setTradeAuthCookie(null)
    setTradeAuthCookie('session-1')
    setTradeAuthCookie('session-1')
    setTradeAuthCookie('session-2')
    setTradeAuthCookie(null)
    setTradeAuthCookie(null)
    expect(seen).toEqual([true, false])
  })

  it('a listener that throws does not break the login', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    setOnTradeLoginChange(() => {
      throw new Error('window gone')
    })
    expect(() => setTradeAuthCookie('session-1')).not.toThrow()
    expect(hasTradeLogin()).toBe(true)
    expect(err).toHaveBeenCalledTimes(1)
    err.mockRestore()
  })
})

describe('sendListingAction (Travel to Hideout / Direct Whisper)', () => {
  beforeEach(() => {
    capturedRequests.length = 0
    mockFetchBody = null
    mockWhisperBodies = []
    _resetRateLimitsForTests()
    _resetListingActionsForTests()
    setTradeAuthCookie('logged-in-session')
  })
  afterEach(() => setTradeAuthCookie(null))

  function listing(id: string, extra: Record<string, unknown>) {
    return { id, listing: { account: { name: 'A' }, price: { amount: 1, currency: 'divine' }, ...extra } }
  }

  async function fetchListings(...entries: ReturnType<typeof listing>[]): Promise<void> {
    mockFetchBody = JSON.stringify({ result: entries })
    await fetchMoreListings(
      'query-id',
      entries.map((e) => e.id),
    )
    capturedRequests.length = 0
  }

  const whisperPosts = () => capturedRequests.filter((r) => r.url.endsWith('/whisper'))

  it("posts an instant listing's hideout token the way the trade site does", async () => {
    await fetchListings(listing('h1', { fee: 5, hideout_token: 'token-h1' }))
    expect(await sendListingAction('h1')).toEqual({ status: 'success' })
    expect(whisperPosts()).toHaveLength(1)
    const [post] = whisperPosts()
    expect(post.method).toBe('POST')
    expect(JSON.parse(post.body ?? '')).toEqual({ token: 'token-h1' })
    expect(post.headers?.['X-Requested-With']).toBe('XMLHttpRequest')
    expect(post.headers?.Cookie).toBe('POESESSID=logged-in-session')
  })

  it("posts an in-person listing's whisper token", async () => {
    await fetchListings(listing('w1', { whisper: '@A hi', whisper_token: 'token-w1' }))
    expect(await sendListingAction('w1')).toEqual({ status: 'success' })
    expect(JSON.parse(whisperPosts()[0].body ?? '')).toEqual({ token: 'token-w1' })
  })

  it('asks for a second click on an in-demand listing and sends the continue token with it', async () => {
    await fetchListings(listing('h2', { fee: 5, hideout_token: 'token-h2' }))
    mockWhisperBodies = ['{"continue":"continue-1"}', '{"success":true}']
    expect(await sendListingAction('h2')).toEqual({ status: 'in-demand' })
    // The second click comes later; don't sit out the seed bucket's 5s window here.
    _resetRateLimitsForTests()
    expect(await sendListingAction('h2')).toEqual({ status: 'success' })
    expect(whisperPosts().map((r) => JSON.parse(r.body ?? ''))).toEqual([
      { token: 'token-h2' },
      { token: 'token-h2', continue: 'continue-1' },
    ])
  })

  it("passes GGG's error message through", async () => {
    await fetchListings(listing('h3', { fee: 5, hideout_token: 'token-h3' }))
    mockWhisperBodies = ['{"error":{"code":1,"message":"Resource not found"}}']
    expect(await sendListingAction('h3')).toEqual({ status: 'failed', message: 'Resource not found' })
  })

  it('hands a stale or foreign token to the fallback and forgets it', async () => {
    await fetchListings(listing('h5', { fee: 5, hideout_token: 'token-h5' }))
    mockWhisperBodies = ['{"error":{"code":8,"message":"Unauthorized"}}']
    expect(await sendListingAction('h5')).toBeNull()
    _resetRateLimitsForTests()
    // Forgotten: the next click goes straight to the fallback without another POST.
    expect(await sendListingAction('h5')).toBeNull()
    expect(whisperPosts()).toHaveLength(1)
  })

  // The same code as a stale token, but the token is fine: the hidden trade page would be refused too.
  it("passes on that the seller's league needs you online, and keeps the token for the next click", async () => {
    await fetchListings(listing('h8', { fee: 5, hideout_token: 'token-h8' }))
    mockWhisperBodies = [
      '{"error":{"code":2,"message":"Invalid query; You must be online in the same league as the seller in order to secure and purchase the item"}}',
      '{"success":true}',
    ]
    expect(await sendListingAction('h8')).toEqual({
      status: 'failed',
      message: 'You must be online in the same league as the seller in order to secure and purchase the item',
    })
    _resetRateLimitsForTests()
    expect(await sendListingAction('h8')).toEqual({ status: 'success' })
  })

  it('still hands any other invalid query to the fallback', async () => {
    await fetchListings(listing('h9', { fee: 5, hideout_token: 'token-h9' }))
    mockWhisperBodies = ['{"error":{"code":2,"message":"Invalid query"}}']
    expect(await sendListingAction('h9')).toBeNull()
  })

  it('drops a continue token when a refetch brings a new action token', async () => {
    await fetchListings(listing('h6', { fee: 5, hideout_token: 'token-old' }))
    mockWhisperBodies = ['{"continue":"continue-old"}']
    expect(await sendListingAction('h6')).toEqual({ status: 'in-demand' })
    _resetRateLimitsForTests()
    await fetchListings(listing('h6', { fee: 5, hideout_token: 'token-new' }))
    expect(await sendListingAction('h6')).toEqual({ status: 'success' })
    expect(JSON.parse(whisperPosts()[0].body ?? '')).toEqual({ token: 'token-new' })
  })

  it('turns a non-JSON answer into a readable failure', async () => {
    await fetchListings(listing('h7', { fee: 5, hideout_token: 'token-h7' }))
    mockWhisperBodies = ['<html>Just a moment...</html>']
    expect(await sendListingAction('h7')).toEqual({
      status: 'failed',
      message: 'The trade site sent an unexpected answer',
    })
  })

  it('leaves listings without a token, or a dropped login, to the fallback', async () => {
    await fetchListings(listing('p1', { fee: 5 }), listing('h4', { fee: 5, hideout_token: 'token-h4' }))
    expect(await sendListingAction('p1')).toBeNull()
    expect(await sendListingAction('never-fetched')).toBeNull()
    setTradeAuthCookie(null)
    expect(await sendListingAction('h4')).toBeNull()
    expect(whisperPosts()).toHaveLength(0)
  })
})
