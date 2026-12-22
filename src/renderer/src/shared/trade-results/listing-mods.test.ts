import { describe, expect, it } from 'vitest'
import type { StatFilter } from '../../features/price-check/types'
import { buildModSearch, listingMods } from './listing-mods'

function stat(id: string, text: string, value: number | null, overrides?: Partial<StatFilter>): StatFilter {
  return { id, type: id.split('.')[0], text, value, enabled: true, min: null, max: null, ...overrides }
}

const fire = stat('explicit.stat_fire', '+44% to Fire Resistance', 44, { min: 40 })
const life = stat('explicit.stat_life', '+100 to maximum Life', 100, { enabled: false })
const total = stat('pseudo.pseudo_total_elemental_resistance', 'Total Elemental Resistance: 75', 75, {
  weightFilters: [{ id: 'explicit.stat_fire' }, { id: 'implicit.stat_cold' }, { id: 'rune.stat_lightning' }],
})

describe('listing modifier comparisons', () => {
  it('separates flat and percent rolls, ignores the edited minimum, and highlights only extras', () => {
    const search = buildModSearch([
      stat('explicit.stat_ev', '+390 to Evasion Rating', 390),
      stat('explicit.stat_pct', '108% increased Evasion Rating', 108),
      fire,
      life,
    ])
    const { explicit } = listingMods(
      {
        explicitMods: [
          '+42% to Fire Resistance',
          '+120 to maximum Life',
          '110% increased Evasion Rating',
          '+390 to Evasion Rating',
        ],
      },
      search,
    )
    expect(explicit.map((line) => line.comparison)).toEqual([
      { direction: 'down', original: 44 },
      'extra',
      { direction: 'up', original: 108 },
      'matched',
    ])
  })

  it('prefers ids over wording, keeps implicit and explicit lines separate, and sorts the marks with the tiers', () => {
    const search = buildModSearch([fire, stat('fractured.stat_dex', '+30 to Dexterity (Fractured)', 30)])
    const data = {
      explicitMods: ['+45% to Fire Resistance', '+30 to Dexterity', '+49% to Fire Resistance'],
      fracturedMods: ['+30 to Dexterity'],
      implicitMods: ['+45% to Fire Resistance'],
      modStatIds: {
        explicit: { '+45% to Fire Resistance': fire.id, '+49% to Fire Resistance': 'explicit.stat_other' },
        fractured: { '+30 to Dexterity': 'explicit.stat_dex' },
      },
      modTiers: { '+45% to Fire Resistance': { tier: 'S2', name: '', ranges: '' } },
    }
    const { explicit, implicit } = listingMods(data, search)
    expect(explicit.map((line) => [line.text, line.comparison])).toEqual([
      ['+30 to Dexterity', 'matched'],
      ['+45% to Fire Resistance', { direction: 'up', original: 44 }],
      ['+49% to Fire Resistance', 'extra'],
    ])
    expect(implicit[0].comparison).toBe('extra')
  })

  it('recognizes different contributors to a total without comparing a single roll to the sum', () => {
    const search = buildModSearch([total, { ...fire, enabled: false }])
    const mods = listingMods(
      {
        explicitMods: ['+41% to Fire Resistance', '+100 to maximum Life'],
        implicitMods: ['+20% to Cold Resistance'],
        runeMods: ['+14% to Lightning Resistance'],
        modStatIds: {
          implicit: { '+20% to Cold Resistance': 'implicit.stat_cold' },
          rune: { '+14% to Lightning Resistance': 'rune.stat_lightning' },
        },
      },
      search,
    )
    expect(mods.explicit.map((line) => line.comparison)).toEqual([{ direction: 'down', original: 44 }, 'extra'])
    expect(mods.implicit[0].comparison).toBe('matched')
    expect(mods.rune[0].comparison).toBe('matched')
  })

  it('compares fixed movement speed tiers and recognizes a searched immunity under a different id', () => {
    const speed = stat('explicit.speed', '30% increased Movement Speed', 30, {
      fixedRoll: true,
      modTier: 2,
      min: 30,
    })
    const chill = stat('explicit.chill', 'Immune to Chill', null)
    const search = buildModSearch([speed, chill])
    for (const [value, direction] of [
      [35, 'up'],
      [30, null],
      [25, 'down'],
    ] as const) {
      const text = `${value}% increased Movement Speed`
      const { explicit } = listingMods(
        {
          explicitMods: [text, 'Immune to Chill', '+120 to Stun Threshold'],
          modStatIds: { explicit: { [text]: speed.id, 'Immune to Chill': 'explicit.other_chill' } },
        },
        search,
      )
      expect(explicit.map((line) => line.comparison)).toEqual([
        direction ? { direction, original: 30 } : 'matched',
        'matched',
        'extra',
      ])
    }
  })

  it('does not count a visible Bonded line as a match or leave an empty rune group when hidden', () => {
    const data = { runeMods: ['Bonded: +20 to maximum Mana'], explicitMods: ['+100 to maximum Life'] }
    const search = buildModSearch([fire])
    const visible = listingMods(data, search)
    expect(visible.rune[0].comparison).toBeUndefined()
    expect(visible.explicit[0].comparison).toBeUndefined()
    expect(listingMods(data, search, true).rune).toEqual([])
  })

  it('leaves unrelated, base-only, unidentified and dropped searches unmarked', () => {
    expect(buildModSearch([life, stat('misc.ilvl', 'Item Level', 85)])).toBeUndefined()
    expect(buildModSearch([fire, stat('misc.identified', 'Unidentified', 0)])).toBeUndefined()
    expect(buildModSearch([total], [total.id])).toBeUndefined()
    const item = { explicitMods: ['+20 to Dexterity'] }
    expect(listingMods(item, buildModSearch([fire])).explicit[0].comparison).toBeUndefined()
    expect(listingMods(item).explicit[0].comparison).toBeUndefined()
  })

  it('keeps ambiguous, fixed and aggregated stats neutral, and handles signed fractional values', () => {
    const search = buildModSearch([
      stat('explicit.damage', 'Adds 10 to 20 Cold Damage', 15, { aggregated: true }),
      stat('explicit.cost', '15% increased Mana Cost of Skills', 15),
      { ...fire, fixedRoll: true },
      stat('explicit.speed', '10.5% increased Attack Speed', 10.5),
      stat('explicit.cold', '-25% to Cold Resistance', -25),
    ])
    const { explicit } = listingMods(
      {
        explicitMods: [
          'Adds 8 to 24 Cold Damage',
          '25% increased Mana Cost of Skills',
          '+48% to Fire Resistance',
          '10.2% increased Attack Speed',
          '-21% to Cold Resistance',
        ],
      },
      search,
    )
    expect(explicit.map((line) => line.comparison)).toEqual([
      'matched',
      'matched',
      'matched',
      { direction: 'down', original: 10.5 },
      { direction: 'up', original: -25 },
    ])
  })

  const totalRow = (id: string, enabled = true): StatFilter => stat(id, id, 900, { type: id.split('.')[0], enabled })
  const comparisons = (filters: StatFilter[], explicitMods: string[]): unknown[] =>
    listingMods({ explicitMods }, buildModSearch([fire, ...filters])).explicit.map((line) => line.comparison)

  it('counts local defence mods as searched when their total is enabled', () => {
    const mods = [
      '+44% to Fire Resistance',
      '+120 to Evasion Rating',
      '90% increased Armour and Evasion',
      '+30 to maximum Energy Shield',
      '+80 to maximum Life',
    ]
    // The matcher leaves the source row unchecked while its total is on.
    const source = stat('explicit.stat_ev', '+100 to Evasion Rating', 100, { enabled: false })
    expect(comparisons([totalRow('defence.evasion'), source], mods)).toEqual([
      'matched',
      'matched',
      'matched',
      'extra',
      'extra',
    ])
    expect(comparisons([totalRow('defence.evasion', false), source], mods).slice(1, 3)).toEqual(['extra', 'extra'])
  })

  it('counts only the local weapon mods that feed the enabled DPS total', () => {
    const mods = [
      '+44% to Fire Resistance',
      '170% increased Physical Damage',
      'Adds 20 to 40 Cold Damage',
      '15% increased Attack Speed',
      'Adds 5 to 9 Cold Damage to Spells',
    ]
    expect(comparisons([totalRow('weapon.dps')], mods)).toEqual(['matched', 'matched', 'matched', 'matched', 'extra'])
    expect(comparisons([totalRow('weapon.pdps')], mods)).toEqual(['matched', 'matched', 'extra', 'matched', 'extra'])
  })
})
