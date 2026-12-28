import { describe, expect, it } from 'vitest'
import { slotFits, slotsOf } from './slots.mjs'
import { base, mod } from './test-setup.mjs'

describe('slotsOf', () => {
  it('joins the slots of all families', () => {
    const families = { delve: { A: ['Ring'] }, haunted: { A: ['Belt'], B: ['Boots'] } }
    expect(slotsOf('A', families)).toEqual(['Ring', 'Belt'])
    expect(slotsOf('C', families)).toBeUndefined()
  })
})

describe('slotFits', () => {
  const plain = mod('suffix')
  const boots = (...tags) => base('Boots', { tags })
  it('compares the class, the attribute and the base name', () => {
    expect(slotFits(['Ring'], plain, base('Ring'))).toBe(true)
    expect(slotFits(['Ring'], plain, base('Belt'))).toBe(false)
    expect(slotFits(['Boots/int_armour'], plain, boots('int_armour'))).toBe(true)
    expect(slotFits(['Boots/int_armour'], plain, boots('str_armour'))).toBe(false)
    expect(slotFits(['Jewel/Ruby'], plain, base('Jewel', { name: 'Ruby' }))).toBe(true)
    expect(slotFits(['Jewel/Ruby'], plain, base('Jewel', { name: 'Time-Lost Ruby' }))).toBe(false)
  })
  it('gives a base without a page of its own what its class has, if its local stats fit', () => {
    const evasion = mod('prefix', { stats: [{ id: 'local_base_evasion_rating' }] })
    expect(slotFits(['Boots/int_armour'], plain, boots('ward_armour'))).toBe(true)
    expect(slotFits(['Boots/dex_armour'], evasion, boots('ward_armour'))).toBe(false)
    expect(slotFits(['Jewel/Ruby'], plain, base('Jewel', { name: 'Timeless Jewel' }))).toBe(false)
  })
})
