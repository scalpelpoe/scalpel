import { describe, expect, it } from 'vitest'
import { getWaystoneMods, WAYSTONE_MODS } from './waystone-mods'
import { waystoneRegex } from './vendor/waystones/Waystone.Gen'
import bonusData from './waystone-rewards.json'

describe('Waystone modifier metadata', () => {
  it('preserves every pinned ID and displays only the bonuses available for that ID', () => {
    const ids = WAYSTONE_MODS.map((mod) => mod.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(waystoneRegex.map((mod) => mod.id))
    const bonuses = new Map(Object.entries(bonusData.byId))
    for (const mod of WAYSTONE_MODS) {
      const entry = bonuses.get(String(mod.id))
      expect(mod.modType, mod.text).toBe(entry?.type)
      expect(mod.rewards, mod.text).toEqual(entry?.rewards ?? {})
      if (!entry) expect(mod.danger, mod.text).toBeUndefined()
      for (const value of Object.values(mod.rewards)) expect(value, mod.text).toBeGreaterThan(0)
    }
  })

  it('keeps the same affix, risk and rewards when the client language changes', () => {
    const metadata = (mods: typeof WAYSTONE_MODS) =>
      mods.map(({ id, affix, modType, danger, rewards }) => ({ id, affix, modType, danger, rewards }))
    expect(metadata(getWaystoneMods('tr'))).toEqual(metadata(WAYSTONE_MODS))
    expect(WAYSTONE_MODS.find((mod) => mod.id === -1486983403)).toMatchObject({
      affix: 'PREFIX',
      danger: 'lethal',
      rewards: { itemRarity: 16, dropChance: 20 },
    })
  })
})
