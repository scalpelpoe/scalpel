import { beforeEach, describe, expect, it, vi } from 'vitest'

// Golden test: the body searchTrade POSTs is captured through the mocked net layer.
// Same fixtures later feed buildTradeQuery, which must reproduce it byte for byte.
const capturedRequests: Array<{ url: string; method: string; body?: string }> = []

vi.mock('electron', () => ({
  ipcMain: { on: vi.fn(), handle: vi.fn(), removeListener: vi.fn() },
  app: { userAgentFallback: 'Scalpel-Test/1.0', on: vi.fn(), isReady: () => false },
  net: {
    request: vi.fn((opts: { url: string; method: string }) => {
      const entry = { url: opts.url, method: opts.method } as { url: string; method: string; body?: string }
      capturedRequests.push(entry)
      let responseCb: ((resp: unknown) => void) | null = null
      return {
        on: (event: string, cb: unknown) => {
          if (event === 'response') responseCb = cb as typeof responseCb
        },
        setHeader: vi.fn(),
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
            ;(dataCb as ((chunk: unknown) => void) | null)?.('{"result":[],"total":0,"id":"q"}')
            ;(endCb as (() => void) | null)?.()
          })
        }),
      }
    }),
  },
}))

vi.mock('./stat-matcher', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>
  return { ...actual, ensureStatsLoaded: vi.fn().mockResolvedValue(undefined) }
})

import { setPoeVersion } from '../game-state'
import { parseItemText } from './clipboard'
import { defensesFromPoeItem, itemInfoFromPoeItem, tradeItemFromPoeItem } from './item-info'
import { _setStatEntriesForTests, matchItemMods } from './stat-matcher'
import { applyTimelessSearch } from './stat-matcher/producers/timeless'
import { _resetRateLimitsForTests, buildTradeQuery, type StatFilter, searchTrade, type TradeQueryItem } from './trade'
import { bodyArmourText, FIXTURES, ringText, STAT_ENTRIES } from './__fixtures__/poe2-trade-items'

function filtersFor(text: string) {
  const item = parseItemText(text)!
  const filters = matchItemMods(
    item.explicits,
    item.implicits,
    defensesFromPoeItem(item),
    itemInfoFromPoeItem(item),
    item.advancedMods,
    90,
  )
  return { item, filters }
}

beforeEach(() => {
  setPoeVersion(2)
  _setStatEntriesForTests(STAT_ENTRIES)
  capturedRequests.length = 0
  _resetRateLimitsForTests()
})

describe('searchTrade POST body (golden)', () => {
  for (const [name, text] of Object.entries(FIXTURES)) {
    it(`posts the golden body: ${name}`, async () => {
      const { item, filters } = filtersFor(text)
      await searchTrade(
        'Fate of the Vaal',
        {
          name: item.name,
          baseType: item.baseType,
          itemClass: item.itemClass,
          rarity: item.rarity,
          armour: item.armour,
          evasion: item.evasion,
          energyShield: item.energyShield,
          ward: item.ward,
          block: item.block,
          vaalGem: item.vaalGem,
        },
        filters,
        { loggedIn: false },
      )
      const req = capturedRequests.find((r) => r.url.includes('/search/'))
      expect(JSON.stringify(JSON.parse(req!.body!), null, 2)).toMatchSnapshot()
    })
  }
})

describe('PoE2 fracture queries', () => {
  const ring = (line: string, tier: number, rarity = 'Rare') => {
    _setStatEntriesForTests([
      ...STAT_ENTRIES,
      { id: 'fractured.stat_life', text: '# to maximum Life', type: 'fractured' },
      { id: 'explicit.stat_ignite', text: '#% reduced Ignite Duration on you', type: 'explicit' },
      { id: 'fractured.stat_ignite', text: '#% reduced Ignite Duration on you', type: 'fractured' },
    ])
    const copy = `${ringText.split('{ Prefix Modifier')[0]}{ Fractured Prefix Modifier "Test" (Tier: ${tier}) }\n${line}`
    const { item, filters } = filtersFor(copy.replace('Rarity: Rare', `Rarity: ${rarity}`))
    return JSON.stringify(buildTradeQuery(tradeItemFromPoeItem(item), filters, { loggedIn: false }).body)
  }
  const LIFE = '+136(120-139) to maximum Life'
  const IGNITE = '46(41-50)% reduced Ignite Duration on you'

  it('requires a fractured listing for a chase fracture', () => {
    const query = ring(LIFE, 1)
    expect(query).toContain('fractured.stat_life')
    expect(query).toContain('fractured_item')
    expect(query).not.toContain('explicit.stat_life')
  })

  it('leaves a junk fracture and the fractured chip out of the search', () => {
    expect(ring(IGNITE, 1)).not.toMatch(/fractured|stat_ignite/)
  })

  it('never requires a fractured listing for an ordinary one', () => {
    expect(ring(LIFE, 6)).not.toContain('fractured')
  })

  it('still requires it on a magic item', () => {
    expect(ring(IGNITE, 1, 'Magic')).toContain('fractured.stat_ignite')
  })
})

