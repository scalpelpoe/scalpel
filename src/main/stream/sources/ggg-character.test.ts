import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validateSnapshot } from '@scalpel/stream-contract'
import { describe, expect, it } from 'vitest'
import { ninjaItemText } from '@shared/ninja-item-text'
import { normalizeCharacter } from '../normalize'
import {
  GggCharacterResponseSchema,
  gggClassName,
  gggItemData,
  gggToNinjaCharacter,
  parseGggCharacterResponse,
} from './ggg-character'
import { NinjaCharacterSchema } from './ninja-types'

/** Every key GGG's API reference documents on `Item` (developer/docs/reference, read
 *  2026-12-09). The fixture is cut down to these, so a field Scalpel reads that GGG does
 *  not serve makes the parity test below fail. */
const GGG_ITEM_KEYS = new Set([
  'realm',
  'verified',
  'w',
  'h',
  'icon',
  'support',
  'stackSize',
  'maxStackSize',
  'stackSizeText',
  'iconTierText',
  'iconStackLevel',
  'league',
  'id',
  'gemSockets',
  'influences',
  'elder',
  'shaper',
  'searing',
  'tangled',
  'memoryItem',
  'mutated',
  'abyssJewel',
  'delve',
  'fractured',
  'synthesised',
  'sockets',
  'socketedItems',
  'name',
  'typeLine',
  'baseType',
  'rarity',
  'identified',
  'itemLevel',
  'unidentifiedTier',
  'ilvl',
  'note',
  'forum_note',
  'lockedToCharacter',
  'lockedToAccount',
  'duplicated',
  'split',
  'corrupted',
  'doubleCorrupted',
  'sanctified',
  'unmodifiable',
  'unmodifiableExceptChaos',
  'properties',
  'notableProperties',
  'requirements',
  'weaponRequirements',
  'supportGemRequirements',
  'additionalProperties',
  'tamedBeastProperties',
  'nextLevelRequirements',
  'grantedSkills',
  'secDescrText',
  'utilityMods',
  'enchantMods',
  'runeMods',
  'scourgeMods',
  'implicitMods',
  'explicitMods',
  'bondedMods',
  'crucibleMods',
  'cosmeticMods',
  'veiledMods',
  'veiled',
  'desecrated',
  'gemTabs',
  'gemBackground',
  'gemSkill',
  'descrText',
  'flavourText',
  'flavourTextNote',
  'isRelic',
  'replica',
  'frameTypeId',
  'artFilename',
  'x',
  'y',
  'inventoryId',
  'socket',
  'socketedIcon',
]) // prettier-ignore

type Json = Record<string, unknown>

/** The recorded poe.ninja item as GGG serves it today: documented keys only, the deprecated
 *  numeric `frameType` gone, and the per-kind mod arrays folded into flagged ItemMods. */
function asGggItem(item: Json): Json {
  const out: Json = {}
  for (const [key, value] of Object.entries(item)) {
    if (!GGG_ITEM_KEYS.has(key) || value === null) continue
    out[key] = value
  }
  const texts = (key: string): string[] => (Array.isArray(item[key]) ? (item[key] as string[]) : [])
  out.implicitMods = texts('implicitMods').map((description) => ({ description }))
  out.explicitMods = [
    ...texts('explicitMods').map((description) => ({ description })),
    ...texts('craftedMods').map((description) => ({ description, flags: { crafted: true } })),
    ...texts('fracturedMods').map((description) => ({ description, flags: { fractured: true } })),
    ...texts('desecratedMods').map((description) => ({ description, flags: { desecrated: true } })),
    ...texts('mutatedMods').map((description) => ({ description, flags: { mutated: true } })),
  ]
  if (Array.isArray(item.socketedItems)) out.socketedItems = (item.socketedItems as Json[]).map(asGggItem)
  return out
}

