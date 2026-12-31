import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ net: { request: vi.fn() } }))

import { getPoeVersion, setPoeVersion } from '@main/game-state'
import type { AdvancedMod } from '@shared/types'
import poe1Tiers from '@shared/data/tiers/tiers-poe1.json'
import type { TierDataset } from '@shared/data/tiers/types'
import { _setTierDataForTests } from '../../tier-data'
import { _setStatEntriesForTests, matchItemMods } from '../stat-matcher'
import { baseTier, judgePoe1Fracture } from './fracture-worth-poe1'

const data = poe1Tiers as unknown as TierDataset

describe('judgePoe1Fracture', () => {
  const judge = (text: string, itemClass: string, over: Partial<Parameters<typeof judgePoe1Fracture>[0]> = {}) =>
    judgePoe1Fracture({ text, itemClass, isWeapon: false, tier: 1, ...over })

  it.each([
    ['+180 to maximum Life', 'Body Armours'],
    ['+110 to maximum Life', 'Rings'],
    ['+95 to maximum Energy Shield', 'Body Armours'],
    ['+45 to maximum Energy Shield', 'Rings'],
    ['105% increased Energy Shield', 'Helmets'],
    ['95% increased Armour and Energy Shield', 'Boots'],
    ['105% increased Armour', 'Body Armours'],
    ['105% increased Evasion Rating', 'Gloves'],
    ['+21% chance to Suppress Spell Damage', 'Body Armours'],
    ['35% increased Movement Speed', 'Boots'],
    ['15% increased Attack Speed', 'Gloves'],
    ['+2 to Level of all Minion Skill Gems', 'Helmets'],
    ['+3% to maximum Chaos Resistance', 'Shields'],
    ['+2% to all maximum Resistances', 'Shields'],
    ['15% Chance to Block Spell Damage', 'Shields'],
    ['105% increased Spell Damage', 'Shields'],
    ['100% increased Spell Critical Strike Chance', 'Shields'],
    ['+1 to Level of all Fire Spell Skill Gems', 'Shields'],
    ['+1 to Level of all Skill Gems', 'Amulets'],
    ['+1 to Level of all Cold Skill Gems', 'Amulets'],
    ['36% increased Global Critical Strike Chance', 'Amulets'],
    ['+36% to Global Critical Strike Multiplier', 'Amulets'],
    ['+25% to Damage over Time Multiplier', 'Amulets'],
    ['21% increased maximum Energy Shield', 'Amulets'],
    ['+34 to all Attributes', 'Amulets'],
    ['45% increased Elemental Damage with Attack Skills', 'Belts'],
    ['Flasks applied to you have 12% increased Effect', 'Belts'],
    ['38% increased Flask Charges gained', 'Belts'],
    ['Bow Attacks fire an additional Arrow', 'Quivers'],
    ['12% increased Attack Speed', 'Quivers'],
    ['+36% to Critical Strike Multiplier with Bows', 'Quivers'],
    ['+25% to Damage over Time Multiplier with Attack Skills', 'Quivers'],
    ['+33% to Chaos Resistance', 'Rings'],
    ['+17% to all Elemental Resistances', 'Shields'],
    ['22% increased Rarity of Items found', 'Rings'],
    ['+71 to maximum Mana', 'Rings'],
  ])('good: %s on %s', (text, itemClass) => {
    expect(judge(text, itemClass)).toBe('worth')
  })

  it.each([
    '175% increased Physical Damage',
    'Adds 25 to 50 Physical Damage',
    'Adds 90 to 200 Cold Damage',
    'Adds 60 to 120 Chaos Damage',
    '26% increased Attack Speed',
    '28% increased Cast Speed',
    '36% increased Critical Strike Chance',
    '100% increased Spell Critical Strike Chance',
    '+36% to Global Critical Strike Multiplier',
    '105% increased Spell Damage',
    'Adds 60 to 110 Cold Damage to Spells',
    '+36% to Cold Damage over Time Multiplier',
    '+25% to Damage over Time Multiplier',
    '+1 to Level of all Spell Skill Gems',
    '+1 to Level of Socketed Gems',
    '+2 to Level of Socketed Bow Gems',
    'Bow Attacks fire 2 additional Arrows',
  ])('good on a weapon: %s', (text) => {
    expect(judge(text, 'Bows', { isWeapon: true })).toBe('worth')
  })

  it.each([
    ['+47% to Fire Resistance', 'Rings'],
    ['+53 to Strength', 'Rings'],
    ['+450 to Armour', 'Body Armours'],
    ['+500 to Accuracy Rating', 'Gloves'],
    ['37% increased Energy Shield Recharge Rate', 'Boots'],
    ['14% of Damage taken Recouped as Life', 'Rings'],
    ['80% increased Chance to Block', 'Shields'],
    ['+71 to maximum Mana', 'Helmets'],
    ['6% increased Attack Speed', 'Rings'],
    ['+34 to all Attributes', 'Helmets'],
  ])('like a normal mod: %s on %s', (text, itemClass) => {
    expect(judge(text, itemClass)).toBe('ordinary')
  })

  it.each([
    '25% increased Light Radius',
    '18% reduced Attribute Requirements',
    '27% increased Stun and Block Recovery',
    'Reflects 40 Physical Damage to Melee Attackers',
    'Gain 100 Life per Enemy Killed',
    'Gain 45 Mana per Enemy Killed',
    'Grants 28 Life per Enemy Hit',
    'Gain 2 Life per Enemy Hit with Attacks',
    '33% increased Stun Duration on Enemies',
    '14% reduced Enemy Stun Threshold',
    'Regenerate 160.2 Life per second',
    '65% increased Mana Regeneration Rate',
    '38% increased Flask Life Recovery rate',
    '38% increased Flask Mana Recovery rate',
  ])('junk at any tier: %s', (text) => {
    expect(judge(text, 'Belts')).toBe('junk')
    expect(judge(text, 'Belts', { tier: undefined })).toBe('junk')
  })

  it('needs tier 1 or 2, and one it can tell', () => {
    expect(judge('+165 to maximum Life', 'Body Armours', { tier: 2 })).toBe('worth')
    expect(judge('+150 to maximum Life', 'Body Armours', { tier: 3 })).toBe('ordinary')
    expect(judge('+165 to maximum Life', 'Body Armours', { tier: undefined })).toBe('ordinary')
  })

  it('takes a hybrid only where its strong half is the point of it', () => {
    const life = ['+110 to Armour', '+36 to maximum Life']
    expect(judge(life[1], 'Body Armours', { lines: life })).toBe('ordinary')
    const es = ['40% increased Energy Shield', '17% increased Stun and Block Recovery']
    expect(judge(es[0], 'Body Armours', { lines: es })).toBe('ordinary')
    const phys = ['77% increased Physical Damage', '+190 to Accuracy Rating']
    expect(judge(phys[0], 'Bows', { isWeapon: true, lines: phys })).toBe('worth')
    const spell = ['46% increased Spell Damage', '+44 to maximum Mana']
    expect(judge(spell[0], 'Wands', { isWeapon: true, lines: spell })).toBe('worth')
  })

  it('writes off the accuracy that comes with light radius', () => {
    const lines = ['25% increased Light Radius', '18% increased Global Accuracy Rating']
    expect(judge(lines[1], 'Rings', { lines })).toBe('junk')
  })

  it('takes anything from the temple, a delve or an essence, at any tier', () => {
    expect(judge('+53 to Strength', 'Rings', { tier: undefined, source: 'temple' })).toBe('worth')
    expect(judge('+53 to Strength', 'Rings', { tier: undefined, source: 'delve' })).toBe('worth')
    expect(judge('+53 to Strength', 'Rings', { tier: undefined, affix: 'of the Essence' })).toBe('worth')
    expect(judge('+53 to Strength', 'Rings', { tier: undefined, affix: 'Essences' })).toBe('worth')
  })
})

