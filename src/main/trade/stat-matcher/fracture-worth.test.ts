import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ net: { request: vi.fn() } }))

import { getPoeVersion, setPoeVersion } from '@main/game-state'
import type { AdvancedMod } from '@shared/types'
import { parseItemText } from '../clipboard'
import { _setStatEntriesForTests, matchItemMods } from '../stat-matcher'
import poe2Tiers from '@shared/data/tiers/tiers-poe2.json'
import type { TierDataset } from '@shared/data/tiers/types'
import { _setTierDataForTests } from '../../tier-data'
import { judgeFracture, worstPossibleTier } from './fracture-worth'

describe('judgeFracture', () => {
  const judge = (text: string, tier: number | undefined = 1, isWeapon = false) =>
    judgeFracture({ text, tier, isWeapon })

  it.each([
    '110% increased Armour',
    '+214 to maximum Life',
    '+93 to maximum Energy Shield',
    '+61 to Spirit',
    '35% increased Movement Speed',
    '+45% to Cold Resistance',
    '20% increased Rarity of Items found',
    'Adds 30 to 48 Fire damage to Attacks',
    '+3 to Level of all Melee Skills',
  ])('worth: %s', (text) => {
    expect(judge(text)).toBe('worth')
  })

  it.each([
    '60% reduced Ignite Duration on you',
    '10% increased Light Radius',
    '+300 to Stun Threshold',
    'Gain 60 Life per enemy killed',
  ])('junk at any tier: %s', (text) => {
    expect(judge(text)).toBe('junk')
    expect(judge(text, 5)).toBe('junk')
  })

  it('needs a high tier, and one it can tell', () => {
    expect(judge('+180 to maximum Life', 2)).toBe('worth')
    expect(judge('+60 to maximum Life', 7)).toBe('ordinary')
    expect(judgeFracture({ text: '+180 to maximum Life', tier: undefined, isWeapon: false })).toBe('ordinary')
  })

  it('counts resistance on armour and jewellery, not on a weapon', () => {
    expect(judge('+45% to Cold Resistance', 1, true)).toBe('ordinary')
    expect(judge('179% increased Physical Damage', 1, true)).toBe('worth')
  })

  it('leaves out bonuses that go to someone else', () => {
    expect(judge('Allies in your Presence have 16% increased Attack Speed', 1, true)).toBe('ordinary')
    expect(judge('Hits against you have 50% reduced Critical Damage Bonus')).toBe('ordinary')
  })
})

describe('worstPossibleTier', () => {
  const tier = (text: string, base = 'Gold Ring') => worstPossibleTier(text, base, poe2Tiers as unknown as TierDataset)

  it('finds the tier of a roll in the pool of its base', () => {
    expect(tier('+130 to maximum Life')).toBe(1)
    expect(tier('+9 to maximum Life')).toBeUndefined()
    expect(tier('+15 to maximum Life')).toBeGreaterThan(2)
    // The same roll is worth less where life rolls higher.
    expect(tier('+130 to maximum Life', 'Vaal Cuirass')).toBeGreaterThan(2)
  })

  it('takes the worst tier where a hybrid line overlaps a plain one', () => {
    expect(tier('41% increased Energy Shield', 'Silk Robe')).toBeGreaterThan(2)
    expect(tier('105% increased Energy Shield', 'Silk Robe')).toBe(1)
  })

  it('knows nothing about an unknown base or without data', () => {
    expect(tier('+130 to maximum Life', 'Nope')).toBeUndefined()
    expect(worstPossibleTier('+130 to maximum Life', 'Gold Ring', null)).toBeUndefined()
  })
})

