import { describe, expect, it } from 'vitest'
import type { MapMod } from '@shared/data/regex/map-mods'
import {
  groupMapMods,
  orderGroupsByReward,
  parseMapModGrouping,
  serializeMapModGrouping,
  toggleMapModGrouping,
  withAffixKeys,
  type MapModGroup,
} from './map-mod-groups'

function mod(id: number, affix: MapMod['affix'], nightmare = false): MapMod {
  return { id, regex: '', text: `mod ${id}`, danger: 'harmless', nightmare, affix }
}

function group(key: string, mods: MapMod[]): MapModGroup {
  return { key, label: key[0].toUpperCase() + key.slice(1), color: `#${key}`, mods }
}

const DANGER_GROUPS = [
  group('nightmare', [mod(1, 'suffix', true), mod(2, 'prefix', true)]),
  group('lethal', [mod(3, 'prefix'), mod(4, 'suffix')]),
  group('mild', [mod(5, 'prefix')]),
]

const summary = (groups: MapModGroup[]) => groups.map((g) => [g.key, g.label, g.mods.map((m) => m.id)])

describe('groupMapMods', () => {
  it('passes danger groups through when only danger is on', () => {
    expect(groupMapMods(DANGER_GROUPS, { danger: true, affix: false })).toBe(DANGER_GROUPS)
  })

  it('splits into Prefixes then Suffixes, keeping row order, when only affix is on', () => {
    expect(summary(groupMapMods(DANGER_GROUPS, { danger: false, affix: true }))).toEqual([
      ['prefix', 'Prefixes', [2, 3, 5]],
      ['suffix', 'Suffixes', [1, 4]],
    ])
  })

  it('splits each danger tier into prefixes then suffixes when both are on, dropping empty halves', () => {
    const grouped = groupMapMods(DANGER_GROUPS, { danger: true, affix: true })
    expect(summary(grouped)).toEqual([
      ['prefix:nightmare', 'Nightmare prefixes', [2]],
      ['suffix:nightmare', 'Nightmare suffixes', [1]],
      ['prefix:lethal', 'Lethal prefixes', [3]],
      ['suffix:lethal', 'Lethal suffixes', [4]],
      ['prefix:mild', 'Mild prefixes', [5]],
    ])
    expect(grouped[2].color).toBe('#lethal')
  })

  it('lists every mod in one flat group, in danger order, when both are off', () => {
    expect(summary(groupMapMods(DANGER_GROUPS, { danger: false, affix: false }))).toEqual([
      ['all', 'All modifiers', [1, 2, 3, 4, 5]],
    ])
    expect(groupMapMods([], { danger: false, affix: false })).toEqual([])
  })
})

describe('toggleMapModGrouping', () => {
  it('turns either axis on or off independently, down to no grouping at all', () => {
    expect(toggleMapModGrouping({ danger: true, affix: false }, 'affix')).toEqual({ danger: true, affix: true })
    expect(toggleMapModGrouping({ danger: true, affix: true }, 'danger')).toEqual({ danger: false, affix: true })
    expect(toggleMapModGrouping({ danger: true, affix: false }, 'danger')).toEqual({ danger: false, affix: false })
  })
})

describe('withAffixKeys', () => {
  it('adds the prefix and suffix variant of each key', () => {
    expect(withAffixKeys(['mild'])).toEqual(['mild', 'prefix:mild', 'suffix:mild'])
  })
})

describe('map grouping storage', () => {
  it('round-trips every reachable state', () => {
    for (const g of [
      { danger: true, affix: false },
      { danger: false, affix: true },
      { danger: true, affix: true },
      { danger: false, affix: false },
    ]) {
      expect(parseMapModGrouping(serializeMapModGrouping(g))).toEqual(g)
    }
  })

  it('reads the single value the one-axis switch stored', () => {
    expect(parseMapModGrouping('affix')).toEqual({ danger: false, affix: true })
    expect(parseMapModGrouping('danger')).toEqual({ danger: true, affix: false })
  })

  it('falls back to danger for anything unrecognised', () => {
    expect(parseMapModGrouping('garbage')).toEqual({ danger: true, affix: false })
    expect(parseMapModGrouping('')).toEqual({ danger: true, affix: false })
  })
})

describe('orderGroupsByReward', () => {
  const rewarded = (id: number, danger: MapMod['danger'], quantity: number): MapMod => ({
    ...mod(id, 'prefix'),
    danger,
    rewards: { quantity },
  })

  it('ranks an affix-only group across danger tiers, not tier by tier', () => {
    const tiers = [
      group('lethal', [rewarded(1, 'lethal', 10)]),
      group('dangerous', [rewarded(2, 'dangerous', 30), rewarded(3, 'dangerous', 5)]),
    ]
    const [prefixes] = orderGroupsByReward(groupMapMods(tiers, { danger: false, affix: true }), {})
    expect(prefixes.label).toBe('Prefixes · by reward')
    expect(prefixes.mods.map((m) => m.id)).toEqual([2, 1, 3])
  })
})