describe('baseTier', () => {
  it('counts tiers within what the base can roll', () => {
    expect(baseTier('+180 to maximum Life', 'Astral Plate', data, 'Prime')).toBe(1)
    expect(baseTier('+120 to maximum Life', 'Astral Plate', data, "Athlete's")).toBe(5)
    expect(baseTier('+120 to maximum Life', 'Two-Toned Boots', data, "Athlete's")).toBe(1)
    expect(baseTier('30% increased Movement Speed', 'Two-Toned Boots', data, "Cheetah's")).toBe(2)
  })

  it('goes by the roll when the copy has no affix name, taking the worst fit', () => {
    expect(baseTier('+180 to maximum Life', 'Astral Plate', data)).toBe(1)
    expect(baseTier('+47% to Fire Resistance', 'Two-Stone Ring', data)).toBe(1)
    expect(baseTier('Adds 25 to 50 Physical Damage', 'Spine Bow', data)).toBeGreaterThan(0)
    // A hybrid's best roll is a poor plain one.
    expect(baseTier('40% increased Energy Shield', 'Vaal Regalia', data)).toBeGreaterThan(2)
  })

  it('knows nothing about other names, bases or without data', () => {
    expect(baseTier('+180 to maximum Life', 'Astral Plate', data, 'Robusto')).toBeUndefined()
    expect(baseTier('+180 to maximum Life', 'Nope', data, 'Prime')).toBeUndefined()
    expect(baseTier('+180 to maximum Life', 'Astral Plate', null, 'Prime')).toBeUndefined()
  })
})

