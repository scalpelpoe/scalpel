import { describe, expect, it } from 'vitest'
import { waystoneBonuses } from './build-waystone-rewards.js'

const options = { name: 'Infernal', prefix: true, tags: ['map_key_low', 'map_key_high'] }
const tier = (tag, min, max = min) => ({
  type: 'MapMonsterDamageAsFire',
  name: 'Infernal',
  generation_type: 'prefix',
  spawn_weights: [{ tag, weight: 1 }],
  stats: [
    { id: 'map_map_item_drop_chance_+%_final_from_map', min: 15, max: 15 },
    { id: 'map_monster_potency_+%_final_from_map', min, max },
  ],
})

describe('waystone reward sync', () => {
  const low = tier('map_key_low', 16)
  const high = tier('map_key_high', 16)

  it('only uses matching affix slots and positive spawn weights', () => {
    expect(waystoneBonuses(options, [
      low, high,
      { ...high, generation_type: 'suffix', stats: [] },
      { ...high, spawn_weights: [{ tag: 'map_key_high', weight: 0 }], stats: [] },
    ])).toEqual({ type: low.type, rewards: { dropChance: 15, monsterEffectiveness: 16 } })
  })

  it('omits a bonus when different tiers or rolls could give different percentages', () => {
    for (const other of [tier('map_key_high', 15), tier('map_key_high', 16, 17)]) {
      expect(waystoneBonuses(options, [low, other]).rewards).toEqual({ dropChance: 15 })
    }
  })

  it('rejects incomplete and ambiguous joins', () => {
    expect(() => waystoneBonuses(options, [low])).toThrow(/Missing waystone tier/)
    expect(() => waystoneBonuses(options, [low, { ...high, type: 'AnotherMod' }])).toThrow(/Ambiguous/)
  })
})
