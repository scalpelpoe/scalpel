import { describe, expect, it } from 'vitest'
import { localFits } from './locals.mjs'

const mod = (...ids) => ({ stats: ids.map((id) => ({ id })) })
const RING = { item_class: 'Ring', properties: {} }
const ROBE = { item_class: 'Body Armour', properties: { energy_shield: { min: 1, max: 2 }, movement_speed: -3 } }

describe('localFits', () => {
  it.each([
    ['local_energy_shield', true],
    ['local_energy_shield_+%', true],
    ['local_base_physical_damage_reduction_rating', false],
    ['local_evasion_rating_+%', false],
    ['local_ward_+%', false],
    ['local_additional_block_chance_%', false],
  ])('keeps %s on armour with that defence', (id, onRobe) => {
    expect(localFits(mod(id), ROBE)).toBe(onRobe)
    expect(localFits(mod(id), RING)).toBe(false)
  })

  it('allows every other stat anywhere', () => {
    const others = [
      'accuracy_rating',
      'local_socketed_gem_level_+',
      'local_critical_strike_chance_+%_if_item_corrupted',
      'local_maximum_energy_shield_+%_if_item_corrupted',
      'local_display_grants_skill_anger_level',
    ]
    expect(localFits(mod(...others), RING)).toBe(true)
    expect(localFits({}, RING)).toBe(true)
  })

  it('needs every stat of a mod to fit', () => {
    expect(localFits(mod('spell_damage_+%', 'local_energy_shield'), RING)).toBe(false)
  })
})
