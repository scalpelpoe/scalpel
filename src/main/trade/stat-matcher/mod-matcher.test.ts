import { describe, expect, it, vi } from 'vitest'

// Mock electron before importing stat-matcher
vi.mock('electron', () => ({
  net: {
    request: vi.fn(),
  },
}))

import { _setStatEntriesForTests, matchItemMods, matchModToStat } from '../stat-matcher'

describe('matchModToStat result cache', () => {
  it('returns the correct match and isolates callers from mutating the cached copy', () => {
    _setStatEntriesForTests([{ id: 'explicit.stat_1671376347', text: '+#% to Fire Resistance', type: 'explicit' }])

    const first = matchModToStat('+42% to Fire Resistance')
    expect(first?.statId).toBe('explicit.stat_1671376347')
    expect(first?.value).toBe(42)

    // Mutate the returned object; a cached shallow copy must not leak this back out.
    first!.value = 999

    const second = matchModToStat('+42% to Fire Resistance')
    expect(second?.value).toBe(42)
  })

  it('returns null consistently for unmatchable text', () => {
    _setStatEntriesForTests([{ id: 'explicit.stat_1671376347', text: '+#% to Fire Resistance', type: 'explicit' }])

    expect(matchModToStat('completely unmatchable text line')).toBeNull()
    expect(matchModToStat('completely unmatchable text line')).toBeNull()
  })

  it('invalidates when the stat entries array reference swaps', () => {
    _setStatEntriesForTests([{ id: 'explicit.stat_AAA', text: '+#% to Fire Resistance', type: 'explicit' }])
    expect(matchModToStat('+42% to Fire Resistance')?.statId).toBe('explicit.stat_AAA')

    _setStatEntriesForTests([{ id: 'explicit.stat_BBB', text: '+#% to Fire Resistance', type: 'explicit' }])
    expect(matchModToStat('+42% to Fire Resistance')?.statId).toBe('explicit.stat_BBB')
  })
})

