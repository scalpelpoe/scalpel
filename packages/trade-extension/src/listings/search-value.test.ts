import { describe, expect, it } from 'vitest'
import poe1 from '../../test/fixtures/poe1/fetch-response.json'
import poe2 from '../../test/fixtures/poe2/fetch-response.json'
import poe2Legacy from '../../test/fixtures/poe2-legacy/fetch-response.json'
import { normalizeListing, type RawListing } from './normalize'
import { rollsOf, searchValue } from './search-value'

const range = (min: number, max: number) => ({ min, max })

describe('searchValue', () => {
  it('takes the lowest roll of the tier', () => {
    expect(searchValue('+41 to maximum Life', '+# to maximum Life', [[range(40, 54)]])).toEqual({ min: 40 })
    expect(searchValue('Regenerate 39.7 Life per second', 'Regenerate # Life per second', [[range(32.1, 48)]])).toEqual(
      { min: 32.1 },
    )
  })

  it('adds up the mods of one line', () => {
    const rolls = [[range(21, 24)], [range(35, 54)]]
    expect(searchValue('+75 to maximum Mana', '# to maximum Mana', rolls)).toEqual({ min: 56 })
  })

  it('takes the average of "Adds # to #", as the site does', () => {
    const site = 'Adds # to # Physical Damage to Attacks'
    expect(searchValue('Adds 3 to 6 Physical Damage to Attacks', site, [[range(2, 3), range(4, 6)]])).toEqual({
      min: 3,
    })
    expect(searchValue('Adds 3 to 6 Physical Damage to Attacks', site, [])).toEqual({ min: 4.5 })
  })

  it("takes the item's number without a range, or below it", () => {
    expect(searchValue('+12 to Strength', '# to Strength', [])).toEqual({ min: 12 })
    expect(searchValue('10% increased Light Radius', '#% increased Light Radius', [[range(16, 20)]])).toEqual({
      min: 10,
    })
    expect(searchValue('+1,250 to Armour', '# to Armour (Local)', [])).toEqual({ min: 1250 })
  })

  it('gives a negative mod a max', () => {
    const site = '#% increased Attribute Requirements'
    expect(searchValue('18% reduced Attribute Requirements', site, [[range(-20, -16)]])).toEqual({ max: -16 })
    expect(searchValue('10% reduced Attribute Requirements', site, [[range(-20, -16)]])).toEqual({ max: -10 })
    expect(searchValue('18% reduced Attribute Requirements', site, [])).toEqual({ max: -18 })
    expect(searchValue('-12% to Fire Resistance', '+#% to Fire Resistance', [[range(-15, -10)]])).toEqual({ max: -10 })
  })

  it('keeps a "reduced" stat of the site positive', () => {
    const site = '#% reduced Mana Cost of Skills'
    expect(searchValue('15% reduced Mana Cost of Skills', site, [[range(-16, -14)]])).toEqual({ min: 14 })
    expect(searchValue('15% reduced Mana Cost of Skills', site, [[range(14, 16)]])).toEqual({ min: 14 })
    expect(searchValue('15% increased Mana Cost of Skills', site, [[range(14, 16)]])).toEqual({})
  })

  it('takes a range from minus to plus as it is, but not with "reduced": its direction is not certain', () => {
    const [increased, reduced] = ['#% increased Mana Cost of Skills', '#% reduced Mana Cost of Skills']
    expect(searchValue('5% increased Mana Cost of Skills', increased, [[range(-30, 10)]])).toEqual({ min: -30 })
    expect(searchValue('5% reduced Mana Cost of Skills', increased, [[range(-30, 10)]])).toEqual({})
    expect(searchValue('20% reduced Mana Cost of Skills', reduced, [[range(-30, 10)]])).toEqual({})
  })

  it('leaves out the numbers of the wording', () => {
    const site = '#% chance to gain Onslaught for 4 seconds on Kill'
    expect(searchValue('20% chance to gain Onslaught for 4 seconds on Kill', site, [[range(15, 25)]])).toEqual({
      min: 15,
    })
    expect(searchValue('20% chance to gain Onslaught for 5 seconds on Kill', site, [[range(15, 25)]])).toEqual({})
  })

  it('gives nothing when it is not certain', () => {
    expect(searchValue('Cannot roll Fire Modifiers', 'Cannot roll Fire Modifiers', [[range(1, 1)]])).toEqual({})
    expect(searchValue('Grants an additional Skill Slot', 'Grants # additional Skill Slots', [])).toEqual({})
    const two = '#% increased Movement Speed for # seconds on Throwing a Trap'
    expect(searchValue('10% increased Movement Speed for 9 seconds on Throwing a Trap', two, [])).toEqual({})
    expect(searchValue('-2 seconds to Minion Revival timer', '-# seconds to Minion Revival timer', [])).toEqual({})
    expect(searchValue('+5 to Strength', '# to Strength', [[range(-9, -7)]])).toEqual({})
  })
})

