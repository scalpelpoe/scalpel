import { expect, it } from 'vitest'
import type { Tier, TierSection } from '../mod-tiers/resolve'
import { coverBoth, createTierPicker, listKeyOf } from './tier-picker'

const tier = (n: number, min: number, max: number): Tier => ({ tier: n, name: `N${n}`, ilvl: 1, min, max, text: '' })
const section = (...tiers: Tier[]): TierSection => ({ affix: 'prefix', with: null, source: null, tiers })
const ring = { label: 'Ring', sections: [section(tier(1, 120, 139), tier(2, 100, 119), tier(3, 80, 99))] }
const chest = { label: 'Body Armour', sections: [section(tier(1, 225, 250), tier(2, 200, 224))] }
const base = { ...ring, label: null }
const none = { last: null, value: null }

it('starts on the best tier of a base, or on the one the number is in', () => {
  expect(createTierPicker([base], none).picked()?.tier.tier).toBe(1)
  expect(createTierPicker([base], { last: null, value: 105 }).picked()?.tier.tier).toBe(2)
})
it('narrows by what is typed, and picks T1 before T10', () => {
  const many = { label: null, sections: [section(...Array.from({ length: 11 }, (_, i) => tier(i + 1, 1, 2)))] }
  const p = createTierPicker([many], none)
  p.digit('1')
  expect(p.view().rows.map((r) => r.tier.tier)).toEqual([1, 10, 11])
  expect(p.picked()?.tier.tier).toBe(1)
})
it('has nothing to pick for a tier that does not exist', () => {
  const p = createTierPicker([base], none)
  p.digit('9')
  expect(p.view()).toEqual({ typed: 't9', rows: [], active: -1 })
  expect(p.picked()).toBeNull()
})
it('does not guess between item types until one is chosen', () => {
  const p = createTierPicker([ring, chest], none)
  p.digit('2')
  expect(p.view().rows).toHaveLength(2)
  expect(p.picked()).toBeNull()
  p.move(1)
  expect(p.picked()?.group).toBe(0)
})
it('starts in the item type the row used before', () => {
  const last = { label: 'Body Armour', affix: 'prefix', with: null, source: null } as const
  const p = createTierPicker([ring, chest], { last, value: null })
  p.digit('2')
  expect(p.picked()).toMatchObject({ group: 1, tier: { min: 200 } })
})
it('starts in the hybrid list the row used before, and in the plain one when that is gone', () => {
  const hybrid = { ...section(tier(1, 30, 39), tier(2, 20, 29)), with: '#% increased Armour' }
  const both = { label: null, sections: [ring.sections[0], hybrid] }
  const last = listKeyOf([both], { group: 0, section: 1, tier: hybrid.tiers[0] })
  expect(createTierPicker([both], { last, value: null }).picked()).toMatchObject({ section: 1, tier: { tier: 1 } })
  expect(createTierPicker([base], { last, value: null }).picked()).toMatchObject({ section: 0, tier: { tier: 1 } })
})
it('gives back digits, then asks to close', () => {
  const p = createTierPicker([base], none)
  p.digit('2')
  expect(p.backspace()).toBe(true)
  expect(p.view().typed).toBe('t')
  expect(p.backspace()).toBe(false)
})
it('covers both tiers, also when lower is better', () => {
  expect(coverBoth(tier(2, 100, 119), tier(1, 120, 139))).toEqual({ min: 100, max: 139 })
  expect(coverBoth(tier(2, -50, -46), tier(1, -55, -51))).toEqual({ min: -55, max: -46 })
})