// Stat ids and texts are from the PoE2 1.0 trade catalog.
describe('matchModToStat PoE2 wording differences', () => {
  const seed = (...entries: Array<[id: string, text: string]>): void =>
    _setStatEntriesForTests(entries.map(([id, text]) => ({ id: `explicit.${id}`, text, type: 'explicit' })))

  it.each([
    ['Lose 10 Life per enemy killed', 'stat_3695891184', 'Gain # Life per enemy killed', -10],
    ['Lose 2% of maximum Life on Kill', 'stat_2023107756', 'Recover #% of maximum Life on Kill', -2],
  ])('matches "%s" as a negative roll', (mod, id, text, value) => {
    seed([id, text])
    expect(matchModToStat(mod)).toMatchObject({ statId: `explicit.${id}`, value })
  })

  it('prefers "# Life gained" over the separate "Recover # Life" stat', () => {
    seed(['stat_1678831767', 'Recover # Life when you Block'], ['stat_762600725', '# Life gained when you Block'])
    expect(matchModToStat('Lose 7 Life when you Block')).toMatchObject({
      statId: 'explicit.stat_762600725',
      value: -7,
    })
  })

  it('keeps the value positive for a stat published as "Lose #"', () => {
    seed(
      ['stat_1661347488', 'Lose #% of maximum Life per second'],
      ['stat_gain', 'Recover #% of maximum Life per second'],
    )
    expect(matchModToStat('Lose 5% of maximum Life per second')).toMatchObject({
      statId: 'explicit.stat_1661347488',
      value: 5,
    })
  })

  it.each([
    ['Grenade Skills have +2 Cooldown Uses', 'stat_2250681686', 'Grenade Skills have +# Cooldown Use', 2],
    [
      'When you Consume a Charge Trigger Chaotic Surge to gain 2 Chaos Surges',
      'stat_447757144',
      'When you Consume a Charge Trigger Chaotic Surge to gain # Chaos Surge',
      2,
    ],
    [
      'When you Reload, triggers Gemini Surge to alternately\ngain 4 Cold Surges or 4 Fire Surges',
      'stat_331648983',
      'When you Reload, triggers Gemini Surge to alternately\ngain # Cold Surge or # Fire Surge',
      4,
    ],
  ])('matches a counted plural at the end of "%s"', (mod, id, text, value) => {
    seed([id, text])
    expect(matchModToStat(mod)).toMatchObject({ statId: `explicit.${id}`, value })
  })

  it('does not singularize a name after "Level N"', () => {
    seed(['stat_trap', 'Socketed Gems are Supported by Level # Cluster Trap'])
    expect(matchModToStat('Socketed Gems are Supported by Level 20 Cluster Traps')).toBeNull()
  })

  it('matches "N additional copies" to "an additional copy"', () => {
    seed(['stat_664024640', 'You can Socket an additional copy of each Lineage Support Gem, in different Skills'])
    expect(
      matchModToStat('You can Socket 2 additional copies of each Lineage Support Gem, in different Skills')?.statId,
    ).toBe('explicit.stat_664024640')
  })

  it('flips every "less" in a multi-line mod', () => {
    seed([
      'stat_258955603',
      'Alternating every 5 seconds:\nTake #% more Damage from Hits\nTake #% more Damage over time',
    ])
    expect(
      matchModToStat('Alternating every 5 seconds:\nTake 40% less Damage from Hits\nTake 40% less Damage over time'),
    ).toMatchObject({ statId: 'explicit.stat_258955603', value: -40 })
  })

  it('picks the stat that hides the least text when a 100% roll is not printed', () => {
    seed(
      ['stat_2480498143', '#% of Skill Mana Costs Converted to Life Costs'],
      ['stat_3386297724', 'Notable Passive Skills in Radius also grant #% of Skill Mana Costs Converted to Life Costs'],
    )
    expect(matchModToStat('Skill Mana Costs Converted to Life Costs')?.statId).toBe('explicit.stat_2480498143')
  })

  it.each([4, 10])('keeps the fixed number apart when a 100%% roll is not printed (%i seconds)', (seconds) => {
    seed(
      ['stat_4', '#% chance to gain Onslaught for 4 seconds on Kill'],
      ['stat_10', '#% chance to gain Onslaught for 10 seconds on Kill'],
    )
    expect(matchModToStat(`Gain Onslaught for ${seconds} seconds on Kill`)?.statId).toBe(`explicit.stat_${seconds}`)
  })

  it('negates a "Lose N" roll when the stat only mentions "lose" later on', () => {
    seed(['stat_305634887', 'Recover #% of Life when you lose a Spirit Charge'])
    expect(matchModToStat('Lose 5% of Life when you lose a Spirit Charge')?.value).toBe(-5)
  })
})

describe('negative roll search bounds', () => {
  const rowFor = (text: string, mod: string) => {
    _setStatEntriesForTests([{ id: 'explicit.stat_row', text, type: 'explicit' }])
    return matchItemMods([mod], [], undefined, {
      sockets: '',
      linkedSockets: 0,
      quality: 0,
      itemLevel: 80,
      baseType: '',
      rarity: 'Unique',
      itemClass: 'Wands',
      gemLevel: 0,
      corrupted: false,
      mirrored: false,
    }).find((f) => f.id === 'explicit.stat_row')
  }

  it('treats "Lose N Life per enemy killed" as a downside despite the word "enemy"', () => {
    expect(rowFor('Gain # Life per enemy killed', 'Lose 10 Life per enemy killed')).toMatchObject({
      value: -10,
      min: -11,
      max: null,
      enabled: false,
    })
  })

  it('treats "Take N% less Damage" as a benefit', () => {
    expect(
      rowFor(
        'Alternating every 5 seconds:\nTake #% more Damage from Hits\nTake #% more Damage over time',
        'Alternating every 5 seconds:\nTake 40% less Damage from Hits\nTake 40% less Damage over time',
      ),
    ).toMatchObject({ value: -40, min: null, max: -40, enabled: true })
  })
})