describe('buildTradeQuery', () => {
  for (const [name, text] of Object.entries(FIXTURES)) {
    it(`builds the same body searchTrade posts: ${name}`, () => {
      // Same filters as the golden block above (both come from filtersFor, which uses the
      // production item-info mapping), so only the query construction is under comparison.
      const { item, filters } = filtersFor(text)
      const { body } = buildTradeQuery(tradeItemFromPoeItem(item), filters, { loggedIn: false })
      expect(JSON.stringify(JSON.parse(JSON.stringify(body)), null, 2)).toMatchSnapshot()
    })
  }
})

describe('a fractured mod and a hybrid sharing its stat', () => {
  const mace = [
    'Item Class: Two Hand Maces',
    'Rarity: Rare',
    'Fate Thresher',
    'Massive Greathammer',
    '--------',
    'Sockets: S S ',
    '--------',
    'Item Level: 82',
    '--------',
    '{ Fractured Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical, Attack }',
    '178(170-179)% increased Physical Damage',
    '{ Desecrated Prefix Modifier "Emperor\'s" (Tier: 2) — Damage, Physical, Attack }',
    '71(65-74)% increased Physical Damage',
    '+165(150-174) to Accuracy Rating',
    '--------',
    'Fractured Item',
  ].join('\n')

  it('searches the sum trade indexes, and keeps the rolls that make it up', () => {
    const { item, filters } = filtersFor(mace)
    expect(filters.find((f) => f.type === 'fractured')).toMatchObject({ value: 178, modTier: 1, enabled: true })
    expect(filters.find((f) => f.id === 'explicit.stat_phys')).toMatchObject({
      value: 249,
      min: 224,
      mergedRolls: [
        { value: 178, tier: 1 },
        { value: 71, tier: 2 },
      ],
    })
    const query = JSON.stringify(buildTradeQuery(tradeItemFromPoeItem(item), filters, { loggedIn: false }).body)
    expect(query).toContain('{"id":"fractured.stat_phys","value":{"min":160}}')
    expect(query).toContain('{"id":"explicit.stat_phys","value":{"min":224}}')
  })

  it('can search its augmentable sockets', () => {
    const { item, filters } = filtersFor(mace)
    const rows = filters.map((f) => (f.id === 'socket.rune_sockets' ? { ...f, enabled: true } : f))
    expect(rows.find((f) => f.id === 'socket.rune_sockets')?.text).toBe('2 Augmentable Sockets')
    const query = JSON.stringify(buildTradeQuery(tradeItemFromPoeItem(item), rows, { loggedIn: false }).body)
    expect(query).toContain('"rune_sockets":{"min":2}')
  })
})

// 3.30 Viscera: trade indexes every tier of a part under the bare base ("Pocked
// Leg") and answers "Unknown item base type" to the prefixed name, and the roll
// lives on an implicit.* id.
describe('buildTradeQuery: PoE1 Viscera', () => {
  const lesserPockedLeg = [
    'Item Class: Viscera',
    'Lesser Pocked Leg',
    '--------',
    'Lower Limb',
    '--------',
    'Item Level: 34',
    '--------',
    '{ Implicit Modifier }',
    '25(20-30)% increased Armour from Equipped Helmet and Gloves',
    '--------',
    'Take this to the Wickerman in a town or hideout to attach it.',
  ].join('\n')

  beforeEach(() => {
    setPoeVersion(1)
    _setStatEntriesForTests([
      {
        id: 'implicit.stat_791154540',
        text: '#% increased Armour from Equipped Helmet and Gloves',
        type: 'implicit',
      },
    ])
  })

  it('searches the bare base type with the roll as an implicit stat', () => {
    const { item, filters } = filtersFor(lesserPockedLeg)
    const { body } = buildTradeQuery(tradeItemFromPoeItem(item), filters, { loggedIn: false })
    const query = body.query as {
      type?: unknown
      stats: Array<{ filters?: Array<{ id: string; value?: { min?: number } }> }>
    }

    expect(query.type).toBe('Pocked Leg')
    const statFilters = query.stats.flatMap((g) => g.filters ?? [])
    expect(statFilters.map((f) => f.id)).toEqual(['implicit.stat_791154540'])
    // On by default, at the rolled value like every other implicit chip.
    expect(statFilters[0].value?.min).toBe(25)
  })
})

