import { describe, expect, it } from 'vitest'
import { parseCrafts, parseModHashes, parseStringLists, parseUniques } from './lua.mjs'

describe('parseUniques', () => {
  it('reads a unique: name, base, and mod lines without prefixes, variants or roll overrides', () => {
    const lua =
      'return {\n[[\nThe Blue Dream\nCobalt Jewel\nVariant: Pre 3.21.0\nLeague: Breach\nRadius: Large\n' +
      '{variant:1}ChaosDamageAsPortionOfLightningDamageUnique__1[5,5]\nGain 5% of Lightning Damage as Extra Chaos Damage\n]],[[\nBrawn\nCrimson Jewel\nPercentageStrengthUniqueJewel29\n]],\n}'
    expect(parseUniques(lua)).toEqual([
      {
        name: 'The Blue Dream',
        base: 'Cobalt Jewel',
        lines: ['ChaosDamageAsPortionOfLightningDamageUnique__1', 'Gain 5% of Lightning Damage as Extra Chaos Damage'],
      },
      { name: 'Brawn', base: 'Crimson Jewel', lines: ['PercentageStrengthUniqueJewel29'] },
    ])
  })

  it('finds the base after headers and variant prefixes, and keeps mod texts that contain a colon', () => {
    const lua =
      '[[\nOaksworn\nVersion: Pre 0.2.0\n{version:1}Rawhide Belt\nLimited to: 1\n' +
      '{tags:life}{variant:2}Added Small Passive Skills grant: +3 to Strength\n' +
      'Grants Skill: Level (1-20) Purity of Fire\n{variant:1}AddedColdDamageUniqueRing30[5,6],[7,9]\n' +
      'LifeRegenUnique__1[2,2[\n]]'
    expect(parseUniques(lua)).toEqual([
      {
        name: 'Oaksworn',
        base: 'Rawhide Belt',
        lines: [
          'Added Small Passive Skills grant: +3 to Strength',
          'Grants Skill: Level (1-20) Purity of Fire',
          'AddedColdDamageUniqueRing30',
          'LifeRegenUnique__1',
        ],
      },
    ])
  })

  it('strips roll overrides before spaces and Windows line ends', () => {
    const lua = '[[\r\nU\r\nRawhide Belt\r\nSomeMod1[5,5]\r\nSomeMod2[5,6],[7,9] \r\n]]'
    expect(parseUniques(lua)).toEqual([{ name: 'U', base: 'Rawhide Belt', lines: ['SomeMod1', 'SomeMod2'] }])
  })

  it('skips header lines that come before the name', () => {
    const lua = '[[\nItem Class: Jewels\nRarity: Unique\nThat Which Was Taken\nCrimson Jewel\nCrafted: true\n]]'
    expect(parseUniques(lua)).toEqual([{ name: 'That Which Was Taken', base: 'Crimson Jewel', lines: [] }])
  })
})

describe('parseModHashes', () => {
  it('reads every trade hash of a mod', () => {
    const lua =
      '\t["A1"] = { type = "Prefix", affix = "", "x", tradeHashes = { [3005472710] = { "x" }, [4262448838] = { "y" }, } },'
    expect(parseModHashes(lua)).toEqual(new Map([['A1', [3005472710, 4262448838]]]))
  })

  it('leaves out mods without a hash and reads each line on its own', () => {
    const lua =
      '\t["None"] = { "x", tradeHashes = { } },\r\n\t["B2"] = { "[a|b]", tradeHashes = { [7] = { "[a|b]" }, } },\r\n'
    expect(parseModHashes(lua)).toEqual(new Map([['B2', [7]]]))
  })
})

describe('parseStringLists', () => {
  it('maps each name to its mod lines', () => {
    const lua =
      'return {\n\t["Alpha\'s Howl"] = {\n\t\t"32% increased Life",\n\t\t"Say \\"hi\\"",\n\t},\n\t["Abyssus"] = {\n\t\t"+1",\n\t},\n}'
    expect(parseStringLists(lua)).toEqual(
      new Map([
        ["Alpha's Howl", ['32% increased Life', 'Say "hi"']],
        ['Abyssus', ['+1']],
      ]),
    )
  })
})

describe('parseCrafts', () => {
  it('reads the mod an essence adds to each item class', () => {
    const lua =
      '\t["Metadata/A"] = { name = "Essence of the Body", type = "Life", tierLevel = 1, mods = { ["Helmet"] = "Life3", ["Body Armour"] = "Life4_", }, },\r\n' +
      '\t["Metadata/B"] = { name = "Essence of the Abyss", type = "Abyss", tierLevel = 1, mods = { }, },'
    expect(parseCrafts(lua)).toEqual([
      { name: 'Essence of the Body', radiusJewel: false, mods: { Helmet: ['Life3'], 'Body Armour': ['Life4_'] } },
      { name: 'Essence of the Abyss', radiusJewel: false, mods: {} },
    ])
  })

  it('reads the prefix and suffix a liquid emotion adds to each jewel', () => {
    const lua =
      '\t["Metadata/C"] = { name = "Ancient Liquid Fear", radiusJewel = true, tierLevel = 1, mods = {["Ruby"] = {["Prefix"] = "A1", ["Suffix"] = "B1", }, ["Diamond"] = {}, }, },'
    expect(parseCrafts(lua)).toEqual([
      { name: 'Ancient Liquid Fear', radiusJewel: true, mods: { Ruby: ['A1', 'B1'], Diamond: [] } },
    ])
  })
})