const fixture = JSON.parse(readFileSync(resolve(__dirname, '../__fixtures__/ninja-character.json'), 'utf8')) as {
  [key: string]: unknown
  items: { itemData: Json }[]
  flasks: { itemData: Json }[]
  jewels: { itemData: Json }[]
  skills: { allGems: { itemData: Json }[] }[]
}

const response = {
  schema: 1,
  account: fixture.account,
  fetchedUtc: fixture.updatedUtc,
  character: {
    id: 'a3f1'.repeat(16),
    name: fixture.name,
    class: fixture.class,
    league: fixture.league,
    level: fixture.level,
    experience: 1,
    current: true,
    equipment: [...fixture.items, ...fixture.flasks].map((e) => asGggItem(e.itemData)),
    // GGG lists each skill slot's gem once; its supports (and a meta gem's inner skill)
    // ride in that gem's socketedItems. poe.ninja's allGems repeats them flat after it.
    skills: fixture.skills.map((s) => asGggItem(s.allGems[0].itemData)),
    jewels: fixture.jewels.map((e) => asGggItem(e.itemData)),
    // 33369 is Vaal Pact. The recorded character's own keystone (Dance with Death) left the tree in 1.0.
    passives: { hashes: [4, 2455, 33369], specialisations: { set1: [17340], set2: [], set3: [] } },
  },
}

const now = new Date('2026-09-29T12:00:00Z')
const opts = { now, hideCharacterName: false }
const viaNinja = normalizeCharacter(NinjaCharacterSchema.parse(fixture), opts)
// poe.ninja ranks skills its own way; GGG gives slots. Same set, compared by name.
const byGem = <T extends { gem: { name: string } }>(skills: T[]): T[] =>
  [...skills].sort((a, b) => a.gem.name.localeCompare(b.gem.name))
const viaGgg = normalizeCharacter(
  gggToNinjaCharacter(GggCharacterResponseSchema.parse(response), 'Fallback#0000'),
  opts,
)

describe('gggToNinjaCharacter', () => {
  it('builds a snapshot that passes the contract gate with no warnings', () => {
    const result = validateSnapshot(viaGgg.snapshot)
    if (!result.ok) throw new Error(result.issues.join('\n'))
    expect(viaGgg.warnings).toEqual([])
  })

  it('shows the same gear, flasks, charms and jewels poe.ninja did', () => {
    expect(viaGgg.snapshot.equipment).toEqual(viaNinja.snapshot.equipment)
    expect(viaGgg.snapshot.flasks).toEqual(viaNinja.snapshot.flasks)
    expect(viaGgg.snapshot.charms).toEqual(viaNinja.snapshot.charms)
    expect(viaGgg.snapshot.jewels).toEqual(viaNinja.snapshot.jewels)
    expect(viaGgg.snapshot.other).toEqual(viaNinja.snapshot.other)
    expect(Object.keys(viaGgg.snapshot.equipment).length).toBeGreaterThan(8)
  })

  it('shows the same skills, supports, gem levels and hover cards', () => {
    expect(byGem(viaGgg.snapshot.skills)).toEqual(byGem(viaNinja.snapshot.skills))
    expect(viaGgg.snapshot.skills.some((s) => s.supports.length > 0)).toBe(true)
  })

  it('keeps identity and takes the source time from fetchedUtc', () => {
    expect(viaGgg.snapshot.character).toEqual(viaNinja.snapshot.character)
    expect(viaGgg.snapshot.source.updatedUtc).toBe(viaNinja.snapshot.source.updatedUtc)
  })

  it('feeds the price check the same item text', () => {
    const texts = (n: typeof viaGgg) => [...n.sourceOf.values()].map(ninjaItemText)
    expect(texts(viaGgg)).toEqual(texts(viaNinja))
    expect(texts(viaGgg).filter(Boolean).length).toBeGreaterThan(8)
  })

  it('names a keystone from its node id, and leaves what GGG does not serve empty', () => {
    expect(viaGgg.snapshot.keystones.map((k) => [k.name, k.icon])).toEqual([
      ['Vaal Pact', 'https://assets.poe.ninja/poe2/tree/passives/vaalpact.webp'],
    ])
    expect(viaGgg.snapshot.pob).toBeNull()
    expect(viaGgg.snapshot.character.activeWeaponSet).toBe(1)
    expect([...viaGgg.sourceOf.values()].every((raw) => raw.mods === undefined)).toBe(true)
  })

  it('survives a server that writes null for every absent field', () => {
    const withNulls = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(withNulls)
      if (value && typeof value === 'object') {
        const out: Json = { note: null, baseTypeOverride: null }
        for (const [k, v] of Object.entries(value)) out[k] = withNulls(v)
        return out
      }
      return value
    }
    const nulled = withNulls(response) as Json
    ;(nulled.character as Json).league = null
    const parsed = parseGggCharacterResponse(nulled)
    if (!parsed) throw new Error('response with nulls did not parse')
    const snapshot = normalizeCharacter(gggToNinjaCharacter(parsed, 'Fallback#0000'), opts).snapshot
    expect(snapshot.equipment).toEqual(viaNinja.snapshot.equipment)
    expect(byGem(snapshot.skills)).toEqual(byGem(viaNinja.snapshot.skills))
  })

  it('falls back to the configured account when the endpoint names none', () => {
    const anonymous = GggCharacterResponseSchema.parse({ ...response, account: null })
    expect(gggToNinjaCharacter(anonymous, 'Fallback#0000').account).toBe('Fallback#0000')
  })
})

