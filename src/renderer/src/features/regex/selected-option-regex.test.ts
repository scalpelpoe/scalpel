import { describe, expect, it } from 'vitest'
import { RELIC_MODS } from '@shared/data/regex/relic-mods'
import { TABLET_MODS } from '@shared/data/regex/tablet-mods'
import { WAYSTONE_MODS } from '@shared/data/regex/waystone-mods'
import { selectedOptionRegex as upstream } from './__fixtures__/poe2re/SelectedOptionRegex'
import { generateBoundedValueRegex } from './number-regex-current'
import { buildRangeHints, selectedOptionRegex, selectedTradeMods } from './selected-option-regex'

const bounded = (min: string, max: string): string => generateBoundedValueRegex(min, max, false)
const ALL = [...WAYSTONE_MODS, ...TABLET_MODS, ...RELIC_MODS]

describe('selectedOptionRegex', () => {
  it('matches every roll at or above the selected minimum for descending ranges', () => {
    const descending = ALL.filter((mod) => mod.ranges[0]?.[0] > mod.ranges[0]?.[1])
    expect(descending.length).toBeGreaterThan(0)
    for (const mod of descending) {
      const [high, low] = mod.ranges[0]
      for (let min = low; min <= high; min++) {
        const re = new RegExp(selectedOptionRegex(mod, min, bounded), 'i')
        for (let roll = low; roll <= high; roll++) {
          const line = mod.text.replace('#', `${roll}(${high}-${low})`)
          expect(re.test(line), `${line} with minimum ${min}`).toBe(roll >= min)
        }
      }
    }
  })

  it('matches upstream for every waystone, tablet and relic mod with ordered endpoints', () => {
    for (const mod of ALL) {
      // The reference assumes the second endpoint is the maximum.
      const ranges = mod.ranges.map(([a, b]) => [Math.min(a, b), Math.max(a, b)])
      const value = ranges[0]?.[0] ?? 5
      const option = { name: mod.text, value, isSelected: true, ranges, regex: mod.regex }
      expect(selectedOptionRegex(mod, value, bounded), mod.text).toBe(upstream(option, false))
    }
  })

  it('every mod that offers a value input matches its own line at the minimum roll', () => {
    const failed: string[] = []
    for (const mod of ALL) {
      if (!buildRangeHints([mod]).has(mod.id)) continue
      const min = Math.min(...mod.ranges[0])
      const line = mod.text.replace('#', `${min}(${mod.ranges[0].join('-')})`).replaceAll('#', '1')
      if (!new RegExp(selectedOptionRegex(mod, min, bounded), 'i').test(line)) failed.push(line)
    }
    expect(failed).toEqual([])
  })

  it('puts the value after a fragment that precedes the number', () => {
    const mod = { regex: '^monsters h', text: 'Monsters have #% increased Effectiveness', ranges: [[10, 15]] }
    const re = new RegExp(selectedOptionRegex(mod, 13, bounded), 'i')
    expect(re.test('Monsters have 14(10-15)% increased Effectiveness')).toBe(true)
    expect(re.test('Monsters have 12(10-15)% increased Effectiveness')).toBe(false)
  })
})

describe('buildRangeHints', () => {
  it('shows the lower magnitude first without changing the source range', () => {
    const mod = { id: 1, regex: '% ma', text: '-#% maximum Player Resistances', ranges: [[10, 3]] }
    expect(buildRangeHints([mod]).get(mod.id)).toBe('3-10')
    expect(mod.ranges).toEqual([[10, 3]])
  })

  it('offers no value input when the fragment spans the number or the range is fractional', () => {
    const hints = buildRangeHints([
      { id: 1, regex: 'n \\d+%', text: 'Abysses in Map spawn #% increased Monsters', ranges: [[20, 30]] },
      { id: 2, regex: 'ges', text: '+# metres to Dodge Roll distance', ranges: [[0.2, 0.5]] },
      { id: 3, regex: 'mov', text: '#% increased Movement Speed', ranges: [[3, 10]] },
      { id: 4, regex: 'fee', text: 'Cursed with Enfeeble', ranges: [] },
    ])
    expect([...hints]).toEqual([[3, '3-10']])
  })
})

describe('selectedTradeMods', () => {
  it('pairs each selected mod with its own value, only where a slider is shown', () => {
    const mods = [
      { id: 10, text: 'Monsters have #% increased Effectiveness' },
      { id: 20, text: 'Map contains an additional Abyss' },
      { id: 30, text: '#% increased Gold found in Map' },
      { id: 40, text: '#% increased Pack Size in Map' },
    ]
    const hints = new Map([
      [10, '10-15'],
      [30, '25-35'],
      [40, '5-7'],
    ])
    const values = { 10: 15, 20: 3, 30: 30 }
    expect(selectedTradeMods(mods, new Set([10, 20, 40]), values, hints)).toEqual([
      { text: 'Monsters have #% increased Effectiveness', min: 15 },
      { text: 'Map contains an additional Abyss' },
      { text: '#% increased Pack Size in Map' },
    ])
  })
})
