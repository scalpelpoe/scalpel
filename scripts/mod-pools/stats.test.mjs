import { describe, expect, it } from 'vitest'
import { createStatIndex } from './stats.mjs'

function index({ mods = {}, translations = [], modHashes = new Map(), siteStats = [] }) {
  return createStatIndex({ mods, translations, modHashes, siteStats })
}

const stat = (id, text = id) => ({ id, text })

describe('createStatIndex', () => {
  it('joins RePoE trade_stats and Path of Building hashes, and keeps only ids the site has', () => {
    const stats = index({
      mods: { M: { stats: [{ id: 's1' }], text: 'x' } },
      translations: [
        {
          ids: ['s1'],
          trade_stats: [{ id: 'explicit.stat_1' }, { id: 'explicit.stat_9' }],
        },
      ],
      modHashes: new Map([['M', [2]]]),
      siteStats: [stat('explicit.stat_1'), stat('implicit.stat_2')],
    })
    expect(stats.forMod('M')).toEqual(new Set(['stat_1', 'stat_2']))
  })

  it('finds the site stats of a game stat, and ignores "(Global)" and "(Local)" in a line', () => {
    const stats = index({
      translations: [{ ids: ['s1'], trade_stats: [{ id: 'rune.stat_1' }, { id: 'rune.stat_9' }] }],
      siteStats: [stat('rune.stat_1', '#% increased Armour'), stat('explicit.stat_2', '#% increased Damage (Local)')],
    })
    expect(stats.forStats(['s1', 'unknown'])).toEqual(new Set(['stat_1']))
    expect(stats.forText('10% increased Damage (Global)')).toEqual(new Set(['stat_2']))
  })

  it('tells a local stat from the global one with the same text by the game stat', () => {
    const translation = (id, tail) => ({ ids: [id], trade_stats: [{ id: `explicit.${tail}` }] })
    const stats = index({
      mods: {
        OnArmour: { stats: [{ id: 'local_armour' }], text: '+5 to Armour' },
        OnRing: { stats: [{ id: 'armour' }], text: '+5 to Armour' },
      },
      translations: [translation('local_armour', 'stat_1'), translation('armour', 'stat_2')],
      modHashes: new Map([
        ['OnArmour', [2]],
        ['OnRing', [2]],
      ]),
      siteStats: [stat('explicit.stat_1', '+# to Armour (Local)'), stat('explicit.stat_2', '+# to Armour')],
    })
    expect(stats.forMod('OnArmour')).toEqual(new Set(['stat_1']))
    expect(stats.forMod('OnRing')).toEqual(new Set(['stat_2']))
  })

  it('takes the "Global" stat for a global game stat that heist gear words like the local one', () => {
    const translation = (id, tail) => ({ ids: [id], trade_stats: [{ id: `explicit.${tail}` }] })
    const stats = index({
      mods: {
        OnHeistGear: { stats: [{ id: 'crit' }], text: '(61-70)% increased Crit Chance' },
        OnWeapon: { stats: [{ id: 'local_crit' }], text: '20% increased Crit Chance' },
      },
      translations: [
        translation('crit', 'stat_1'), // the wording on heist gear
        translation('crit', 'stat_3'), // the wording on minion skills
        translation('crit', 'stat_2'),
        translation('local_crit', 'stat_1'),
      ],
      siteStats: [
        stat('explicit.stat_1', '#% increased Crit Chance'),
        stat('explicit.stat_2', '#% increased Global Crit Chance'),
        stat('explicit.stat_3', 'Minions have #% increased Crit Chance'),
      ],
    })
    expect(stats.forMod('OnHeistGear')).toEqual(new Set(['stat_2']))
    expect(stats.forMod('OnWeapon')).toEqual(new Set(['stat_1']))
  })

  it('finds the line of a mod whose game stat has no translation', () => {
    const stats = index({
      mods: {
        M: {
          stats: [{ id: 'duration' }, { id: 'support' }],
          text: 'Supported by Level 15 [X|More Duration]\n10% reduced Duration',
        },
      },
      translations: [{ ids: ['duration'], trade_stats: [{ id: 'explicit.stat_1' }] }],
      siteStats: [
        stat('explicit.stat_1', '#% increased Duration'),
        stat('explicit.stat_2', 'Supported by Level # More Duration'),
        stat('explicit.stat_3', '#% reduced Duration'),
      ],
    })
    expect(stats.forMod('M')).toEqual(new Set(['stat_1', 'stat_2']))
  })

  it('does not add the text of a mod to the options that its hash found', () => {
    const stats = index({
      mods: { M: { stats: [{ id: 'gem_level' }], text: '+3 to Level of all Skills' } },
      modHashes: new Map([['M', [5]]]),
      siteStats: [
        stat('explicit.stat_5|1', '+# to Level of all Cleave Skills'),
        stat('explicit.stat_6', '# to Level of all Skills'),
      ],
    })
    expect(stats.forMod('M')).toEqual(new Set(['stat_5']))
  })

  it('uses the presence wording for eldritch implicits that need a unique or pinnacle enemy', () => {
    const presence = (id) => ({ stats: [{ id: 'speed' }, { id }], text: '12% increased Attack Speed' })
    const stats = index({
      mods: {
        Always: { stats: [{ id: 'speed' }], text: '5% increased Attack Speed' },
        Unique: presence('local_influence_mod_requires_unique_monster_presence'),
        Pinnacle: presence('local_influence_mod_requires_celestial_boss_presence'),
      },
      translations: [{ ids: ['speed'], trade_stats: [{ id: 'implicit.stat_1' }] }],
      siteStats: [
        stat('implicit.stat_1', '#% increased Attack Speed'),
        stat('implicit.stat_2', 'While a Unique Enemy is in your Presence, #% increased Attack Speed'),
        stat('implicit.stat_3', 'While a Pinnacle Atlas Boss is in your Presence, #% increased Attack Speed'),
      ],
    })
    expect(stats.forMod('Always')).toEqual(new Set(['stat_1']))
    expect(stats.forMod('Unique')).toEqual(new Set(['stat_2']))
    expect(stats.forMod('Pinnacle')).toEqual(new Set(['stat_3']))
  })

  it('expands an option stat to all of its options', () => {
    const stats = index({
      siteStats: [stat('enchant.stat_5|1'), stat('enchant.stat_5|2'), stat('enchant.stat_55'), stat('implicit.stat_5')],
    })
    expect(stats.inSection('enchant', 'stat_5')).toEqual(['enchant.stat_5|1', 'enchant.stat_5|2'])
    expect(stats.inSection('enchant', 'stat_5|2')).toEqual(['enchant.stat_5|2'])
    expect(stats.inSection('enchant', 'stat_404')).toEqual([])
  })

  it('strips the #N suffix Sidekick adds to repeated ids', () => {
    const stats = index({
      siteStats: [stat('pseudo.x#1', 'Lesser'), stat('pseudo.x#2', 'Greater')],
    })
    expect(stats.ids).toEqual(['pseudo.x'])
    expect(stats.inSection('pseudo', 'x')).toEqual(['pseudo.x'])
    expect(stats.text('pseudo.x')).toBe('Lesser')
  })

  it('matches text without numbers, markup, sign or "(Local)"', () => {
    const stats = index({
      siteStats: [
        stat('explicit.stat_1', '+# to Strength'),
        stat('explicit.stat_2', '#% increased Armour (Local)'),
        stat('explicit.stat_3', 'Adds # to # Cold Damage'),
        stat('explicit.stat_4', '#% increased Strength'),
      ],
    })
    expect(stats.forText('+(10-20) to [Strength|Strength]')).toEqual(new Set(['stat_1']))
    expect(stats.forText('(-30--10)% increased [Armour]')).toEqual(new Set(['stat_2']))
    expect(stats.forText('Adds 1,000 to (1.5-2) Cold Damage')).toEqual(new Set(['stat_3']))
    expect(stats.forText('Unknown line')).toEqual(new Set())
  })

  it('falls back to the text of each line when ids and hashes find nothing', () => {
    const stats = index({
      mods: {
        M: {
          stats: [{ id: 's1' }],
          text: '+(1-2) to [Strength]\n3% increased Speed',
        },
        N: { stats: [] },
      },
      translations: [{ ids: ['s1'], trade_stats: [{ id: 'explicit.stat_9' }] }],
      siteStats: [stat('explicit.stat_1', '+# to Strength'), stat('explicit.stat_2', '#% increased Speed')],
    })
    expect(stats.forMod('M')).toEqual(new Set(['stat_1', 'stat_2']))
    expect(stats.forMod('N')).toEqual(new Set())
    expect(stats.forMod('Missing')).toEqual(new Set())
  })

  it('does not add text matches to a mod that ids already place', () => {
    const stats = index({
      mods: { M: { stats: [{ id: 's1' }], text: '+1 to Strength' } },
      translations: [{ ids: ['s1'], trade_stats: [{ id: 'explicit.stat_2' }] }],
      siteStats: [stat('explicit.stat_1', '+# to Strength'), stat('explicit.stat_2', 'Other')],
    })
    expect(stats.forMod('M')).toEqual(new Set(['stat_2']))
  })

  it('drops the ids of a shared stat that are worded for something else', () => {
    const data = {
      mods: { M: { stats: [{ id: 's1' }, { id: 's2' }], text: '5% chance to Freeze\nOdd wording' } },
      translations: [
        { ids: ['s1'], trade_stats: [{ id: 'explicit.stat_1' }, { id: 'explicit.stat_2' }, { id: 'explicit.stat_3' }] },
        { ids: ['s2'], trade_stats: [{ id: 'explicit.stat_4' }, { id: 'explicit.stat_5' }] },
      ],
      siteStats: [
        stat('explicit.stat_1', '#% chance to Freeze'),
        stat('explicit.stat_2', "Monsters' Hits have #% chance to Freeze"),
        stat('explicit.stat_3', 'Chance to Freeze is #%'),
        stat('explicit.stat_4', 'A'),
        stat('explicit.stat_5', 'B'),
      ],
    }
    expect(index(data).forMod('M')).toEqual(new Set(['stat_1', 'stat_4', 'stat_5']))
    // A Path of Building hash counts as much as the text
    const withHash = index({ ...data, modHashes: new Map([['M', [3]]]) })
    expect(withHash.forMod('M')).toEqual(new Set(['stat_1', 'stat_3', 'stat_4', 'stat_5']))
  })

  it('takes a stat that the site lists as a bare number only for a mod whose hash names it', () => {
    // The translations join by text, so every game stat that is a bare number gets every such site stat
    const lureAndHook = [{ id: 'explicit.stat_3360430812' }, { id: 'explicit.stat_2054162825' }]
    const stats = index({
      mods: {
        JewelExpansionPassiveNodesUnique__1: {
          stats: [{ id: 'node_index' }, { id: 'node_count' }],
          text: 'Adds 4 Passive Skills',
        },
        FishingLureType: { stats: [{ id: 'fishing_lure_type' }], text: '<random Fishing Lure>' },
      },
      translations: [
        { ids: ['node_index'], trade_stats: lureAndHook },
        { ids: ['fishing_lure_type'], trade_stats: lureAndHook },
        { ids: ['node_count'], trade_stats: [{ id: 'explicit.stat_3086156145' }] },
      ],
      modHashes: new Map([
        ['JewelExpansionPassiveNodesUnique__1', [3086156145]],
        ['FishingLureType', [3360430812]],
      ]),
      siteStats: [
        stat('explicit.stat_3360430812', '#'),
        stat('explicit.stat_2054162825', '#'),
        stat('explicit.stat_3086156145', 'Adds # Passive Skills'),
      ],
    })
    expect(stats.forMod('JewelExpansionPassiveNodesUnique__1')).toEqual(new Set(['stat_3086156145']))
    expect(stats.forMod('FishingLureType')).toEqual(new Set(['stat_3360430812']))
  })

  it('takes only the hash of a radius jewel mod, whose text lacks the radius', () => {
    const data = {
      mods: { M: { stats: [{ id: 's1' }], text: '1% increased maximum Mana' } },
      translations: [{ ids: ['s1'], trade_stats: [{ id: 'explicit.stat_1' }, { id: 'explicit.stat_2' }] }],
      siteStats: [
        stat('explicit.stat_1', '#% increased maximum Mana'),
        stat('explicit.stat_2', 'Small Passive Skills in Radius also grant #% increased maximum Mana'),
      ],
    }
    expect(index({ ...data, modHashes: new Map([['M', [2]]]) }).forMod('M')).toEqual(new Set(['stat_2']))
    expect(index({ ...data, modHashes: new Map([['M', [1]]]) }).forMod('M')).toEqual(new Set(['stat_1']))
  })

  it('keeps a hash that the site only lists with options', () => {
    const stats = index({
      mods: { M: { stats: [], text: 'Legacy of Ruby' } },
      modHashes: new Map([['M', [5]]]),
      siteStats: [stat('explicit.stat_5|1', 'Legacy of Ruby')],
    })
    expect(stats.forMod('M')).toEqual(new Set(['stat_5']))
  })

  it('matches flipped wording only when the exact text finds nothing', () => {
    const stats = index({
      siteStats: [
        stat('explicit.stat_1', '#% increased Mana Cost'),
        stat('explicit.stat_2', '#% increased Speed'),
        stat('explicit.stat_3', '#% reduced Speed'),
        stat('explicit.stat_4', '#% more Damage'),
      ],
    })
    expect(stats.forText('10% reduced Mana Cost')).toEqual(new Set(['stat_1']))
    expect(stats.forText('10% reduced Speed')).toEqual(new Set(['stat_3']))
    expect(stats.forText('10% less Damage')).toEqual(new Set(['stat_4']))
  })

  it('finds a stat written over several lines when an item has all of them', () => {
    const stats = index({
      siteStats: [
        stat('explicit.stat_1|1', 'Songs by Vorana\nConquered by the Kalguur'),
        stat('explicit.stat_1|2', 'Songs by Medved\nConquered by the Kalguur'),
        stat('explicit.stat_2', 'Historic'),
      ],
    })
    expect(stats.forLines(['Songs by Vorana', 'Historic', 'Conquered by the Kalguur'])).toEqual(
      new Set(['stat_1|1', 'stat_2']),
    )
    expect(stats.forLines(['Songs by Vorana'])).toEqual(new Set())
  })
})
