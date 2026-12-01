import { describe, expect, it } from 'vitest'
import type { MapMod } from '@shared/data/regex/map-mods'
import { orderByReward, rankMapRewards, rewardScore } from './map-reward-plan'

function mod(id: number, text: string, rewards: MapMod['rewards']): MapMod {
  return { id, regex: '', text, danger: 'lethal', nightmare: false, affix: 'prefix', rewards }
}

const low = mod(1, 'low', { rarity: 6, quantity: 10, packsize: 4 })
const high = mod(2, 'high', { rarity: 11, quantity: 19, packsize: 7 })
const currency = mod(3, 'currency', { morecurrency: 47, rarity: 8 })
const tieB = mod(4, 'b tie', { rarity: 8, quantity: 13, packsize: 5 })
const tieA = mod(5, 'a tie', { rarity: 8, quantity: 13, packsize: 5 })

describe('rewardScore', () => {
  it('sums the base bonuses when no minimum is set', () => {
    expect(rewardScore(high, {})).toBe(37)
  })

  it('counts each minimum equally, capped at one', () => {
    expect(rewardScore(currency, { morecurrency: 40, rarity: 16 })).toBe(1.5)
  })
})

describe('orderByReward', () => {
  it('orders the same mods highest score first, ties by text', () => {
    expect(orderByReward([low, tieB, high, tieA], {}).map((m) => m.text)).toEqual(['high', 'a tie', 'b tie', 'low'])
  })

  it('follows the minimums when set', () => {
    expect(orderByReward([high, currency], { morecurrency: 50 }).map((m) => m.text)).toEqual(['currency', 'high'])
  })
})

describe('rankMapRewards', () => {
  it('splits the ranking into mods that score and mods that add nothing', () => {
    expect(
      rankMapRewards([high, low, currency], { morecurrency: 50 }).map((g) => [g.key, g.mods.map((m) => m.text)]),
    ).toEqual([
      ['contributors', ['currency']],
      ['other', ['high', 'low']],
    ])
  })
})
