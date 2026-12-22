import type { PoeItem } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { buildHandoff } from './trade-handoff'
import type { StatFilter } from './types'

const row = (over: Partial<StatFilter>): StatFilter => ({
  id: 'explicit.stat_life',
  text: '+80 to maximum Life',
  value: 80,
  min: 80,
  max: null,
  enabled: true,
  type: 'explicit',
  ...over,
})

const RING: Pick<PoeItem, 'name' | 'baseType' | 'rarity'> = { name: 'Doom Loop', baseType: 'Ruby Ring', rarity: 'Rare' }

describe('buildHandoff', () => {
  it('keeps the rows the search sent and marks learned ones', () => {
    const h = buildHandoff(
      2,
      'Ab12cD',
      RING,
      [
        row({}),
        row({ id: 'explicit.stat_fire', text: '+40% to Fire Resistance', min: 35, max: 45, learned: true }),
        row({ id: 'explicit.stat_cold', text: '+30% to Cold Resistance', enabled: false, learned: true }),
      ],
      [0, 1],
    )
    expect(h).toEqual({
      game: 'poe2',
      slug: 'Ab12cD',
      name: 'Doom Loop',
      baseType: 'Ruby Ring',
      rarity: 'Rare',
      filters: [
        { text: '+80 to maximum Life', min: 80, max: null, learned: false },
        { text: '+40% to Fire Resistance', min: 35, max: 45, learned: true },
      ],
    })
  })

  it('names the game from the version', () => {
    expect(buildHandoff(1, 'x', RING, [], []).game).toBe('poe1')
  })

  const chip = (id: string, text: string, over: Partial<StatFilter> = {}) =>
    row({ id, text, type: 'misc', value: null, min: null, max: null, enabled: false, ...over })
  const texts = (searched: StatFilter[], sentIndexes: number[]) =>
    buildHandoff(1, 'x', RING, searched, sentIndexes).filters.map((f) => f.text)

  it('leaves out a row the search did not send, even when it is ticked', () => {
    const pseudo = row({ id: 'pseudo.pseudo_adds_elemental_damage', text: 'Adds # Elemental Damage', type: 'pseudo' })
    expect(texts([row({}), pseudo], [0])).toEqual(['+80 to maximum Life'])
  })

  it('keeps the sent row of two on one stat id, not its twin', () => {
    const twin = row({ enabled: false })
    expect(buildHandoff(1, 'x', RING, [twin, row({ min: 90 })], [1]).filters).toEqual([
      { text: '+80 to maximum Life', min: 90, max: null, learned: false },
    ])
  })

  it('sends no filters when the search reported none', () => {
    expect(texts([row({}), chip('misc.identified', 'Unidentified')], [])).toEqual([])
  })

  it('says how the identified row searched, ticked or not', () => {
    expect(texts([chip('misc.identified', 'Unidentified')], [0])).toEqual(['Unidentified: No'])
    expect(texts([chip('misc.identified', 'Unidentified', { enabled: true })], [0])).toEqual(['Unidentified: Yes'])
    expect(texts([chip('misc.gem_transfigured', 'Transfigured')], [0])).toEqual(['Transfigured: No'])
  })

  it('adds the chip state to a Yes/No chip', () => {
    expect(
      texts(
        [
          chip('misc.corrupted', 'Corrupted', { chipState: 'yes' }),
          chip('misc.mirrored', 'Mirrored', { chipState: 'no' }),
        ],
        [0, 1],
      ),
    ).toEqual(['Corrupted: Yes', 'Mirrored: No'])
  })

  it('adds the chosen value to an option row', () => {
    const reward = row({
      id: 'ultimatum.reward',
      text: 'Reward',
      type: 'ultimatum',
      min: null,
      option: 'DoubleCurrency',
      displayValue: 'Doubles sacrificed Currency',
    })
    expect(buildHandoff(1, 'x', RING, [reward], [0]).filters).toEqual([
      { text: 'Reward: Doubles sacrificed Currency', min: null, max: null, learned: false },
    ])
  })

  it('keeps min and max on a plain row', () => {
    expect(buildHandoff(1, 'x', RING, [row({ min: 70, max: 90 })], [0]).filters).toEqual([
      { text: '+80 to maximum Life', min: 70, max: 90, learned: false },
    ])
  })
})