describe('buildTradeQuery: PoE1 Timeless Jewel', () => {
  // The seed line is fed straight to the matcher: real copies deliver it through the
  // advanced mods, and a basic copy's seed section has no +/% roll for the clipboard
  // parser to tell it apart from flavour text.
  const item = { name: 'Glorious Vanity', baseType: 'Timeless Jewel', itemClass: 'Jewels', rarity: 'Unique' }
  const chips = () =>
    matchItemMods(
      ['Bathed in the blood of 7421 sacrificed in the name of Doryani', 'Passives in radius are Conquered by the Vaal'],
      [],
      undefined,
      {
        ...item,
        sockets: '',
        linkedSockets: 0,
        quality: 0,
        itemLevel: 86,
        gemLevel: 0,
        corrupted: false,
        mirrored: false,
      },
    )

  type StatGroup = { type: string; filters: Array<{ id: string; value?: { min?: number; max?: number } }> }
  const timelessGroups = (filters: ReturnType<typeof matchItemMods>) =>
    (buildTradeQuery(item, filters, { loggedIn: false }).body.query.stats as StatGroup[]).filter((g) =>
      g.filters.some((f) => f.id.startsWith('explicit.pseudo_timeless_jewel_')),
    )

  beforeEach(() => {
    setPoeVersion(1)
    _setStatEntriesForTests([])
  })

  it('seed (default): the seed under any leader', () => {
    for (const filters of [chips(), applyTimelessSearch(chips(), 'seed')]) {
      const groups = timelessGroups(filters)
      expect(groups).toHaveLength(1)
      expect(groups[0].type).toBe('count')
      expect(groups[0].filters.map((f) => f.id)).toContain('explicit.pseudo_timeless_jewel_xibaqua')
      expect(groups[0].filters.every((f) => f.value?.min === 7421 && f.value?.max === 7421)).toBe(true)
    }
  })

  it('leader: own leader at any seed', () => {
    expect(timelessGroups(applyTimelessSearch(chips(), 'leader'))).toEqual([
      { type: 'and', filters: [{ id: 'explicit.pseudo_timeless_jewel_doryani', value: {} }] },
    ])
  })

  it('both: seed + own leader', () => {
    expect(timelessGroups(applyTimelessSearch(chips(), 'both'))).toEqual([
      {
        type: 'and',
        filters: [{ id: 'explicit.pseudo_timeless_jewel_doryani', value: { min: 7421, max: 7421 } }],
      },
    ])
  })
})