describe('gggItemData', () => {
  it('splits flagged explicit mods and accepts plain strings', () => {
    const item = gggItemData({
      typeLine: 'Topaz Ring',
      rarity: 'Rare',
      frameTypeId: 'RunicRare',
      implicitMods: [{ description: 'implicit line' }],
      explicitMods: [
        'a plain string',
        { description: 'plain object' },
        { description: 'fractured line', flags: { fractured: true } },
        { description: 'crafted line', flags: { crafted: true } },
        { description: 'desecrated line', flags: { desecrated: true } },
      ],
    }) as Json
    expect(item.frameType).toBe(2)
    expect(item.implicitMods).toEqual(['implicit line'])
    expect(item.explicitMods).toEqual(['a plain string', 'plain object'])
    expect(item.fracturedMods).toEqual(['fractured line'])
    expect(item.craftedMods).toEqual(['crafted line'])
    expect(item.desecratedMods).toEqual(['desecrated line'])
  })

  it('reads the frame from frameTypeId when rarity is absent', () => {
    expect((gggItemData({ frameTypeId: 'Gem' }) as Json).frameType).toBe(4)
    expect((gggItemData({ frameTypeId: 'Currency' }) as Json).frameType).toBe(5)
    expect((gggItemData({ frameTypeId: 'RunicUnique' }) as Json).frameType).toBe(3)
  })

  it('keeps a runic rare rare when GGG numbers its frame 13', () => {
    expect((gggItemData({ frameType: 13, frameTypeId: 'RunicRare', rarity: 'Rare' }) as Json).frameType).toBe(2)
    expect((gggItemData({ frameType: 4, frameTypeId: 'Gem', rarity: '' }) as Json).frameType).toBe(4)
    expect((gggItemData({ frameType: 3 }) as Json).frameType).toBe(3)
  })
})