/** The mod text with the site's "#" for its numbers. Right for the saved listings: their numbers all roll. */
const asSiteText = (text: string) => text.replace(/\d+(?:\.\d+)?/g, '#')

it('fits the saved listings of the three sites', () => {
  const lines = [poe1, poe2, poe2Legacy].flatMap((response) =>
    (response.result as unknown as RawListing[]).flatMap((raw) =>
      normalizeListing(raw).item.mods.map((mod) => {
        const { min, max } = searchValue(mod.text, asSiteText(mod.text), rollsOf(mod))
        return `${mod.text}: ${min ?? ''}..${max ?? ''}`
      }),
    ),
  )
  expect([...new Set(lines)]).toMatchInlineSnapshot(`
    [
      "23% increased Global Critical Strike Chance: 20..",
      "+42 to Strength: 38..",
      "8% increased Cast Speed: 5..",
      "+41 to maximum Life: 40..",
      "+26% to Lightning Resistance: 24..",
      "+2% to maximum Chaos Resistance: 2..",
      "Cannot roll Modifiers of Non-Chaos Damage Types: ..",
      "+32 to Strength: 28..",
      "15% increased Global Accuracy Rating: 12..",
      "+6 to maximum Energy Shield: 4..",
      "+109 to maximum Life: 100..",
      "53% increased Mana Regeneration Rate: 50..",
      "+26% to Item Rarity: 25..",
      "10% increased Light Radius: 10..",
      "+2% to maximum Fire Resistance: 2..",
      "Cannot roll Modifiers of Non-Fire Damage Types: ..",
      "+156 to Evasion Rating: 151..",
      "+37 to maximum Energy Shield: 32..",
      "+110 to maximum Life: 100..",
      "+23% to Item Rarity: 21..",
      "+15% to all Elemental Resistances: 15..",
      "Gain 32 Life per Enemy Killed: 24..",
      "+25% to Fire Resistance: 20..",
      "23% increased Damage: 20..",
      "+60 to maximum Life: 55..",
      "Regenerate 39.7 Life per second: 32.1..",
      "33% increased Mana Regeneration Rate: 30..",
      "76% increased Physical Damage: 65..",
      "12% increased Critical Hit Chance: 10..",
      "+2 to Level of all Physical Spell Skills: 2..",
      "21% more Spell Damage: 20..",
      "11% more Spell Damage: 11..",
      "+75 to maximum Mana: 56..",
      "21% increased Cast Speed: 19..",
      "+2 to Level of all Chaos Spell Skills: 2..",
      "+16 to Intelligence: 13..",
      "+23 to maximum Mana: 20..",
      "32% increased Cold Damage: 29..",
      "+66 to maximum Life: 60..",
      "+22 to Dexterity: 21..",
      "15.3 Life Regeneration per second: 13.1..",
      "Leech 7.4% of Physical Attack Damage as Life: 7..",
      "Adds 1 to 4 Physical Damage to Attacks: 2.5..",
      "+16 to maximum Life: 10..",
      "7% increased Rarity of Items found: 6..",
      "+12 to Strength: 9..",
      "6 Life Regeneration per second: 4.1..",
      "Grants 1 additional Skill Slot: 1..",
      "Adds 3 to 6 Physical Damage to Attacks: 3..",
      "29% increased Fire Damage: 29..",
      "+94 to maximum Life: 80..",
      "+10 to Intelligence: 9..",
      "10% increased Rarity of Items found: 6..",
      "Adds 8 to 13 Fire damage to Attacks: 8..",
      "+274 to Accuracy Rating: 237..",
      "+90 to maximum Life: 80..",
      "13% increased Cast Speed: 13..",
      "+32% to Fire Resistance: 31..",
      "+19% to Cold Resistance: 16..",
    ]
  `)
})