it('highlights nothing between item types until a move, which goes to the first row either way', () => {
  for (const by of [1, -1] as const) {
    const p = createTierPicker([ring, chest], { last: null, value: 210 })
    expect(p.view().active).toBe(-1)
    expect(p.picked()).toBeNull()
    p.move(by)
    expect(p.view().active).toBe(0)
  }
})
it('stays in the list moved to, and highlights nothing once that list has no rows', () => {
  const p = createTierPicker([ring, chest], none)
  for (let i = 0; i < 4; i++) p.move(1)
  expect(p.picked()).toMatchObject({ group: 1, tier: { tier: 1 } })
  p.digit('2')
  expect(p.picked()).toMatchObject({ group: 1, tier: { tier: 2 } })
  p.backspace()
  expect(p.picked()).toMatchObject({ group: 1, tier: { tier: 1 } })
  p.digit('3')
  expect(p.view().rows).toHaveLength(1)
  expect(p.picked()).toBeNull()
})
it('highlights a row of the list used before from the start', () => {
  const last = listKeyOf([ring, chest], { group: 1, section: 0, tier: chest.sections[0].tiers[0] })
  expect(createTierPicker([ring, chest], { last, value: null }).view().active).toBe(3)
  expect(createTierPicker([ring, chest], { last, value: 210 }).picked()).toMatchObject({ group: 1, tier: { tier: 2 } })
  expect(createTierPicker([ring, chest], { last, value: 105 }).picked()).toMatchObject({ group: 1, tier: { tier: 1 } })
  const p = createTierPicker([ring, chest], { last, value: null })
  p.digit('3')
  expect(p.picked()).toBeNull()
})
it('counts a list used before that is in no group as none', () => {
  const last = { label: 'Boots', affix: 'prefix', with: null, source: null } as const
  expect(createTierPicker([ring, chest], { last, value: null }).picked()).toBeNull()
})
it('takes the first row when only another list of the one group has the tier', () => {
  const hybrid = { ...section(tier(1, 30, 39), tier(4, 1, 9)), with: '#% increased Armour' }
  const p = createTierPicker([{ label: null, sections: [ring.sections[0], hybrid] }], none)
  p.digit('4')
  expect(p.picked()).toMatchObject({ section: 1, tier: { tier: 4 } })
  p.backspace()
  expect(p.picked()).toMatchObject({ section: 0, tier: { tier: 1 } })
})
it('takes the best tier for a number that no tier holds', () => {
  expect(createTierPicker([base], { last: null, value: 500 }).picked()?.tier.tier).toBe(1)
})
it('goes back to the highlight it opened with once the digits are gone, unless the player moved', () => {
  const p = createTierPicker([base], { last: null, value: 105 })
  p.digit('3')
  p.backspace()
  expect(p.picked()?.tier.tier).toBe(2)
  p.digit('3')
  p.move(1)
  p.backspace()
  expect(p.picked()?.tier.tier).toBe(1)

  const types = createTierPicker([ring, chest], { last: null, value: 105 })
  types.digit('2')
  types.backspace()
  expect(types.picked()).toBeNull()
})
it('keeps the order of groups, sections and tiers', () => {
  const hybrid = { ...section(tier(1, 30, 39)), with: '#% increased Armour' }
  const p = createTierPicker([{ label: 'Ring', sections: [ring.sections[0], hybrid] }, chest], none)
  expect(p.view().rows.map((r) => [r.group, r.section, r.tier.tier])).toEqual([
    [0, 0, 1],
    [0, 0, 2],
    [0, 0, 3],
    [0, 1, 1],
    [1, 0, 1],
    [1, 0, 2],
  ])
})
it('matches the start of the tier number, so a leading 0 matches nothing', () => {
  const many = { label: null, sections: [section(tier(1, 1, 2), tier(10, 1, 2), tier(21, 1, 2))] }
  const p = createTierPicker([many], none)
  p.digit('0')
  expect(p.view()).toEqual({ typed: 't0', rows: [], active: -1 })
  p.backspace()
  p.digit('1')
  expect(p.view().rows.map((r) => r.tier.tier)).toEqual([1, 10])
})
it('tells lists apart by all four fields', () => {
  const plain = ring.sections[0]
  const others: TierSection[] = [
    { ...plain, affix: 'suffix' },
    { ...plain, with: '#% increased Armour' },
    { ...plain, source: 'Shaper' },
  ]
  const groups = [
    { label: 'Ring', sections: [plain, ...others] },
    { label: 'Amulet', sections: [plain] },
  ]
  const rows = [...others.map((_, i) => ({ group: 0, section: i + 1 })), { group: 1, section: 0 }]
  for (const row of rows) {
    const last = listKeyOf(groups, { ...row, tier: plain.tiers[0] })
    expect(createTierPicker(groups, { last, value: null }).picked()).toMatchObject(row)
  }
})
it('stops at both ends', () => {
  const p = createTierPicker([base], none)
  p.move(-1)
  expect(p.view().active).toBe(0)
  for (let i = 0; i < 5; i++) p.move(1)
  expect(p.view().active).toBe(2)
})
