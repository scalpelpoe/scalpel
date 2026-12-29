import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// trade.ts pulls in overlay/windowing/diagnostics, which touch these at module scope.
vi.mock('electron', () => ({
  ipcMain: { on: vi.fn(), handle: vi.fn(), removeListener: vi.fn() },
  app: { on: vi.fn(), isReady: () => false },
  net: { request: vi.fn() },
}))

import { getPoeVersion, setPoeVersion } from '../game-state'
import { parseItemText } from './clipboard'
import { type CopyTextItem, listingCopyText } from '@shared/listing-copy-text'
import { parseFetchedListings, type FetchEntry } from './trade'

type FetchItem = NonNullable<FetchEntry['item']>
type FetchSocket = NonNullable<FetchItem['sockets']>[number]

/** trade2 rune sockets have no `sColour`; the shared type is PoE1-shaped. */
const runeSocket = (group: number): FetchSocket => ({ group, type: 'rune' }) as unknown as FetchSocket

// The issue's bow (#697), in the shape /api/trade2/fetch returns it (2026-12-08):
// token-marked names, elemental damage as one property with per-element colours,
// rune sockets as `type: 'rune'`, the explicit family folded with `flags`.
const poe2Bow: FetchItem = {
  name: 'Blight Wing',
  typeLine: 'Obliterator Bow',
  baseType: 'Obliterator Bow',
  frameType: 2,
  ilvl: 82,
  identified: true,
  corrupted: true,
  properties: [
    { name: '[Bow]', values: [], displayMode: 0, type: 109 },
    { name: '[Quality]', values: [['+22%', 1]], displayMode: 0, type: 6 },
    { name: '[Physical] Damage', values: [['364-744', 1]], displayMode: 0, type: 9 },
    { name: '[ElementalDamage|Elemental] Damage', values: [['4-8', 4]], displayMode: 0, type: 10 },
    { name: '[Critical|Critical Hit] Chance', values: [['9.74%', 1]], displayMode: 0, type: 12 },
    { name: 'Attacks per Second', values: [['1.10', 0]], displayMode: 0, type: 13 },
  ],
  requirements: [
    { name: 'Level', values: [['78', 0]], displayMode: 0 },
    { name: '[Dexterity|Dex]', values: [['163', 1]], displayMode: 1 },
  ],
  sockets: [runeSocket(0), runeSocket(1), runeSocket(2)],
  runeMods: [
    { description: '20% increased [Physical] Damage', domain: 'rune' },
    { description: '[ShamanOnlyMods|Bonded]: 40% increased [Projectile] Speed', domain: 'rune' },
  ],
  implicitMods: [{ description: '50% reduced [Projectile] Range', domain: 'implicit' }],
  explicitMods: [
    {
      description: 'Adds 26 to 65 [Physical|Physical] Damage',
      domain: 'fractured',
      flags: { fractured: true },
    },
    { description: '219% increased [Physical] Damage', domain: 'explicit' },
    { description: '+111 to [Accuracy|Accuracy] Rating', domain: 'explicit' },
    {
      description: '+4.74% to [Critical|Critical Hit] Chance',
      domain: 'desecrated',
      flags: { desecrated: true },
    },
    { description: 'Gain 45 Mana per enemy killed', domain: 'explicit' },
    {
      description: '+2 to Level of all [Attack] Skills',
      domain: 'crafted',
      flags: { crafted: true },
    },
  ],
}

let prevVersion: ReturnType<typeof getPoeVersion>
beforeEach(() => {
  prevVersion = getPoeVersion()
})
afterEach(() => setPoeVersion(prevVersion))

describe('listingCopyText (#697)', () => {
  it("uses GGG's own PoE1 copy text from extended.text verbatim", () => {
    const text = 'Item Class: Body Armours\nRarity: Rare\nCarrion Carapace\nVaal Regalia\n--------\nItem Level: 76\n'
    const out = listingCopyText({
      typeLine: 'Vaal Regalia',
      extended: { text: Buffer.from(text).toString('base64') },
    })
    expect(out).toBe(text.trimEnd())
  })

  it('rebuilds a PoE2 listing as in-game basic-copy text', () => {
    expect(listingCopyText(poe2Bow)).toBe(
      [
        'Item Class: Bows',
        'Rarity: Rare',
        'Blight Wing',
        'Obliterator Bow',
        '--------',
        'Quality: +22% (augmented)',
        'Physical Damage: 364-744 (augmented)',
        'Elemental Damage: 4-8 (augmented)',
        'Critical Hit Chance: 9.74% (augmented)',
        'Attacks per Second: 1.10',
        '--------',
        'Requires: Level 78, 163 Dex',
        '--------',
        'Sockets: S S S ',
        '--------',
        'Item Level: 82',
        '--------',
        '20% increased Physical Damage (rune)',
        '--------',
        '50% reduced Projectile Range (implicit)',
        '--------',
        '219% increased Physical Damage',
        '+111 to Accuracy Rating',
        'Gain 45 Mana per enemy killed',
        'Adds 26 to 65 Physical Damage (fractured)',
        '+4.74% to Critical Hit Chance',
        '+2 to Level of all Attack Skills',
        '--------',
        'Corrupted',
      ].join('\n'),
    )
  })

  it("parses back through Scalpel's own clipboard reader with weapon stats intact", () => {
    setPoeVersion(2)
    const item = parseItemText(listingCopyText(poe2Bow) as string)
    expect(item).toMatchObject({
      itemClass: 'Bows',
      rarity: 'Rare',
      name: 'Blight Wing',
      baseType: 'Obliterator Bow',
      itemLevel: 82,
      quality: 22,
      corrupted: true,
      physDamageMin: 364,
      physDamageMax: 744,
      attacksPerSecond: 1.1,
      critChance: 9.74,
    })
    expect(item?.implicits).toEqual(['50% reduced Projectile Range (implicit)'])
    expect(item?.runes).toEqual(['20% increased Physical Damage'])
    expect(item?.explicits).toHaveLength(6)
  })

  it('decodes non-ASCII extended.text as UTF-8', () => {
    const text = 'Item Class: Staves\nRarity: Rare\nMaelstr\u00f6m Staff'
    const out = listingCopyText({ extended: { text: Buffer.from(text, 'utf8').toString('base64') } })
    expect(out).toBe(text)
  })

  it('skips malformed fields without throwing', () => {
    const item = {
      typeLine: 'Gold Ring',
      frameType: 0,
      properties: 'x',
      explicitMods: [null, 5, { description: 3 }, 'ok mod'],
      ilvl: 'a',
    } as unknown as CopyTextItem
    expect(listingCopyText(item)).toBe('Item Class: Rings\nRarity: Normal\nGold Ring\n--------\nok mod')
  })

  it('rebuilds a PoE2 listing when extended.text is not valid base64', () => {
    expect(listingCopyText({ ...poe2Bow, extended: { text: '!!not base64' } })).toBe(listingCopyText(poe2Bow))
  })

  it('returns undefined when the base is not a PoE2 gear base and there is no GGG text', () => {
    expect(listingCopyText({ typeLine: 'Not A Real Base', frameType: 2 })).toBeUndefined()
  })

  it('is carried onto the listing by parseFetchedListings', () => {
    const [listing] = parseFetchedListings([
      {
        id: 'x',
        listing: { account: { name: 'a' } },
        item: poe2Bow,
      } as FetchEntry,
    ])
    expect(listing.itemData?.copyText).toMatch(/^Item Class: Bows\nRarity: Rare\nBlight Wing\n/)
  })
})
