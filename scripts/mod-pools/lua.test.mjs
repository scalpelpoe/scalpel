import { describe, expect, it } from 'vitest'
import { parseCrafts, parseCurrentUniques, parseModHashes, parseStringLists, parseUniques } from './lua.mjs'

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
        implicits: [],
      },
      { name: 'Brawn', base: 'Crimson Jewel', lines: ['PercentageStrengthUniqueJewel29'], implicits: [] },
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
        implicits: [],
      },
    ])
  })

  it('strips roll overrides before spaces and Windows line ends', () => {
    const lua = '[[\r\nU\r\nRawhide Belt\r\nSomeMod1[5,5]\r\nSomeMod2[5,6],[7,9] \r\n]]'
    expect(parseUniques(lua)).toEqual([
      { name: 'U', base: 'Rawhide Belt', lines: ['SomeMod1', 'SomeMod2'], implicits: [] },
    ])
  })

  it('skips header lines that come before the name', () => {
    const lua = '[[\nItem Class: Jewels\nRarity: Unique\nThat Which Was Taken\nCrimson Jewel\nCrafted: true\n]]'
    expect(parseUniques(lua)).toEqual([{ name: 'That Which Was Taken', base: 'Crimson Jewel', lines: [], implicits: [] }])
  })

  it('tells the implicits, also those of an old version', () => {
    const lua =
      '[[\nHeadhunter\nHeavy Belt\nVersion: Pre 1.0.0\nVersion: Current\nBase Implicits: false\nImplicits: 3\n' +
      '{version:1}Has (1-3) Charm Slot\n{version:2}CharmSlots2\nStunThreshold1\nUniqueLife3\n]],[[\nNext\nRing\nUniqueLife3\n]]'
    const [headhunter, next] = parseUniques(lua)
    expect(headhunter.lines).toEqual(['Has (1-3) Charm Slot', 'CharmSlots2', 'StunThreshold1', 'UniqueLife3'])
    expect(headhunter.implicits).toEqual(['Has (1-3) Charm Slot', 'CharmSlots2', 'StunThreshold1'])
    expect(next.implicits).toEqual([])
  })
})

describe('parseCurrentUniques', () => {
  const parse = (...rows) => parseCurrentUniques(`[[\n${rows.join('\n')}\n]]`)
  const texts = ([{ lines }]) => lines.map(({ text }) => text)

  it('keeps what the last version has, and the roll that the block gives a line', () => {
    const [unique] = parse(
      'Molten Tenet',
      'Plate Belt',
      'Version: Pre 1.0.0',
      'Version: Current',
      '{version:1}Resist1[25,35]',
      '{version:2}Resist1',
      '{version:1,2}Strength2[5,10]',
    )
    expect(unique.name).toBe('Molten Tenet')
    expect(unique.lines).toEqual([
      { text: 'Plate Belt', isImplicit: false, override: null, variants: null, groups: null },
      { text: 'Resist1', isImplicit: false, override: null, variants: null, groups: null },
      { text: 'Strength2', isImplicit: false, override: '[5,10]', variants: null, groups: null },
    ])
  })

  it('knows an old variant by its name, wherever that says it', () => {
    const names = ['Variant: Pre 3.11.0', 'Variant: Life (Pre 3.14.0)', 'Variant: Life (Current)', 'Variant: Mana']
    const rows = ['{variant:1}A', '{variant:2}B', '{variant:2,3}C', '{variant:3,4}D']
    expect(parse('U', ...names, ...rows)[0].lines.map(({ text, variants }) => [text, variants])).toEqual([
      ['C', [3]],
      ['D', [3, 4]],
    ])
  })

  it('knows an old variant without "Pre", or with a dot behind it', () => {
    for (const old of ['3.19.0', 'Pre.3.19.0', 'Pre 3.19.0']) {
      expect(texts(parse('U', `Variant: ${old}`, 'Variant: Current', '{variant:1}A', '{variant:2}B'))).toEqual(['B'])
    }
  })

  it('has the groups of a line, and all variants that drop', () => {
    const [unique] = parse('U', 'Variant: Pre 3.0', 'Variant: X', 'Variant: Y', '{variant:2}{group:1,2}A')
    expect(unique.lines[0]).toMatchObject({ variants: [2], groups: [1, 2] })
    expect(unique.variants).toEqual([2, 3])
  })

  it('takes the last of variants that are all old', () => {
    expect(texts(parse('U', 'Variant: Pre 2.0', 'Variant: Pre 3.0', '{variant:1}A', '{variant:2}B'))).toEqual(['B'])
  })

  it('counts the implicits with those of old versions', () => {
    const [{ lines }] = parse(
      'U',
      'Variant: Pre 3.0',
      'Variant: Current',
      'Implicits: 2',
      '{variant:1}A',
      '{variant:2}B',
      'C',
    )
    expect(lines.map(({ text, isImplicit }) => [text, isImplicit])).toEqual([
      ['B', true],
      ['C', false],
    ])
  })

  it('says whether the implicits of the base count too', () => {
    expect(parse('U', 'A')[0].hasBaseImplicits).toBe(true)
    expect(parse('U', 'Base Implicits: false', 'A')[0].hasBaseImplicits).toBe(false)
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
