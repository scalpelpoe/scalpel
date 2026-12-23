import { describe, expect, it } from 'vitest'
import { getWaystoneMods, WAYSTONE_MODS } from './waystone-mods'
import bonusData from './waystone-rewards.json'

describe('Waystone modifier metadata', () => {
  it('covers the pinned IDs and has a reviewed rating and both base bonuses for every current mod', () => {
    const ids = new Set(WAYSTONE_MODS.map((mod) => mod.id))
    expect(ids.size).toBe(WAYSTONE_MODS.length)
    expect(new Set(Object.keys(bonusData.byId).map(Number))).toEqual(ids)
    for (const mod of WAYSTONE_MODS) {
      expect(mod.danger, mod.text).toBeDefined()
      expect(mod.rewards.dropChance, mod.text).toBeGreaterThan(0)
      expect(Object.keys(mod.rewards), mod.text).toHaveLength(2)
    }
  })

  it('keeps the same affix, risk and rewards when the client language changes', () => {
    const metadata = (mods: typeof WAYSTONE_MODS) =>
      mods.map(({ id, affix, danger, rewards }) => ({ id, affix, danger, rewards }))
    expect(metadata(getWaystoneMods('tr'))).toEqual(metadata(WAYSTONE_MODS))
    expect(WAYSTONE_MODS.find((mod) => mod.id === -1486983403)).toMatchObject({
      affix: 'PREFIX',
      danger: 'lethal',
      rewards: { itemRarity: 16, dropChance: 20 },
    })
  })
})