describe('fractured rows of a price check', () => {
  const LIFE = 'explicit.stat_3299347043'
  const IGNITE = 'explicit.stat_986397080'
  const STRENGTH = 'explicit.stat_4080418644'
  const ACCURACY = 'explicit.stat_803737631'

  let prevVersion: ReturnType<typeof getPoeVersion>
  beforeEach(() => {
    prevVersion = getPoeVersion()
    setPoeVersion(2)
    _setStatEntriesForTests([
      { id: LIFE, text: '# to maximum Life', type: 'explicit' },
      { id: IGNITE, text: '#% reduced Ignite Duration on you', type: 'explicit' },
      { id: STRENGTH, text: '# to Strength', type: 'explicit' },
      { id: ACCURACY, text: '# to Accuracy Rating', type: 'explicit' },
    ])
  })
  afterEach(() => {
    _setStatEntriesForTests([])
    setPoeVersion(prevVersion)
  })

  const mod = (line: string, tier: number, fractured = true): AdvancedMod => {
    const value = Number(/\d+/.exec(line)?.[0])
    return {
      type: 'prefix',
      name: 'Test',
      tier,
      tags: [],
      lines: [line],
      ranges: [{ value, min: value - 5, max: value + 5 }],
      fractured,
      crafted: false,
      eldritch: false,
      foulborn: false,
    }
  }
  const check = (rarity: 'Rare' | 'Magic', ...mods: AdvancedMod[]) => {
    const rows = matchItemMods(
      mods.map((x) => x.lines[0]),
      [],
      undefined,
      {
        sockets: '',
        linkedSockets: 0,
        quality: 0,
        itemLevel: 80,
        baseType: '',
        rarity,
        itemClass: 'Gloves',
        gemLevel: 0,
        corrupted: false,
        mirrored: false,
      },
      mods,
    )
    const ticked = (id: string) => rows.find((r) => r.id === id)?.enabled
    return {
      fractured: (id: string) => ticked(id.replace('explicit.', 'fractured.')),
      normal: ticked,
      unprioritized: (id: string) => rows.find((r) => r.id === id)?.unfracturedDefault,
      chip: rows.find((r) => r.id === 'misc.fractured')?.chipState,
    }
  }

  it('searches a good fracture as fractured', () => {
    const rows = check('Rare', mod('+200 to maximum Life', 1))
    expect(rows.fractured(LIFE)).toBe(true)
    expect(rows.normal(LIFE)).toBe(false)
    expect(rows.chip).toBe('yes')
  })

  it('leaves a junk fracture out of the search, even at T1', () => {
    const rows = check('Rare', mod('60% reduced Ignite Duration on you', 1))
    expect(rows.fractured(IGNITE)).toBe(false)
    expect(rows.normal(IGNITE)).toBe(false)
    expect(rows.chip).toBeUndefined()
  })

  it('searches an ordinary fracture as a normal mod', () => {
    const rows = check('Rare', mod('+400 to Accuracy Rating', 2))
    expect(rows.fractured(ACCURACY)).toBe(false)
    expect(rows.normal(ACCURACY)).toBe(true)
    expect(rows.chip).toBeUndefined()
  })

  it('leaves a mod that a total already covers to that total', () => {
    const rows = check('Rare', mod('+30 to Strength', 2))
    expect(rows.fractured(STRENGTH)).toBe(false)
    expect(rows.normal(STRENGTH)).toBe(false)
    expect(rows.normal('pseudo.pseudo_total_attributes')).toBe(true)
  })

  it('says what each mod does once fractures are not prioritized, with junk still left out', () => {
    expect(check('Rare', mod('+400 to Accuracy Rating', 2)).unprioritized(ACCURACY)).toBe(true)
    // A total already searches these.
    expect(check('Rare', mod('+200 to maximum Life', 1)).unprioritized(LIFE)).toBe(false)
    expect(check('Rare', mod('+30 to Strength', 2)).unprioritized(STRENGTH)).toBe(false)
    expect(check('Rare', mod('60% reduced Ignite Duration on you', 1)).unprioritized(IGNITE)).toBe(false)
  })

  it('reads the fracture and its tier off a copied item', () => {
    const copy = (header: string, line: string) => {
      const item = parseItemText(
        [
          'Item Class: Body Armours',
          'Rarity: Rare',
          'Doom Shell',
          'Rusted Cuirass',
          '--------',
          'Item Level: 80',
          '--------',
          header,
          line,
          '--------',
          'Fractured Item',
        ].join('\n'),
      )!
      const rows = matchItemMods(item.explicits, [], undefined, item, item.advancedMods)
      const row = rows.find((x) => x.type === 'fractured')
      return { tier: row?.modTier, ticked: row?.enabled }
    }
    expect(copy('{ Fractured Prefix Modifier "Virile" (Tier: 1) — Life }', '+130(120-139) to maximum Life')).toEqual({
      tier: 1,
      ticked: true,
    })
    expect(copy('{ Fractured Prefix Modifier "Stout" (Tier: 5) — Life }', '+70(60-79) to maximum Life')).toEqual({
      tier: 5,
      ticked: false,
    })
    expect(
      copy('{ Fractured Suffix Modifier "of Dousing" (Tier: 1) }', '58(56-60)% reduced Ignite Duration on you'),
    ).toEqual({ tier: 1, ticked: false })
  })

  it('works out the tier when the copy does not give one', () => {
    _setTierDataForTests(poe2Tiers as unknown as TierDataset)
    const ticked = (roll: string) => {
      const item = parseItemText(
        [
          'Item Class: Rings',
          'Rarity: Rare',
          'Doom Loop',
          'Gold Ring',
          '--------',
          'Item Level: 80',
          '--------',
          roll,
        ].join('\n'),
      )!
      const rows = matchItemMods(item.explicits, [], undefined, item, item.advancedMods)
      return rows.find((x) => x.type === 'fractured')?.enabled
    }
    expect(ticked('+130 to maximum Life (fractured)')).toBe(true)
    expect(ticked('+15 to maximum Life (fractured)')).toBe(false)
    _setTierDataForTests(null)
  })

  it('leaves magic items alone', () => {
    expect(check('Magic', mod('60% reduced Ignite Duration on you', 1)).fractured(IGNITE)).toBe(true)
  })

  it('still searches every fracture in PoE1', () => {
    setPoeVersion(1)
    const rows = check('Rare', mod('60% reduced Ignite Duration on you', 5))
    expect(rows.fractured(IGNITE)).toBe(true)
    expect(rows.normal(IGNITE)).toBe(false)
    expect(rows.chip).toBe('yes')
  })
})
