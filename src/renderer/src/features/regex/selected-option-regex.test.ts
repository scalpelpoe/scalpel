import { describe, expect, it } from 'vitest'
import { RELIC_MODS } from '@shared/data/regex/relic-mods'
import { TABLET_MODS } from '@shared/data/regex/tablet-mods'
import { WAYSTONE_MODS } from '@shared/data/regex/waystone-mods'
import { selectedOptionRegex as upstream } from './__fixtures__/poe2re/SelectedOptionRegex'
import { generateBoundedValueRegex } from './number-regex-current'
import { buildRangeHints, selectedOptionRegex } from './selected-option-regex'

const bounded = (min: string, max: string): string => generateBoundedValueRegex(min, max, false)
const ALL = [...WAYSTONE_MODS, ...TABLET_MODS, ...RELIC_MODS]

describe('selectedOptionRegex', () => {
  it('matches upstream for every waystone, tablet and relic mod', () => {
    for (const mod of ALL) {
      const value = mod.ranges[0]?.[0] ?? 5
      const option = { name: mod.text, value, isSelected: true, ranges: mod.ranges, regex: mod.regex }
      expect(selectedOptionRegex(mod, value, bounded), mod.text).toBe(upstream(option, false))
    }
  })

  it('every mod that offers a value input matches its own line at the minimum roll', () => {
    const failed: string[] = []
    for (const mod of ALL) {
      if (!buildRangeHints([mod]).has(mod.id)) continue
      const [min, max] = mod.ranges[0]
      const line = mod.text.replace('#', `${min}(${min}-${max})`).replaceAll('#', '1')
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