describe('fractured rows of a PoE1 price check', () => {
  const LIFE = 'stat_3299347043'
  const STRENGTH = 'stat_4080418644'
  const FIRE = 'stat_3372524247'
  const LIGHT = 'stat_1263695895'

  let prevVersion: ReturnType<typeof getPoeVersion>
  beforeEach(() => {
    prevVersion = getPoeVersion()
    setPoeVersion(1)
    _setTierDataForTests(data)
    _setStatEntriesForTests([
      { id: `explicit.${LIFE}`, text: '# to maximum Life', type: 'explicit' },
      { id: `explicit.${STRENGTH}`, text: '# to Strength', type: 'explicit' },
      { id: `explicit.${FIRE}`, text: '#% to Fire Resistance', type: 'explicit' },
      { id: `explicit.${LIGHT}`, text: '#% increased Light Radius', type: 'explicit' },
    ])
  })
  afterEach(() => {
    _setStatEntriesForTests([])
    _setTierDataForTests(null)
    setPoeVersion(prevVersion)
  })

  const mod = (line: string, name: string, tier: number, fractured = true): AdvancedMod => {
    const value = Number(/\d+/.exec(line)?.[0])
    return {
      type: 'prefix',
      name,
      tier,
      tags: [],
      lines: [line],
      ranges: [{ value, min: value - 2, max: value + 2 }],
      fractured,
      crafted: false,
      eldritch: false,
      foulborn: false,
    }
  }
  const check = (
    item: { rarity?: 'Rare' | 'Magic'; itemClass?: string; baseType?: string },
    ...mods: AdvancedMod[]
  ) => {
    const rows = matchItemMods(
      mods.map((x) => x.lines[0]),
      [],
      undefined,
      {
        sockets: '',
        linkedSockets: 0,
        quality: 0,
        itemLevel: 86,
        baseType: item.baseType ?? 'Two-Stone Ring',
        rarity: item.rarity ?? 'Rare',
        itemClass: item.itemClass ?? 'Rings',
        gemLevel: 0,
        corrupted: false,
        mirrored: false,
      },
      mods,
    )
    const ticked = (id: string) => rows.find((r) => r.id === id)?.enabled
    const chip = rows.find((r) => r.id === 'misc.fractured')
    return {
      fractured: (id: string) => ticked(`fractured.${id}`),
      normal: (id: string) => ticked(`explicit.${id}`),
      ticked,
      chip: chip?.chipState,
      follows: chip?.autoFracture,
    }
  }

  it('searches a good fracture as fractured', () => {
    const rows = check({}, mod('+110 to maximum Life', 'Virile', 1))
    expect(rows.fractured(LIFE)).toBe(true)
    expect(rows.normal(LIFE)).toBe(false)
    expect(rows.chip).toBe('yes')
    expect(rows.follows).toBe(true)
  })

  it('goes by what the base can roll, not by the tier the copy prints', () => {
    const boots = { itemClass: 'Boots', baseType: 'Two-Toned Boots' }
    expect(check(boots, mod('+120 to maximum Life', "Athlete's", 5)).fractured(LIFE)).toBe(true)
    const body = { itemClass: 'Body Armours', baseType: 'Astral Plate' }
    expect(check(body, mod('+120 to maximum Life', "Athlete's", 1)).fractured(LIFE)).toBe(false)
  })

  it('falls back to the printed tier for a name it does not know', () => {
    expect(check({}, mod('+110 to maximum Life', 'Männlich', 1)).fractured(LIFE)).toBe(true)
    expect(check({}, mod('+80 to maximum Life', 'Robust auf Deutsch', 3)).fractured(LIFE)).toBe(false)
  })

  it('leaves junk out of the search', () => {
    const rows = check({}, mod('18% increased Light Radius', 'of Light', 2))
    expect(rows.fractured(LIGHT)).toBe(false)
    expect(rows.normal(LIGHT)).toBe(false)
    expect(rows.chip).toBeUndefined()
  })

  it('does not search a fractured attribute on top of the total it counts toward', () => {
    const rows = check({}, mod('+53 to Strength', 'of the Gods', 1), mod('+110 to maximum Life', 'Virile', 1, false))
    expect(rows.ticked('pseudo.pseudo_total_life')).toBe(true)
    expect(rows.fractured(STRENGTH)).toBe(false)
    expect(rows.normal(STRENGTH)).toBe(false)
  })

  it('searches a fractured attribute as a normal mod when no total covers it', () => {
    const rows = check({}, mod('+53 to Strength', 'of the Gods', 1))
    expect(rows.fractured(STRENGTH)).toBe(false)
    expect(rows.normal(STRENGTH)).toBe(true)
  })

  it.each([
    ['a magic item', { rarity: 'Magic' as const }],
    ['a jewel', { itemClass: 'Jewels', baseType: 'Cobalt Jewel' }],
  ])('still searches every fracture on %s', (_, item) => {
    const rows = check(item, mod('18% increased Light Radius', 'of Light', 2))
    expect(rows.fractured(LIGHT)).toBe(true)
    expect(rows.follows).toBeFalsy()
  })
})
