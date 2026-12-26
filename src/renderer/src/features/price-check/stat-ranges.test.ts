import { describe, expect, it } from 'vitest'
import { adjustStatRange, loosenStatRange, setExactRoll } from './stat-ranges'
import type { StatFilter } from './types'

function row(props: Partial<StatFilter> = {}): StatFilter {
  return {
    id: 'explicit.life',
    type: 'explicit',
    text: '+120 to maximum Life',
    value: 120,
    min: 100,
    max: null,
    enabled: true,
    ...props,
  }
}

describe('adjustStatRange', () => {
  it('steps from the current bounds, preserving the item roll and empty ends', () => {
    const lower = adjustStatRange(row(), -1)
    expect(lower).toMatchObject({ value: 120, min: 90, max: null })
    expect(adjustStatRange(lower, 1)).toMatchObject({ value: 120, min: 99, max: null })
    expect(adjustStatRange(row({ min: null, max: 50 }), 1)).toMatchObject({ min: null, max: 55 })
  })

  it('raises and lowers signed bounds in the same direction', () => {
    const stat = row({ min: -40, max: 50 })
    expect(adjustStatRange(stat, 1)).toMatchObject({ min: -36, max: 55 })
    expect(adjustStatRange(stat, -1)).toMatchObject({ min: -44, max: 45 })
  })

  it('uses scrub precision, including at half steps, and keeps computed totals integral', () => {
    const aps = row({ id: 'weapon.aps', type: 'weapon', value: 1.45, min: 1.45 })
    expect(adjustStatRange(aps, -1).min).toBe(1.31)
    expect(adjustStatRange(aps, 1).min).toBe(1.6)
    expect(adjustStatRange(row({ type: 'pseudo', value: 53.2, min: 41 }), 1).min).toBe(45)
    expect(adjustStatRange(row({ aggregated: true, value: 83.5, min: 76 }), -1).min).toBe(68)
    expect(adjustStatRange(row({ aggregated: true, min: 14.5 }), 1).min).toBe(16)
    expect(adjustStatRange(row({ value: 30, min: 30, fixedRoll: true }), 1).min).toBe(33)
  })

  it('respects the input caps, including stored experience', () => {
    expect(adjustStatRange(row({ min: -99000, max: 99000 }), 1).max).toBe(99999)
    expect(adjustStatRange(row({ min: -99000, max: 99000 }), -1).min).toBe(-99999)
    const lens = row({ id: 'misc.stored_experience', type: 'currency', min: 1_900_000_000 })
    expect(adjustStatRange(lens, 1).min).toBe(2_000_000_000)
  })

  it('skips empty, invalid, categorical, inactive and chip rows', () => {
    for (const stat of [
      row({ min: null }),
      row({ min: 100, max: 99 }),
      row({ min: NaN, max: 60 }),
      row({ max: Infinity }),
      row({ enabled: false }),
      row({ option: 2 }),
      row({ type: 'misc' }),
      row({ type: 'timeless' }),
      row({ type: 'socket' }),
      row({ type: 'mercenary' }),
      row({ type: 'ultimatum' }),
    ]) {
      expect(adjustStatRange(stat, -1)).toBe(stat)
    }
  })

  it('leaves level brackets, granted skills, tier and socket counts alone in both directions', () => {
    for (const props of [
      { type: 'gem', id: 'misc.gem_level' },
      { type: 'gem', id: 'misc.req_level' },
      { type: 'gem', id: 'misc.gem_sockets' },
      { type: 'gem', id: 'misc.ilvl' },
      { type: 'skill' },
      { type: 'heist' },
      { type: 'implicit', text: '+6 to Level of all Skill Gems' },
      { text: '+6 to Level of all Projectile Skills (Fractured)' },
      { text: 'Socketed Gems are Supported by Level 20 Faster Attacks' },
      { type: 'enchant', text: 'Adds 8 Passive Skills', min: null },
      { type: 'explicit', text: '1 Added Passive Skill is a Jewel Socket' },
      { randomSupport: true },
      { type: 'map', id: 'map.map_tier' },
      { type: 'pseudo', id: 'misc.area_level' },
      { id: 'socket.white_sockets' },
    ]) {
      const stat = row({ value: 20, min: 20, max: 20, ...props })
      expect(adjustStatRange(stat, -1)).toBe(stat)
      expect(adjustStatRange(stat, 1)).toBe(stat)
    }
    const quality = row({ type: 'gem', id: 'misc.quality', min: 20, value: 20 })
    expect(adjustStatRange(quality, -1).min).toBe(18)
  })

  it('still scales the stats a cluster jewel grants', () => {
    const stat = row({ text: 'Added Small Passive Skills also grant: +10 to Strength', value: 10, min: 10 })
    expect(adjustStatRange(stat, -1).min).toBe(9)
  })

  it('returns to exact values without inverting a range or filling a max-only minimum', () => {
    expect(setExactRoll(adjustStatRange(row({ max: 120 }), -1))).toMatchObject({ min: 120, max: 120 })
    expect(setExactRoll(row({ min: null, max: 110 }))).toMatchObject({ min: null, max: 120 })
  })
})

describe('loosenStatRange', () => {
  it('lowers the minimum and raises the maximum', () => {
    expect(loosenStatRange(row({ min: 100, max: 200 }), 10)).toMatchObject({ min: 90, max: 220 })
    expect(loosenStatRange(row({ min: null, max: 100 }), 20)).toMatchObject({ min: null, max: 120 })
    expect(loosenStatRange(row({ min: -10, max: null }), 30)).toMatchObject({ min: -13, max: null })
  })

  it('returns the same row when there is nothing to widen', () => {
    const off = row({ enabled: false })
    expect(loosenStatRange(off, 10)).toBe(off)
  })
})
