import { describe, expect, it } from 'vitest'
import { maxStackOf } from './max-stack'

describe('maxStackOf', () => {
  it('trusts the copied text over the table', () => {
    expect(maxStackOf({ baseType: 'Exalted Orb', maxStackSize: 40 })).toBe(40)
  })

  it('looks the currency up when the text gives the limit of a currency tab', () => {
    expect(maxStackOf({ baseType: 'Exalted Orb', maxStackSize: 5000 })).toBe(20)
    expect(maxStackOf({ baseType: 'Divine Orb', maxStackSize: 5000 })).toBe(10)
  })

  it('looks the currency up when the item was not copied', () => {
    expect(maxStackOf({ baseType: 'Chaos Orb' })).toBe(20)
  })

  it('is unknown for a currency the table does not have', () => {
    expect(maxStackOf({ baseType: 'Some New Orb', maxStackSize: 5000 })).toBeUndefined()
  })
})