describe('buildTradeQuery: PoE2 Timeless Jewel', () => {
  const kalguur = '\nPassives in radius are Conquered by the Kalguur'
  const abyssals = '\nPassives in radius are Conquered by the Abyssals\nDesecration makes this item unstable'
  const CATALOG = [
    ['21', `Remembrancing # songworthy deeds by the line of Vorana${kalguur}`],
    ['22', `Remembrancing # songworthy deeds by the line of Medved${kalguur}`],
    ['23', `Remembrancing # songworthy deeds by the line of Olroth${kalguur}`],
    ['24', `Glorifying the defilement of # souls in tribute to Amanamu${abyssals}`],
    ['25', `Glorifying the defilement of # souls in tribute to Kulemak${abyssals}`],
    ['26', `Glorifying the defilement of # souls in tribute to Kurgal${abyssals}`],
    ['27', `Glorifying the defilement of # souls in tribute to Tecrod${abyssals}`],
    ['28', `Glorifying the defilement of # souls in tribute to Ulaman${abyssals}`],
  ].map(([n, text]) => ({ id: `explicit.stat_3418580811|${n}`, text, type: 'explicit' }))

  const jewelText = (name: string, modLines: string[]) =>
    [
      'Item Class: Jewels',
      'Rarity: Unique',
      name,
      'Timeless Jewel',
      '--------',
      'Limited to: 1 Historic',
      'Radius: Very Large',
      '--------',
      'Item Level: 83',
      '--------',
      '{ Unique Modifier }',
      'Historic — Unscalable Value',
      ...modLines,
      '--------',
      'They believed themselves courageous and selfless,',
      'but that bravery became the doom at their door.',
      '--------',
      'Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.',
    ].join('\n')

  const heroicTragedy = (leader: string) =>
    jewelText('Heroic Tragedy', [
      `Remembrancing 4070(100-8000) songworthy deeds by the line of ${leader}(Vorana-Olroth)`,
      'Passives in radius are Conquered by the Kalguur — Unscalable Value',
    ])
  const undyingHate = (leader: string) =>
    jewelText('Undying Hate', [
      `Glorifying the defilement of 4070(100-8000) souls in tribute to ${leader}(Amanamu-Ulaman)`,
      'Passives in radius are Conquered by the Abyssals — Unscalable Value',
      'Desecration makes this item unstable — Unscalable Value',
    ])

  const statGroups = (text: string, mode: 'seed' | 'leader' | 'both') => {
    const { item, filters } = filtersFor(text)
    return buildTradeQuery(tradeItemFromPoeItem(item), applyTimelessSearch(filters, mode), { loggedIn: false }).body
      .query.stats
  }
  const id = (n: number) => `explicit.stat_3418580811|${n}`
  const seed = { min: 4070, max: 4070 }

  beforeEach(() => _setStatEntriesForTests(CATALOG))

  it.each([
    ['Heroic Tragedy', heroicTragedy('Medved'), 22, [22, 21, 23]],
    ['Heroic Tragedy (Olroth, PoE2 only)', heroicTragedy('Olroth'), 23, [23, 21, 22]],
    ['Undying Hate', undyingHate('Kurgal'), 26, [26, 24, 25, 27, 28]],
    ['Undying Hate (Kulemak, PoE2 only)', undyingHate('Kulemak'), 25, [25, 24, 26, 27, 28]],
  ])('%s searches the PoE2 stat ids', (_name, text, own, family) => {
    expect(statGroups(text, 'seed')).toEqual([
      { type: 'count', filters: family.map((n) => ({ id: id(n), value: seed })), value: { min: 1 } },
    ])
    expect(statGroups(text, 'leader')).toEqual([{ type: 'and', filters: [{ id: id(own), value: {} }] }])
    expect(statGroups(text, 'both')).toEqual([{ type: 'and', filters: [{ id: id(own), value: seed }] }])
  })

  it.each([
    ['Heroic Tragedy', heroicTragedy('Medved')],
    ['Undying Hate', undyingHate('Kurgal')],
  ])('%s shows the seed only as timeless chips', (_name, text) => {
    expect(filtersFor(text).filters.filter((f) => f.type === 'explicit')).toEqual([])
  })
})

