import { describe, expect, it } from 'vitest'

import type { FilterFile, PoeItem } from '@shared/types'
import { parseFilterFile } from './parser'
import { findMatchingBlocks } from './matcher'
import { buildTierGroup } from './tier-group'

/** The ns-us PoE2 trial-coin section: one base, ItemLevel bands, hidden low tiers. */
const TRIAL_COINS = [
  'Show # %HS4 $type->miscmapitemsextra $tier->trialkeysanctumtop !fragments_c',
  '\tItemLevel >= 80',
  '\tBaseType == "Djinn Barya"',
  '\tSetFontSize 42',
  '',
  'Hide # %H4 $type->miscmapitemsextra $tier->trialkeysanctum3 !fragments_c',
  '\tItemLevel >= 60',
  '\tItemLevel <= 79',
  '\tBaseType == "Djinn Barya"',
  '\tSetFontSize 42',
  '',
  'Show # $type->miscmapitemsextra $tier->relickeyssafe !apex_stier',
  '\tClass == "Vault Keys"',
  '\tSetFontSize 45',
  '',
].join('\n')

function item(over: Partial<PoeItem> = {}): PoeItem {
  return {
    itemClass: 'Trial Coins',
    rarity: 'Currency',
    name: '',
    baseType: 'Djinn Barya',
    mapTier: 0,
    itemLevel: 83,
    quality: 0,
    sockets: '',
    linkedSockets: 0,
    armour: 0,
    evasion: 0,
    energyShield: 0,
    ward: 0,
    block: 0,
    reqStr: 0,
    reqDex: 0,
    reqInt: 0,
    corrupted: false,
    identified: true,
    mirrored: false,
    synthesised: false,
    fractured: false,
    transfigured: false,
    blighted: false,
    scourged: false,
    zanaMemory: false,
    implicitCount: 0,
    gemLevel: 0,
    influence: [],
    explicits: [],
    implicits: [],
    enchants: [],
    ...over,
  } as PoeItem
}

function groupFor(content: string, it: PoeItem): ReturnType<typeof buildTierGroup> {
  const filter: FilterFile = parseFilterFile('t.filter', content)
  const active = findMatchingBlocks(filter, it).find((m) => m.isFirstMatch)
  if (!active) throw new Error('item matched no block')
  return buildTierGroup(filter, active, it)
}

