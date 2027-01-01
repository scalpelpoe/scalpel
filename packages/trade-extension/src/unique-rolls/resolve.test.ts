import { describe, expect, it } from 'vitest'
import { resolveUniqueRolls } from './resolve'
import type { UniqueRolls } from './types'

const data: UniqueRolls = {
  schemaVersion: 1,
  stats: ['explicit.life', 'implicit.regen'],
  uniques: { Headhunter: { 0: [50, 60], 1: [1.5, 3, 1] } },
}

describe('resolveUniqueRolls', () => {
  it('names the stats, and knows how fine each roll is', () => {
    expect(resolveUniqueRolls(data, 'Headhunter')).toEqual({
      status: 'rolls',
      rolls: {
        'explicit.life': { min: 50, max: 60, decimals: 0 },
        'implicit.regen': { min: 1.5, max: 3, decimals: 1 },
      },
    })
  })
  it('has nothing for a name that the file does not have, also one that every object has', () => {
    for (const name of ['Mageblood', 'constructor', '__proto__']) {
      expect(resolveUniqueRolls(data, name)).toEqual({ status: 'rolls', rolls: {} })
    }
  })
})