describe('buildTradeQuery: sentFilterIndexes', () => {
  const rareRing = { name: '', baseType: 'Gold Ring', itemClass: 'Rings', rarity: 'Rare' }
  const mageblood = { name: 'Mageblood', baseType: 'Heavy Belt', itemClass: 'Belts', rarity: 'Unique' }
  const timelessJewel = { name: 'Glorious Vanity', baseType: 'Timeless Jewel', itemClass: 'Jewels', rarity: 'Unique' }
  const chart = {
    name: 'Fecund Coral Forest Chart',
    baseType: 'Coral Forest Chart',
    itemClass: 'Chart',
    rarity: 'Magic',
  }

  const row = (id: string, type: string, extra: Partial<StatFilter> = {}): StatFilter => ({
    id,
    text: id,
    value: 10,
    min: 10,
    max: null,
    enabled: true,
    type,
    ...extra,
  })
  const unid = () => row('misc.identified', 'misc', { text: 'Unidentified', value: null, min: null })
  const addsEle = () =>
    row('pseudo.pseudo_adds_elemental_damage', 'pseudo', {
      weightFilters: [{ id: 'explicit.stat_fire_add' }, { id: 'explicit.stat_cold_add' }],
    })
  const legacy = (n: number) => row(`explicit.stat_264262054|${n}`, 'mageblood-legacy', { value: null, min: null })
  const timeless = () =>
    row('timeless-any', 'timeless', {
      min: 7421,
      max: 7421,
      timelessLeaders: ['explicit.pseudo_timeless_jewel_doryani', 'explicit.pseudo_timeless_jewel_xibaqua'],
    })
  const dup = (n: number, enabled = true) => row('mageblood-duplicates', 'mageblood-dup', { value: n, min: n, enabled })
  const chip = (id: string, extra: Partial<StatFilter> = {}) =>
    row(id, 'misc', { value: null, min: null, enabled: false, ...extra })
  const bow = { name: '', baseType: 'Recurve Bow', itemClass: 'Bows', rarity: 'Rare' }
  const blueprint = { name: '', baseType: 'Blueprint: Bunker', itemClass: 'Blueprints', rarity: 'Rare' }
  const originatorMap = { name: '', baseType: 'Map (Tier 16)', itemClass: 'Maps', rarity: 'Rare' }
  const scryingOrb = {
    name: 'Scrying Orb',
    baseType: 'Scrying Orb',
    itemClass: 'Stackable Currency',
    rarity: 'Currency',
  }
  const runedUnique = {
    name: 'Eventide Petals',
    baseType: 'Runemastered Veridical Chain',
    itemClass: 'Amulets',
    rarity: 'Unique',
  }
  const runedRare = { name: '', baseType: 'Runeforged Veridical Chain', itemClass: 'Amulets', rarity: 'Rare' }

  // `sent` lists the ids of the sent rows, one per row: an unsent row sharing a sent row's id
  // would show up as a repeat.
  const cases: Array<{
    name: string
    item: TradeQueryItem
    filters: StatFilter[]
    loggedIn?: boolean
    version?: 1 | 2
    stats?: Parameters<typeof _setStatEntriesForTests>[0]
    sent: string[]
  }> = [
    {
      name: 'enabled stat is sent',
      item: rareRing,
      filters: [row('explicit.stat_a', 'explicit')],
      sent: ['explicit.stat_a'],
    },
    {
      name: 'disabled stat is not sent',
      item: rareRing,
      filters: [row('explicit.stat_a', 'explicit', { enabled: false })],
      sent: [],
    },
    { name: 'weighted pseudo, logged out: not sent', item: rareRing, filters: [addsEle()], loggedIn: false, sent: [] },
    {
      name: 'weighted pseudo, logged in: sent',
      item: rareRing,
      filters: [addsEle()],
      loggedIn: true,
      sent: ['pseudo.pseudo_adds_elemental_damage'],
    },
    { name: 'timeless on identified: sent', item: timelessJewel, filters: [timeless()], sent: ['timeless-any'] },
    {
      name: 'timeless on unid: not sent',
      item: timelessJewel,
      filters: [timeless(), unid()],
      sent: ['misc.identified'],
    },
    {
      name: 'Mageblood legacy on identified: sent',
      item: mageblood,
      filters: [legacy(1), legacy(5), legacy(7), legacy(14)],
      sent: [
        'explicit.stat_264262054|1',
        'explicit.stat_264262054|5',
        'explicit.stat_264262054|7',
        'explicit.stat_264262054|14',
      ],
    },
    {
      name: 'Mageblood legacy + duplicates on unid: not sent',
      item: mageblood,
      filters: [legacy(14), row('mageblood-duplicates', 'mageblood-dup', { value: 3, min: 3 }), unid()],
      sent: ['misc.identified'],
    },
    {
      name: 'Mageblood duplicates chip shaping the query: sent',
      item: mageblood,
      filters: [legacy(14), row('mageblood-duplicates', 'mageblood-dup', { value: 3, min: 3 })],
      sent: ['explicit.stat_264262054|14', 'mageblood-duplicates'],
    },
    {
      name: "corrupted chip on 'any': not sent",
      item: rareRing,
      filters: [row('misc.corrupted', 'misc', { enabled: false, chipState: undefined })],
      sent: [],
    },
    {
      name: "corrupted chip on 'no': sent",
      item: rareRing,
      filters: [row('misc.corrupted', 'misc', { enabled: false, chipState: 'no' })],
      sent: ['misc.corrupted'],
    },
    {
      name: 'unticked unid chip: sent (asks for identified)',
      item: rareRing,
      filters: [row('misc.identified', 'misc', { enabled: false })],
      sent: ['misc.identified'],
    },
    {
      name: 'veiled chip on unid: not sent',
      item: rareRing,
      filters: [row('misc.veiled', 'misc', { chipState: 'yes' }), unid()],
      sent: ['misc.identified'],
    },
    {
      name: 'veiled chip on identified: sent',
      item: rareRing,
      filters: [row('misc.veiled', 'misc', { chipState: 'yes' })],
      sent: ['misc.veiled'],
    },
    {
      name: 'defence filter with no trade key: not sent',
      item: rareRing,
      filters: [row('defence.nonsense', 'defence'), row('defence.armour', 'defence')],
      sent: ['defence.armour'],
    },
    {
      name: 'basetype overridden by a chart zone: only the zone is sent',
      item: chart,
      filters: [
        row('misc.basetype', 'misc', { text: 'Coral Forest Chart' }),
        row('misc.chart_zone', 'misc', { text: 'Sea Pillars' }),
      ],
      sent: ['misc.chart_zone'],
    },
    {
      name: 'unknown chart zone: not sent, the basetype stays',
      item: chart,
      filters: [
        row('misc.basetype', 'misc', { text: 'Coral Forest Chart' }),
        row('misc.chart_zone', 'misc', { text: '__no_such_zone__' }),
      ],
      sent: ['misc.basetype'],
    },
    {
      name: 'weapon DPS: known key sent, unknown key not',
      item: bow,
      filters: [row('weapon.pdps', 'weapon'), row('weapon.nonsense', 'weapon')],
      sent: ['weapon.pdps'],
    },
    {
      name: 'sockets: the last writer of `sockets` is sent, links sent',
      item: bow,
      filters: [
        row('socket.white_sockets', 'socket', { value: 2, min: 4 }),
        row('socket.sockets', 'socket', { min: 4 }),
        row('socket.links', 'socket', { min: 5 }),
      ],
      sent: ['socket.sockets', 'socket.links'],
    },
    {
      name: 'rune sockets: sent with a bound, not without',
      item: bow,
      filters: [row('socket.rune_sockets', 'socket', { min: 2 })],
      sent: ['socket.rune_sockets'],
    },
    {
      name: 'rune sockets without a bound: not sent',
      item: bow,
      filters: [row('socket.rune_sockets', 'socket', { min: null, max: null })],
      sent: [],
    },
    {
      name: 'heist job: sent',
      item: blueprint,
      filters: [row('heist.heist_engineering', 'heist')],
      sent: ['heist.heist_engineering'],
    },
    {
      name: 'map props: real key sent, display-only not',
      item: originatorMap,
      filters: [row('map.map_iiq', 'map'), row('map.map_display_only', 'map')],
      sent: ['map.map_iiq'],
    },
    {
      name: 'rarity chip: sent',
      item: rareRing,
      filters: [row('misc.rarity', 'misc', { text: 'Rare' })],
      sent: ['misc.rarity'],
    },
    {
      name: 'PoE2 ilvl + quality go to type_filters: sent',
      item: rareRing,
      filters: [row('misc.ilvl', 'misc'), row('misc.quality', 'misc')],
      sent: ['misc.ilvl', 'misc.quality'],
    },
    {
      name: 'PoE1 ilvl + quality + influences in misc_filters: sent',
      item: rareRing,
      version: 1,
      filters: [
        row('misc.ilvl', 'misc'),
        row('misc.quality', 'misc'),
        row('misc.influence_elder', 'misc'),
        row('misc.influence_searing_exarch', 'misc'),
        row('misc.influence_eater_of_worlds', 'misc'),
        row('misc.influence_nonsense', 'misc'),
      ],
      sent: [
        'misc.ilvl',
        'misc.quality',
        'misc.influence_elder',
        'misc.influence_searing_exarch',
        'misc.influence_eater_of_worlds',
      ],
    },
    {
      name: 'level requirement: sent',
      item: rareRing,
      filters: [row('misc.req_level', 'misc')],
      sent: ['misc.req_level'],
    },
    {
      name: 'ultimatum: sent with an option, not without',
      item: { name: '', baseType: 'Inscribed Ultimatum', itemClass: 'Inscribed Ultimatum', rarity: 'Normal' },
      filters: [
        row('ultimatum.reward', 'ultimatum', { option: 'DoubleCurrency' }),
        row('ultimatum.challenge', 'ultimatum'),
      ],
      sent: ['ultimatum.reward'],
    },
    {
      name: 'fractured chip: sent on yes, not on any',
      item: rareRing,
      filters: [chip('misc.fractured', { chipState: 'yes' })],
      sent: ['misc.fractured'],
    },
    { name: "fractured chip on 'any': not sent", item: rareRing, filters: [chip('misc.fractured')], sent: [] },
    {
      name: 'misc and map pseudo chips ride the and group: sent',
      item: rareRing,
      filters: [
        row('pseudo.pseudo_number_of_empty_prefix_mods', 'misc'),
        row('pseudo.pseudo_map_more_scarab_drops', 'map'),
      ],
      sent: ['pseudo.pseudo_number_of_empty_prefix_mods', 'pseudo.pseudo_map_more_scarab_drops'],
    },
    {
      name: 'scrying area: sent when it resolves',
      item: scryingOrb,
      version: 1,
      filters: [row('misc.scrying_area', 'misc', { text: 'Dunes' })],
      sent: ['misc.scrying_area'],
    },
    {
      name: 'unknown scrying area: not sent',
      item: scryingOrb,
      version: 1,
      filters: [row('misc.scrying_area', 'misc', { text: '__nowhere__' })],
      sent: [],
    },
    {
      name: 'unique rune base, ticked: sent',
      item: runedUnique,
      filters: [row('misc.rune_base', 'misc', { text: 'Runemastered' })],
      sent: ['misc.rune_base'],
    },
    {
      name: 'unique rune base, unticked: not sent',
      item: runedUnique,
      filters: [row('misc.rune_base', 'misc', { text: 'Runemastered', enabled: false })],
      sent: [],
    },
    {
      name: 'basetype + rune base: both sent',
      item: runedRare,
      filters: [
        row('misc.basetype', 'misc', { text: 'Veridical Chain' }),
        row('misc.rune_base', 'misc', { text: 'Runeforged' }),
      ],
      sent: ['misc.basetype', 'misc.rune_base'],
    },
    {
      name: 'timeless, one leader: sent',
      item: timelessJewel,
      filters: [
        row('explicit.pseudo_timeless_jewel_doryani', 'timeless', {
          timelessLeaders: ['explicit.pseudo_timeless_jewel_doryani'],
        }),
      ],
      sent: ['explicit.pseudo_timeless_jewel_doryani'],
    },
    {
      name: 'Mageblood 4+0: legacies sent, a zero duplicates chip not',
      item: mageblood,
      filters: [legacy(1), legacy(5), legacy(7), legacy(14), dup(0)],
      sent: [
        'explicit.stat_264262054|1',
        'explicit.stat_264262054|5',
        'explicit.stat_264262054|7',
        'explicit.stat_264262054|14',
      ],
    },
    {
      name: 'Mageblood 2+2: duplicates count group sent',
      item: mageblood,
      filters: [legacy(1), legacy(5), dup(2)],
      sent: ['explicit.stat_264262054|1', 'explicit.stat_264262054|5', 'mageblood-duplicates'],
    },
    {
      name: 'Mageblood 3+1: duplicates count group sent',
      item: mageblood,
      filters: [legacy(1), legacy(5), legacy(7), dup(1)],
      sent: [
        'explicit.stat_264262054|1',
        'explicit.stat_264262054|5',
        'explicit.stat_264262054|7',
        'mageblood-duplicates',
      ],
    },
    {
      name: 'Mageblood hard case: legacies present-only, duplicates not sent',
      item: mageblood,
      filters: [legacy(1), legacy(5), dup(1)],
      sent: ['explicit.stat_264262054|1', 'explicit.stat_264262054|5'],
    },
    {
      name: 'exclude elder: sent when the Elder stat resolves',
      item: originatorMap,
      version: 1,
      stats: [{ id: 'implicit.stat_1792283443|2', text: 'Area is influenced by The Elder', type: 'implicit' }],
      filters: [row('misc.exclude_elder', 'misc')],
      sent: ['misc.exclude_elder'],
    },
    {
      name: 'exclude elder without the Elder stat: not sent',
      item: originatorMap,
      version: 1,
      stats: [],
      filters: [row('misc.exclude_elder', 'misc')],
      sent: [],
    },
    {
      name: 'exclude enchanted: sent when the pseudo resolves',
      item: blueprint,
      version: 1,
      stats: [{ id: 'pseudo.pseudo_number_of_enchant_mods', text: '# Enchant Modifiers', type: 'pseudo' }],
      filters: [row('misc.exclude_enchanted', 'misc')],
      sent: ['misc.exclude_enchanted'],
    },
    {
      name: 'exclude enchanted without the pseudo: not sent',
      item: blueprint,
      version: 1,
      stats: [],
      filters: [row('misc.exclude_enchanted', 'misc')],
      sent: [],
    },
    {
      name: 'Shako-style twin on one id: only the enabled row is sent',
      item: { name: 'Forbidden Shako', baseType: 'Great Crown', itemClass: 'Helmets', rarity: 'Unique' },
      filters: [row('explicit.stat_support', 'explicit'), row('explicit.stat_support', 'explicit', { enabled: false })],
      sent: ['explicit.stat_support'],
    },
  ]

  for (const c of cases) {
    it(c.name, () => {
      if (c.version) setPoeVersion(c.version)
      if (c.stats) _setStatEntriesForTests(c.stats)
      const { sentFilterIndexes } = buildTradeQuery(c.item, c.filters, { loggedIn: c.loggedIn ?? false })
      expect(sentFilterIndexes.map((i) => c.filters[i].id)).toEqual(c.sent)
    })
  }

  it('lists indexes in statFilters order', () => {
    const filters = [
      row('explicit.stat_b', 'explicit'),
      row('explicit.stat_c', 'explicit', { enabled: false }),
      row('misc.identified', 'misc', { enabled: false }),
      row('explicit.stat_a', 'explicit'),
    ]
    expect(buildTradeQuery(rareRing, filters, { loggedIn: false }).sentFilterIndexes).toEqual([0, 2, 3])
  })

  it('Shako-style twin: the index of the enabled row only, whichever comes first', () => {
    const filters = [
      row('explicit.stat_support', 'explicit', { enabled: false }),
      row('explicit.stat_support', 'explicit'),
    ]
    expect(buildTradeQuery(rareRing, filters, { loggedIn: false }).sentFilterIndexes).toEqual([1])
  })

  it('one support id under two skills, one ticked, logged in: only the ticked row', () => {
    const warrant = {
      name: 'Mercenary Warrant',
      baseType: 'Mercenary Warrant',
      itemClass: 'Map Fragments',
      rarity: 'Normal',
    }
    const skill = (id: string) => row(id, 'mercenary', { value: null, min: null })
    const support = (skillId: string, enabled: boolean) =>
      row('mercenary.support_8607', 'mercenary', { value: null, min: null, enabled, mercenarySkillId: skillId })
    const filters = [
      skill('mercenary.skill_37202'),
      support('mercenary.skill_37202', false),
      skill('mercenary.skill_59477'),
      support('mercenary.skill_59477', true),
    ]
    expect(buildTradeQuery(warrant, filters, { loggedIn: true }).sentFilterIndexes).toEqual([0, 2, 3])
  })

  // Invariant over the golden fixtures: every reported index is a real input row, no repeats.
  for (const [name, text] of Object.entries(FIXTURES)) {
    for (const loggedIn of [false, true]) {
      it(`reports in-range indexes, ascending, once each: ${name} (loggedIn ${loggedIn})`, () => {
        const { item, filters } = filtersFor(text)
        const { sentFilterIndexes } = buildTradeQuery(tradeItemFromPoeItem(item), filters, { loggedIn })
        for (const i of sentFilterIndexes) expect(i >= 0 && i < filters.length).toBe(true)
        expect(sentFilterIndexes).toEqual([...new Set(sentFilterIndexes)].sort((a, b) => a - b))
        // Every enabled plain stat row reaches the query on an identified item.
        if (!filters.some((f) => f.id === 'misc.identified' && f.enabled)) {
          filters.forEach((f, i) => {
            if (f.enabled && (f.type === 'explicit' || f.type === 'implicit')) expect(sentFilterIndexes).toContain(i)
          })
        }
      })
    }
  }
})

describe('item-info mapping', () => {
  it('maps parsed item fields into the item info and defences', () => {
    const ring = parseItemText(ringText)!
    expect(itemInfoFromPoeItem(ring)).toMatchObject({
      itemLevel: 83,
      rarity: 'Rare',
      itemClass: 'Rings',
      baseType: 'Gold Ring',
    })
    const armour = parseItemText(bodyArmourText)!
    expect(defensesFromPoeItem(armour)).toEqual({
      armour: 0,
      evasion: 542,
      energyShield: 203,
      ward: 0,
      block: 0,
    })
  })
})