describe('buildTierGroup destination gating', () => {
  it('leaves out a level band the item falls outside of', () => {
    // The whole complaint: an ilvl 83 Djinn Barya belongs to the 80+ band by
    // definition. The 60-79 band is not somewhere it can be "moved" to, so it is
    // not a choice -- offering it only invites a click that changes nothing.
    const group = groupFor(TRIAL_COINS, item())
    expect(group?.siblings.map((s) => s.tier)).toEqual(['trialkeysanctumtop'])
  })

  it('leaves out a class-rules tier that lists no bases', () => {
    // relickeyssafe catches by Class. Writing a BaseType line onto it would
    // narrow it to this one base, so it is never a destination.
    const group = groupFor(TRIAL_COINS, item())
    expect(group?.siblings.some((s) => s.tier === 'relickeyssafe')).toBe(false)
  })

  it('still gives the item its own tier, so Hide stays reachable', () => {
    // A one-entry list is not an empty one: the dropdown's Hide row is a choice
    // even when there is nowhere to switch to.
    const group = groupFor(TRIAL_COINS, item())
    expect(group?.currentTier).toBe('trialkeysanctumtop')
    expect(group?.siblings).toHaveLength(1)
  })

  it('keeps a sibling the item can actually reach', () => {
    const content = [
      'Show # $type->currency $tier->t1',
      '\tBaseType == "Divine Orb" "Chaos Orb"',
      '\tSetFontSize 45',
      '',
      'Show # $type->currency $tier->t2',
      '\tBaseType == "Orb of Alchemy"',
      '\tSetFontSize 40',
      '',
    ].join('\n')
    const group = groupFor(content, item({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb' }))
    expect(group?.siblings.map((s) => s.tier)).toEqual(['t1', 't2'])
  })

  it('leaves out a later sibling when the current tier cannot give the base up', () => {
    // The source keeps matching (its last base cannot be stripped without widening
    // it), so anything after it never wins the first-match race.
    const content = [
      'Show # $type->currency $tier->t1',
      '\tBaseType == "Chaos Orb"',
      '\tSetFontSize 45',
      '',
      'Hide # $type->currency $tier->t2',
      '\tBaseType == "Orb of Alchemy"',
      '\tSetFontSize 40',
      '',
    ].join('\n')
    const group = groupFor(content, item({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb' }))
    expect(group?.siblings.map((s) => s.tier)).toEqual(['t1'])
  })

  it('keeps an earlier sibling even when the current tier cannot give the base up', () => {
    // An earlier tier wins the race on its own -- the source never has to be
    // touched, so the lock does not rule it out.
    const content = [
      'Hide # $type->currency $tier->early',
      '\tBaseType == "Orb of Alchemy"',
      '\tSetFontSize 40',
      '',
      'Show # $type->currency $tier->late',
      '\tBaseType == "Chaos Orb"',
      '\tSetFontSize 45',
      '',
    ].join('\n')
    const group = groupFor(content, item({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb' }))
    expect(group?.siblings.map((s) => s.tier)).toEqual(['early', 'late'])
  })
})

/** #595: no uniques fallback, so an unlisted unique drops to the last hide block. */
const CATCH_ALL = [
  'Show # $type->rares $tier->crafting',
  '\tRarity Rare',
  '\tBaseType == "Riveted Boots" "Steel Kite Shield"',
  '',
  'Show # $type->uniques $tier->t1',
  '\tRarity Unique',
  '\tBaseType == "Glorious Plate"',
  '',
  'Hide # $type->uniques $tier->hideable',
  '\tRarity Unique',
  '\tBaseType == "Coral Amulet"',
  '',
  'Hide # $type->hidelayer $tier->outdatedlevelflaska',
  '\tQuality 0',
  '\tClass == "Life Flasks" "Mana Flasks"',
  '\tBaseType "Large" "Medium" "Small"',
  '',
  'Hide # $type->hidelayer $tier->final',
  '\tClass "Life Flasks" "Mana Flasks" "Hybrid Flasks" "Shields"',
  '\tSetFontSize 18',
  '',
].join('\n')

describe('buildTierGroup on a catch-all', () => {
  const tiers = (over: Partial<PoeItem>): string[] | undefined =>
    groupFor(CATCH_ALL, item({ itemLevel: 83, ...over }))?.siblings.map((s) => s.tier)

  it('offers an unlisted unique the uniques tiers, plus where it sits now', () => {
    const shield = { itemClass: 'Shields', baseType: 'Steel Kite Shield', rarity: 'Unique', identified: false } as const
    expect(tiers(shield)).toEqual(['t1', 'hideable', 'final'])
    expect(groupFor(CATCH_ALL, item(shield))?.currentTier).toBe('final')
  })

  it('does not offer a non-unique the uniques tiers', () => {
    expect(tiers({ itemClass: 'Shields', baseType: 'Steel Kite Shield', rarity: 'Normal' })).toEqual(['final'])
  })

  it('offers a flask only the flask tiers that would take it', () => {
    const flask = { itemClass: 'Life Flasks', baseType: 'Divine Life Flask', rarity: 'Magic' } as const
    expect(tiers(flask)).toEqual(['outdatedlevelflaska', 'final'])
    expect(tiers({ ...flask, quality: 12 })).toEqual(['final'])
    expect(tiers({ ...flask, itemClass: 'Hybrid Flasks', baseType: 'Hallowed Hybrid Flask' })).toEqual(['final'])
  })
})

describe('an added stack size', () => {
  const filter = (tag: string): string =>
    [
      `Show # %D7 $type->currency->scalpelstacks->exalted-orb $tier->t1${tag}`,
      '\tStackSize >= 10',
      '\tClass == "Stackable Currency"',
      '\tBaseType == "Exalted Orb"',
      '\tSetFontSize 42',
      '',
      'Show # %H7 $type->currency $tier->b !currency_b',
      '\tClass == "Stackable Currency"',
      '\tBaseType == "Chaos Orb"',
      '\tSetFontSize 42',
      '',
      'Hide # %H6 $type->currency $tier->c !currency_c',
      '\tClass == "Stackable Currency"',
      '\tBaseType == "Exalted Orb"',
      '\tSetFontSize 40',
      '',
    ].join('\n')
  const orbs = item({ baseType: 'Exalted Orb', itemClass: 'Stackable Currency', stackSize: 12 })

  it('offers looks, with the block standing in for the one it follows', () => {
    const group = groupFor(filter(' !currency_b'), orbs)
    expect(group?.looks).toBe(true)
    expect(group?.currentTier).toBe('b')
    expect(group?.siblings.map((s) => [s.tier, s.blockIndex, s.visibility])).toEqual([
      ['b', 0, 'Show'],
      ['c', 2, 'Show'],
    ])
    expect(group?.siblings[1].block.conditions).toEqual(group?.siblings[0].block.conditions)
  })

  it('is a tier of its own once restyled', () => {
    const group = groupFor(filter(''), orbs)
    expect(group?.currentTier).toBe('custom')
    expect(group?.siblings.map((s) => s.tier)).toEqual(['custom', 'b', 'c'])
  })
})