// What a live GGG response does that the API reference does not say.
describe('live response shape', () => {
  it('names an ascendancy id', () => {
    expect(gggClassName('Huntress2')).toBe('Spirit Walker')
    expect(gggClassName('Witch3b')).toBe('Abyssal Lich')
    expect(gggClassName('Duelist1')).toBe('Master at Arms')
    expect(gggClassName('Duelist2')).toBe('Knight')
    expect(gggClassName('Shadow1')).toBe('Assassin')
    expect(gggClassName('Shadow2')).toBe('Infiltrator')
    expect(gggClassName('Monk')).toBe('Monk')
    expect(gggClassName('Duelist4')).toBe('Duelist')
    expect(gggClassName('Gemling Legionnaire')).toBe('Gemling Legionnaire')
  })

  const gem = (typeLine: string, extra: Json = {}): Json => ({
    typeLine,
    baseType: typeLine,
    name: '',
    icon: 'https://web.poecdn.com/gen/image/a/gem.png',
    w: 1,
    h: 1,
    ilvl: 0,
    identified: true,
    frameType: 4,
    frameTypeId: 'Gem',
    support: false,
    properties: [{ name: 'Level', values: [['1', 0]], displayMode: 0, type: 5 }],
    ...extra,
  })

  const live = parseGggCharacterResponse({
    schema: 1,
    account: 'Exile#0001',
    fetchedUtc: '2026-12-09T17:46:02Z',
    minRefreshSeconds: 60,
    character: {
      name: 'SampleExile',
      class: 'Huntress2',
      league: 'Standard',
      level: 96,
      equipment: [
        {
          inventoryId: 'Weapon',
          name: 'Skysliver',
          typeLine: 'Winged Spear',
          baseType: 'Winged Spear',
          icon: 'https://web.poecdn.com/gen/image/a/spear.png',
          w: 1,
          h: 4,
          ilvl: 81,
          identified: true,
          rarity: 'Unique',
          frameType: 3,
          frameTypeId: 'Unique',
          sockets: [{ group: 0, type: 'rune' }],
          // The skill a weapon grants rides in socketedItems with no socket index.
          socketedItems: [
            {
              socket: 0,
              typeLine: 'Soul Core of Quipolatl',
              baseType: 'Soul Core of Quipolatl',
              name: '',
              icon: 'https://web.poecdn.com/gen/image/a/core.png',
              w: 1,
              h: 1,
              ilvl: 0,
              identified: true,
              frameType: 5,
              frameTypeId: 'Currency',
            },
            gem('Spear Throw'),
          ],
          explicitMods: [{ description: '29% increased [Attack] Speed' }],
        },
      ],
      skills: [
        gem('Wild Protector', { inventoryId: 'AscendancySkills', x: 2 }),
        gem('Spear Throw'),
        gem('Spear Throw'),
        gem('Twister', { inventoryId: 'SkillSlots', x: 1 }),
        gem('Primal Bounty', { inventoryId: 'AscendancySkills', x: 0 }),
        gem('Barrage', { inventoryId: 'SkillSlots', x: 0 }),
      ],
      jewels: [],
    },
  })
  if (!live) throw new Error('live sample did not parse')
  const { snapshot, warnings } = normalizeCharacter(gggToNinjaCharacter(live, 'Fallback#0000'), opts)

  it('passes the contract gate', () => {
    const result = validateSnapshot(snapshot)
    if (!result.ok) throw new Error(result.issues.join('\n'))
    expect(warnings).toEqual([])
    expect(snapshot.character.class).toBe('Spirit Walker')
  })

  it('names the keystones among the allocated passives, weapon sets included', () => {
    const withTree = parseGggCharacterResponse({
      schema: 1,
      fetchedUtc: '2026-12-09T17:46:02Z',
      character: {
        name: 'SampleExile',
        class: 'Huntress2',
        level: 96,
        equipment: [],
        skills: [],
        jewels: [],
        // 55208 Arcane Archery, 33369 Vaal Pact; the rest are ordinary nodes or unknown.
        passives: { hashes: [4, 55208, 999999], specialisations: { set1: [33369], set2: [55208] } },
      },
    })
    if (!withTree) throw new Error('did not parse')
    const built = normalizeCharacter(gggToNinjaCharacter(withTree, 'Fallback#0000'), opts)
    const result = validateSnapshot(built.snapshot)
    if (!result.ok) throw new Error(result.issues.join('; '))
    expect(built.snapshot.keystones.map((k) => k.name)).toEqual(['Arcane Archery', 'Vaal Pact'])
    expect(built.snapshot.keystones[0]).toEqual({
      name: 'Arcane Archery',
      icon: 'https://assets.poe.ninja/poe2/tree/passives/arcanearcherykeystone.webp',
      stats: ['You can equip a Wand while wielding a Bow', '50% less bonuses gained from Equipped Wand'],
    })
  })

  it('orders skills: socketed gems by slot, ascendancy skills, then item-granted once', () => {
    expect(snapshot.skills.map((s) => s.gem.name)).toEqual([
      'Barrage',
      'Twister',
      'Primal Bounty',
      'Wild Protector',
      'Spear Throw',
    ])
  })

  it('does not show a weapon-granted skill gem as a socketed rune', () => {
    expect(snapshot.equipment.Weapon?.sockets.map((s) => s.name)).toEqual(['Soul Core of Quipolatl'])
  })
})

