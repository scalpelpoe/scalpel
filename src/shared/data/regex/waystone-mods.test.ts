import { describe, expect, it } from 'vitest'
import { getWaystoneMods, WAYSTONE_MODS } from './waystone-mods'
import { waystoneRegex } from './vendor/waystones/Waystone.Gen'
import bonusData from './waystone-rewards.json'
import dangerData from './waystone-danger.json'
import en from '../../../../messages/en.json'
import tr from '../../../../messages/tr.json'

describe('Waystone modifier metadata', () => {
  it('preserves every pinned ID and displays only the bonuses available for that ID', () => {
    const ids = WAYSTONE_MODS.map((mod) => mod.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(waystoneRegex.map((mod) => mod.id))
    const bonuses = new Map(Object.entries(bonusData.byId))
    for (const mod of WAYSTONE_MODS) {
      const entry = bonuses.get(String(mod.id))
      expect(mod.rewards, mod.text).toEqual(entry?.rewards ?? {})
      if (!entry) expect(mod.risk, mod.text).toBeUndefined()
      for (const value of Object.values(mod.rewards)) expect(value, mod.text).toBeGreaterThan(0)
    }
  })

  it('validates reviewed entries without requiring a rating for every new modifier', () => {
    const knownTypes = new Set(Object.values(bonusData.byId).map((entry) => entry.type))
    for (const [type, definition] of Object.entries(dangerData)) {
      expect(knownTypes.has(type), type).toBe(true)
      expect(['lethal', 'dangerous', 'annoying', 'mild']).toContain(definition.level)
      expect(definition.reason).toBeTruthy()
      for (const [field, key] of Object.entries(definition)) {
        if (field === 'level') continue
        expect(['reason', 'combination', 'mitigation']).toContain(field)
        expect(key).toMatch(/^regex_waystone_risk_/)
        for (const catalog of [en, tr]) {
          expect((catalog as Record<string, string>)[key], key).toMatch(/\S/)
        }
      }
    }
  })

  it('keeps the same affix, risk and rewards when the client language changes', () => {
    const metadata = (mods: typeof WAYSTONE_MODS) =>
      mods.map(({ id, affix, risk, rewards }) => ({ id, affix, risk, rewards }))
    expect(metadata(getWaystoneMods('tr'))).toEqual(metadata(WAYSTONE_MODS))
    expect(WAYSTONE_MODS.find((mod) => mod.id === -1486983403)).toMatchObject({
      affix: 'PREFIX',
      risk: { level: 'lethal' },
      rewards: { itemRarity: 16, dropChance: 20 },
    })
  })
})
