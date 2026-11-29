import { describe, expect, it } from 'vitest'
import type { MapMod } from '@shared/data/regex/map-mods'
import { groupByAffix, parseMapModGrouping, type MapModGroup } from './map-mod-groups'

function mod(id: number, affix: MapMod['affix'], nightmare = false): MapMod {
  return { id, regex: '', text: `mod ${id}`, danger: 'harmless', nightmare, affix }
}

function group(key: string, mods: MapMod[]): MapModGroup {
  return { key, label: key, color: '#fff', mods }
}

describe('groupByAffix', () => {
  it('splits the danger groups into Prefixes then Suffixes, keeping row order', () => {
    const grouped = groupByAffix([
      group('nightmare', [mod(1, 'suffix', true), mod(2, 'prefix', true)]),
      group('lethal', [mod(3, 'prefix'), mod(4, 'suffix')]),
      group('mild', [mod(5, 'prefix')]),
    ])
    expect(grouped.map((g) => [g.key, g.label, g.mods.map((m) => m.id)])).toEqual([
      ['prefix', 'Prefixes', [2, 3, 5]],
      ['suffix', 'Suffixes', [1, 4]],
    ])
  })

  it('drops an affix group with no visible mods', () => {
    const grouped = groupByAffix([group('lethal', [mod(1, 'suffix')])])
    expect(grouped.map((g) => g.key)).toEqual(['suffix'])
  })
})

describe('parseMapModGrouping', () => {
  it('falls back to danger for anything but a stored affix choice', () => {
    expect(parseMapModGrouping('affix')).toBe('affix')
    expect(parseMapModGrouping('danger')).toBe('danger')
    expect(parseMapModGrouping('garbage')).toBe('danger')
  })
})