describe('passives', () => {
  const build = (passives?: Json) => {
    const parsed = parseGggCharacterResponse({
      schema: 1,
      fetchedUtc: '2026-12-09T17:46:02Z',
      character: {
        name: 'SampleExile',
        class: 'Duelist9',
        level: 96,
        equipment: [],
        skills: [],
        jewels: [
          {
            typeLine: 'Diamond',
            baseType: 'Diamond',
            icon: 'https://web.poecdn.com/gen/image/a/jewel.png',
            w: 1,
            h: 1,
            x: 17,
          },
        ],
        passives,
      },
    })
    if (!parsed) throw new Error('did not parse')
    const { snapshot } = normalizeCharacter(gggToNinjaCharacter(parsed, 'Fallback#0000'), opts)
    const result = validateSnapshot(snapshot)
    if (!result.ok) throw new Error(result.issues.join('; '))
    return result.snapshot
  }
  const strength = {
    name: 'Strength',
    icon: 'Art/2DArt/SkillIcons/passives/plusstrength.png',
    stats: ['+5 to [Strength|Strength]'],
  }
  const snapshot = build({
    hashes: [4, 999999, 4],
    specialisations: { set1: [17340], set2: [55208], set3: [] },
    skill_overrides: { '4': strength, '5': strength, '6': { name: 'Dexterity', stats: ['+5 to [Dexterity]'] } },
    jewel_data: { '17': { type: 'JewelDiamond', radius: 1200 } },
  })

  it('passes unknown class and node ids through, weapon sets apart', () => {
    expect(snapshot.passives).toMatchObject({
      classId: 'Duelist9',
      nodes: [4, 999999],
      sets: [[17340], [55208], []],
    })
  })

  it('groups identical overrides', () => {
    expect(snapshot.passives?.overrides).toEqual([
      { ...strength, stats: ['+5 to Strength'], nodes: [4, 5] },
      { name: 'Dexterity', icon: null, stats: ['+5 to Dexterity'], nodes: [6] },
    ])
  })

  it('places each jewel in its tree socket', () => {
    expect(snapshot.passives?.sockets).toEqual([{ slot: 17, jewel: 0, radius: 1200, radiusMin: null }])
  })

  it('drops only the entries it cannot read', () => {
    const odd = build({
      hashes: [4, '5', null],
      specialisations: { set1: null, set2: [55208, {}] },
      skill_overrides: { '4': strength, '5': { name: 'Bad', stats: 7 } },
    })
    expect(odd.passives).toMatchObject({ nodes: [4], sets: [[], [55208]] })
    expect(odd.passives?.overrides.map((o) => o.name)).toEqual(['Strength'])
  })

  it('omits the key when the response has no passives', () => {
    expect('passives' in build()).toBe(false)
    expect('passives' in build({ hashes: [] })).toBe(false)
  })
})
