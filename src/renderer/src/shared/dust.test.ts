import { describe, expect, it } from 'vitest'
import type { PoeItem } from '@shared/types'
import { getDustInfo } from './dust'

function unique(overrides: Partial<PoeItem>): PoeItem {
  return {
    rarity: 'Unique',
    name: 'Waxen Soul',
    baseType: "Saint's Hauberk",
    itemLevel: 83,
    quality: 0,
    influence: [],
    identified: true,
    ...overrides,
  } as PoeItem
}

describe('getDustInfo', () => {
  // Ground truth from the in-game Kingsmarch disenchant tooltip (#690).
  it('matches the in-game value for Waxen Soul at 5% quality', () => {
    expect(getDustInfo(unique({ quality: 5 }))).toEqual({ value: 321180 })
  })

  it('matches the in-game value for Waxen Soul at 20% quality', () => {
    expect(getDustInfo(unique({ quality: 20 }))).toEqual({ value: 408775 })
  })

  it('gives an unidentified Waxen Soul base an up-to estimate', () => {
    const info = getDustInfo(unique({ name: '', identified: false, quality: 0 }))
    expect(info?.upTo).toBe(true)
    expect(info?.value).toBeGreaterThan(0)
  })
})
