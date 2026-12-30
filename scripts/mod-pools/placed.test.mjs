import { describe, expect, it } from 'vitest'
import { placedMods } from './placed.mjs'
import { base, mod, setup, weights } from './test-setup.mjs'

const dead = { spawn_weights: weights({}) }

describe('mods that only an upgrade makes', () => {
  it('puts an elevated influence mod where its lower tier can spawn', () => {
    const tier = (text, tag, weight, fields) =>
      mod('prefix', { text, groups: ['Gems'], spawn_weights: weights({ [tag]: weight }), ...fields })
    const { rollable } = setup({
      texts: { 'explicit.stat_1': 'A', 'explicit.stat_2': 'B', 'explicit.stat_3': 'C' },
      mods: {
        GemLevel1: tier('?', 'body_armour_adjudicator', 250),
        GemLevelMaven: tier('A', 'body_armour_adjudicator', 0, { name: "Elevated Warlord's" }),
        // Its tag has no live lower tier
        OtherMaven: tier('B', 'boots_shaper', 0, { name: 'Elevated Shaping' }),
        // Not an upgrade: this one is only retired
        GemLevelOld: tier('C', 'body_armour_adjudicator', 0, { name: 'Old' }),
      },
    })
    expect(rollable(base('Body Armour', { tags: ['body_armour', 'default'] }))).toEqual(['explicit.stat_1'])
    expect(rollable(base('Boots', { tags: ['boots', 'default'] }))).toEqual([])
  })

  it('puts an eldritch implicit where a tier of it can spawn', () => {
    const tier = (text, weight) =>
      mod('searing_exarch_implicit', { text, groups: ['Rage'], spawn_weights: weights({ gloves: weight }) })
    const { rollable } = setup({
      texts: { 'implicit.stat_1': 'A' },
      mods: { RageUniquePresence1: tier('A', 0), RageUniquePresence3: tier('?', 100) },
    })
    expect(rollable(base('Gloves', { tags: ['gloves', 'default'] }))).toEqual(['implicit.stat_1'])
    expect(rollable(base('Boots', { tags: ['boots', 'default'] }))).toEqual([])
  })
})

describe('PoE1 crafting', () => {
  it("puts an essence's dagger and staff mods on rune daggers and warstaves too", () => {
    const { rollable } = setup({
      texts: { 'explicit.stat_1': 'A', 'explicit.stat_2': 'B' },
      mods: { A: mod('prefix', { text: 'A', ...dead }), B: mod('prefix', { text: 'B', ...dead }) },
      essences: { E: { mods: { Dagger: 'A', Staff: 'B' } } },
    })
    expect(rollable(base('Dagger'))).toEqual(['explicit.stat_1'])
    expect(rollable(base('Rune Dagger'))).toEqual(['explicit.stat_1'])
    expect(rollable(base('Staff'))).toEqual(['explicit.stat_2'])
    expect(rollable(base('Warstaff'))).toEqual(['explicit.stat_2'])
    expect(rollable(base('Claw'))).toEqual([])
  })

  it('puts a mod without weights where its page lists it, and nowhere when none does', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B', 'implicit.C': 'C' },
      mods: {
        GrantsCatAspectCrafted: mod('suffix', { text: 'A', ...dead }),
        GrantsCrabAspectCrafted30: mod('suffix', { text: 'B', ...dead }),
        SynthesisImplicitLife1: mod('unique', { text: 'C', spawn_weights: [] }),
      },
      slots: { bestiary: { GrantsCatAspectCrafted: ['Bow', 'Ring'] }, synthesis: { SynthesisImplicitLife1: ['Ring'] } },
    })
    expect(rollable(base('Ring'))).toEqual(['explicit.A', 'implicit.C'])
    expect(rollable(base('Bow'))).toEqual(['explicit.A'])
    expect(rollable(base('Body Armour'))).toEqual([])
  })

  it('puts a bench mod for one kind of defence only on bases with that', () => {
    const { rollable } = setup({
      texts: { 'crafted.A': 'A' },
      mods: {
        Armour: mod('prefix', { domain: 'crafted', text: 'A', spawn_weights: weights({ helmet: 0, str_armour: 0 }) }),
      },
      bench: [{ item_classes: ['Body Armour'], actions: { add_explicit_mod: 'Armour' } }],
    })
    expect(rollable(base('Body Armour', { tags: ['str_armour', 'default'] }))).toEqual(['crafted.A'])
    expect(rollable(base('Body Armour', { tags: ['int_armour', 'default'] }))).toEqual([])
  })

  it('puts the lower tier of a temple mod where the upper one is', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        ColdEnhancedLevel50TwoHandMod: mod('prefix', { text: 'B', ...dead }),
        ColdEnhancedTwoHandMod_: mod('prefix', { text: 'A', ...dead }),
      },
      slots: { incursion: { ColdEnhancedLevel50TwoHandMod: ['Staff'] } },
    })
    expect(rollable(base('Staff'))).toEqual(['explicit.A', 'explicit.B'])
    expect(rollable(base('Ring'))).toEqual([])
  })

  it('keeps the mods of Grasping Mail on that base', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': '#% increased Global Defences' },
      mods: { BreachBodyAllDefences1: mod('prefix', { text: '50% increased Global Defences', ...dead }) },
    })
    expect(rollable(base('Body Armour', { name: 'Grasping Mail' }))).toEqual(['explicit.A'])
    expect(rollable(base('Body Armour', { name: 'Vaal Regalia' }))).toEqual([])
  })

  it('puts the unveiled mod of a syndicate member where the bench can craft its stats', () => {
    const bench = (id, classes) => ({ actions: { add_explicit_mod: id }, item_classes: classes })
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B', 'explicit.C': 'C' },
      mods: {
        JunMasterVeiledPair: mod('prefix', {
          domain: 'unveiled',
          text: 'A\nB\nC',
          spawn_weights: weights({ jewel: 0, leo_veiled_prefix: 1 }),
        }),
        CraftA: mod('prefix', { domain: 'crafted', text: 'A' }),
        CraftB: mod('prefix', { domain: 'crafted', text: 'B' }),
      },
      bench: [bench('CraftA', ['Ring', 'Belt']), bench('CraftB', ['Ring', 'Amulet'])],
    })
    expect(rollable(base('Ring'))).toEqual(['explicit.A', 'explicit.B', 'explicit.C'])
    // Only what the bench itself adds
    expect(rollable(base('Belt'))).toEqual(['explicit.A'])
    expect(rollable(base('Boots'))).toEqual([])
  })

  it('keeps the unveiled mod of a syndicate member on all gear when the bench knows none of its stats', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A' },
      mods: {
        JunMasterVeiledOdd: mod('prefix', {
          domain: 'unveiled',
          text: 'A',
          spawn_weights: weights({ jewel: 0, leo_veiled_prefix: 1 }),
        }),
      },
    })
    expect(rollable(base('Ring'))).toEqual(['explicit.A'])
    expect(rollable(base('Jewel', { domain: 'jewel', tags: ['jewel'] }))).toEqual([])
  })

  it('puts the corrupted implicits of jewels on cluster jewels, but not their other mods', () => {
    const jewel = (type, text) => mod(type, { domain: 'jewel', text, spawn_weights: weights({ jewel: 1 }) })
    const { rollable } = setup({
      texts: { 'implicit.A': 'A', 'explicit.B': 'B' },
      mods: { A: jewel('corrupted', 'A'), B: jewel('prefix', 'B') },
    })
    expect(rollable(base('Jewel', { domain: 'affliction_jewel', tags: ['jewel'] }))).toEqual(['implicit.A'])
    expect(rollable(base('Jewel', { domain: 'jewel', tags: ['jewel'] }))).toEqual(['explicit.B', 'implicit.A'])
  })

  it('lists the named implicits of jewels as enchantments too', () => {
    const { rollable } = setup({
      texts: { 'implicit.A': 'A', 'enchant.A': 'A', 'explicit.A': 'A' },
      mods: { JewelImplicitA: mod('unique', { domain: 'jewel', text: 'A', spawn_weights: weights({ jewel: 1 }) }) },
    })
    expect(rollable(base('Jewel', { domain: 'jewel', tags: ['jewel'] }))).toEqual(['enchant.A', 'implicit.A'])
  })

  it('puts what a ducat adds on the items its page or its text names', () => {
    const ducat = (type, text, tag) =>
      mod(type, { text, domain: 'ducat_crafted', spawn_weights: weights({ [tag]: 100 }) })
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B', 'enchant.C': 'C', 'explicit.D': 'D' },
      mods: {
        DeepwaterHazardModTrapCrit: ducat('suffix', 'A', 'deepwater_hazard_belt'),
        GrantsLunarisAspectCrafted: ducat('suffix', 'B', 'deepwater_pantheon_aspect'),
        DeepwaterTattooEnchantStrLeech: ducat('unique', 'C', 'deepwater_str_tatt'),
        MercenaryModDebilitate: mod('prefix', {
          text: 'D',
          domain: 'mercenary',
          spawn_weights: weights({ belt: 100 }),
        }),
      },
      slots: { rotmother: { DeepwaterHazardModTrapCrit: ['Belt'], GrantsLunarisAspectCrafted: ['Belt', 'Gloves'] } },
    })
    expect(rollable(base('Belt', { tags: ['belt', 'default'] }))).toEqual(['explicit.A', 'explicit.B', 'explicit.D'])
    expect(rollable(base('Gloves'))).toEqual(['enchant.C', 'explicit.B'])
  })

  it('puts a weak uber map mod on maps that can have an uber one', () => {
    // The space is in RePoE's tag
    const tag = 'has_uber_map_prefix '
    const ofMap = (text, spawnTag, fields) =>
      mod('prefix', { domain: 'area', text, spawn_weights: weights({ [spawnTag]: 50 }), ...fields })
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        MapUberWeakHexproof: ofMap('A', tag),
        MapUberModChain: ofMap('B', 'uber_tier_map', { adds_tags: [tag] }),
      },
    })
    const map = (...tags) => base('Map', { domain: 'area', tags: ['map', ...tags, 'default'] })
    expect(rollable(map('uber_tier_map'))).toEqual(['explicit.A', 'explicit.B'])
    expect(rollable(map())).toEqual([])
  })
})

describe('affixes that add a tag to the item', () => {
  const affix = (text, adds_tags, spawn_weights) =>
    mod('prefix', {
      domain: 'jewel',
      text,
      adds_tags,
      spawn_weights: Object.entries(spawn_weights).map(([tag, weight]) => ({ tag, weight })),
    })
  const jewel = (...tags) => base('Jewel', { domain: 'jewel', tags: ['jewel', ...tags, 'default'] })
  const COBALT = jewel('not_dex', 'not_str', 'intjewel')
  const VIRIDIAN = jewel('not_str', 'not_int', 'dexjewel')

  // The tags and weights of the game's mods
  const ofStaff = ['staff', 'specific_weapon', 'two_handed_mod']
  const staffMods = {
    StaffSpellDamageJewel: affix('Spell Damage', ofStaff, {
      ...{ one_handed_mod: 0, staff: 500, specific_weapon: 0, shield_mod: 0, dual_wielding_mod: 0 },
      ...{ not_int: 0, default: 500 },
    }),
    StaffAttackSpeedJewel: affix('Attack Speed', [...ofStaff, 'melee_mod'], {
      ...{ one_handed_mod: 0, dual_wielding_mod: 0, shield_mod: 0, staff: 500, specific_weapon: 0 },
      ...{ not_str: 0, default: 500 },
    }),
    // Nothing gives it any more
    CritChanceWithStaffJewel: affix('Critical Strike Chance', ofStaff, {
      ...{ staff: 0, specific_weapon: 0, not_str: 0, default: 0 },
    }),
  }
  const staffTexts = {
    'explicit.stat_1394963553': 'Attack Speed',
    'explicit.stat_3496944181': 'Spell Damage',
    'explicit.stat_1': 'Critical Strike Chance',
  }

  it('let the affixes with that tag roll, which the base alone would not', () => {
    const { rollable } = setup({ texts: staffTexts, mods: staffMods })
    expect(rollable(COBALT)).toEqual(['explicit.stat_1394963553', 'explicit.stat_3496944181'])
  })

  it('open nothing where they cannot roll themselves', () => {
    // On a Viridian Jewel each of the two would need the staff of the other
    const { rollable } = setup({ texts: staffTexts, mods: staffMods })
    expect(rollable(VIRIDIAN)).toEqual([])
  })

  it('open more in a second step', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B', 'explicit.C': 'C' },
      // The last one comes first, so that one pass is not enough
      mods: {
        C: affix('C', [], { second: 1, default: 0 }),
        B: affix('B', ['second'], { first: 1, default: 0 }),
        A: affix('A', ['first'], { not_dex: 1, default: 0 }),
      },
    })
    expect(rollable(COBALT)).toEqual(['explicit.A', 'explicit.B', 'explicit.C'])
    expect(rollable(VIRIDIAN)).toEqual([])
  })
})

describe('mods that grant a skill', () => {
  it("puts the skill on the base too, by the site's name for it", () => {
    const grants = (path) => ({ grants_skill_gems: [path] })
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'skill.nova': 'Grants Skill: Level # Blood Nova', 'skill.beam': 'Grants Skill: Level # Moonbeam' },
      mods: {
        Nova: mod('suffix', { ...grants('Gem/Nova'), spawn_weights: weights({ belt: 1 }) }),
        Beam: mod('suffix', { ...grants('Gem/Beam'), spawn_weights: weights({ ring: 1 }) }),
      },
      baseItems: { 'Gem/Nova': { name: 'Blood Nova' }, 'Gem/Beam': { name: 'Moonbeams' } },
    })
    expect(rollable(base('Belt', { tags: ['belt', 'default'] }))).toEqual(['skill.nova'])
    expect(rollable(base('Ring', { tags: ['ring', 'default'] }))).toEqual(['skill.beam'])
  })
})

describe('relics', () => {
  it.each([
    ['poe1', 'templar_relic', 'Processional Relic'],
    ['poe2', 'sanctum_relic', 'Urn Relic'],
  ])('get their affixes from the sanctum section too: %s %s', (game, domain, name) => {
    const affix = (type, text) => mod(type, { text, domain })
    const { rollable } = setup({
      game,
      texts: {
        'sanctum.stat_1': '+# to Maximum Resolve',
        'explicit.stat_2': '# to maximum Life',
        'sanctum.stat_3': '#% increased Resolve Recovered',
        'sanctum.stat_4': 'Only on a tome',
      },
      mods: {
        SanctumMaximumResolve1: affix('prefix', '+5 to Maximum Resolve'),
        SanctumLife1: affix('suffix', '5 to maximum Life'),
        SanctumCorruptionResolveRecovered: affix('corrupted', '8% increased Resolve Recovered'),
        GearResolve1: mod('prefix', { text: 'Only on a tome' }),
      },
    })
    const ofRelic = ['explicit.stat_2', 'sanctum.stat_1', 'sanctum.stat_3']
    expect(rollable(base('Relic', { name, domain }))).toEqual(ofRelic)
    expect(rollable(base('Ring'))).toEqual([])
  })
})

describe('charts', () => {
  it('have what the voyage planner adds', () => {
    const domain = 'deepwater_chart'
    const { rollable } = setup({
      texts: { 'enchant.A': 'A', 'explicit.A': 'A' },
      mods: { A: mod('deepwater_voyage_planner', { text: 'A', domain, spawn_weights: weights({ chart: 700 }) }) },
    })
    const chart = base('DeepwaterChart', { domain, tags: ['chart', 'default'] })
    expect(rollable(chart)).toEqual(['enchant.A', 'explicit.A'])
  })
})

describe('mods without a source', () => {
  it('shows a mod of a domain with one kind of item on that kind only, unless it names what it was for', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        HeistOdd: mod('suffix', { domain: 'heist_npc', text: 'A', ...dead }),
        HeistOld: mod('suffix', { domain: 'item', text: 'B', spawn_weights: weights({ heist_tool: 0 }) }),
      },
    })
    expect(rollable(base('HeistEquipmentTool', { domain: 'heist_npc', tags: ['heist_tool'] }))).toEqual(['explicit.A'])
    expect(rollable(base('Ring'))).toEqual([])
  })
})

describe('mods with no weight that something else gives a place', () => {
  it('puts an inverted mod on the rings and amulets that can have the mod itself, in the same sections', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'fractured.A': 'A', 'crafted.B': 'B', 'explicit.C': 'C' },
      mods: {
        AddedCold1: mod('prefix', { text: '?', spawn_weights: weights({ ring: 1, boots: 1 }) }),
        AddedCold1Inverted: mod('prefix', { text: 'A', ...dead }),
        CraftCost: mod('prefix', { domain: 'crafted', text: '?', ...dead }),
        CraftCostInverted_: mod('prefix', { domain: 'crafted', text: 'B', ...dead }),
        GoneInverted: mod('prefix', { text: 'C', ...dead }),
      },
      bench: [{ item_classes: ['Amulet', 'Belt'], actions: { add_explicit_mod: 'CraftCost' } }],
    })
    expect(rollable(base('Ring', { tags: ['ring', 'default'] }))).toEqual(['explicit.A', 'fractured.A'])
    expect(rollable(base('Amulet'))).toEqual(['crafted.B'])
    expect(rollable(base('Boots', { tags: ['boots', 'default'] }))).toEqual([])
    expect(rollable(base('Belt'))).toEqual([])
  })

  it('puts the special corruptions of PoE2 on helmets', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'enchant.A': 'A', 'explicit.A': 'A' },
      mods: { SpecialCorruptionWarcrySpeed1: mod('unique', { text: 'A', spawn_weights: [] }) },
    })
    expect(rollable(base('Helmet'))).toEqual(['enchant.A'])
    expect(rollable(base('Body Armour'))).toEqual([])
  })

  it('puts what goes in the map device on maps, as enchantments', () => {
    const { rollable } = setup({
      texts: { 'enchant.A': 'A', 'explicit.A': 'A' },
      mods: { BlightFragment1: mod('unique', { domain: 'map_device', text: 'A', spawn_weights: [] }) },
    })
    expect(rollable(base('Map', { domain: 'area' }))).toEqual(['enchant.A'])
    expect(rollable(base('MapFragment', { domain: 'map_device' }))).toEqual([])
  })

  it('puts a mod whose domain is one kind of item on that kind, though its weights are 0', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        MapUberModOdd: mod('prefix', { domain: 'area', text: 'A', spawn_weights: weights({ uber_tier_map: 0 }) }),
        OldRing: mod('prefix', { text: 'B', spawn_weights: weights({ ring: 0 }) }),
      },
    })
    expect(rollable(base('Map', { domain: 'area' }))).toEqual(['explicit.A'])
    // A weight of 0 on "uber_tier_map" may rule maps out or be what is left of them. Other items don't get it.
    expect(rollable(base('ExpeditionLogbook', { domain: 'area' }))).toEqual([])
    expect(rollable(base('Ring', { tags: ['ring', 'default'] }))).toEqual([])
  })

  it('leaves a stat where it is when some item of the kind has it already', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        Tool1: mod('prefix', { domain: 'heist_npc', text: 'A', spawn_weights: weights({ heist_tool: 1 }) }),
        Old: mod('prefix', { domain: 'heist_npc', text: 'A\nB', ...dead }),
      },
      baseItems: {
        TOOL: base('HeistEquipmentTool', { domain: 'heist_npc', tags: ['heist_tool', 'default'] }),
      },
    })
    const gear = (tag) => base('HeistEquipmentTool', { domain: 'heist_npc', tags: [tag, 'default'] })
    expect(rollable(gear('heist_tool'))).toEqual(['explicit.A', 'explicit.B'])
    expect(rollable(gear('heist_weapon'))).toEqual(['explicit.B'])
  })

  it('puts no such mod on jewels and flasks of PoE1, where searches found none', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'implicit.B': 'B' },
      mods: {
        LifeJewel: mod('prefix', { domain: 'jewel', text: 'A', ...dead }),
        OldJewel: mod('corrupted', { domain: 'jewel', text: 'B', ...dead }),
        LifeFlask: mod('prefix', { domain: 'flask', text: 'A', ...dead }),
      },
    })
    expect(rollable(base('Jewel', { domain: 'jewel', tags: ['jewel'] }))).toEqual([])
    expect(rollable(base('LifeFlask', { domain: 'flask' }))).toEqual([])
  })

  it('does not put a stat there that no listing has', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: { Odd: mod('prefix', { domain: 'heist_trinket', text: 'A\nB', ...dead }) },
      checked: { league: 'L', date: 'D', none: ['explicit.A'], on: {}, settled: [] },
    })
    expect(rollable(base('Trinket', { domain: 'heist_trinket' }))).toEqual(['explicit.B'])
  })
})

describe('PoE2 mods made from others', () => {
  it('gives a base that can roll ring mods those of rings too', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'explicit.A': 'A', 'desecrated.A': 'A', 'explicit.B': 'B', 'enchant.C': 'C', 'explicit.D': 'D' },
      mods: {
        Life: mod('prefix', { text: 'A', spawn_weights: weights({ ring: 1 }) }),
        Armour: mod('prefix', { text: 'B', spawn_weights: weights({ body_armour: 1 }) }),
        Corruption: mod('corrupted', { text: 'C', spawn_weights: weights({ ring: 1 }) }),
        Boots: mod('prefix', { text: 'D', spawn_weights: weights({ boots: 1 }) }),
      },
    })
    const body = (fields) => base('Body Armour', { tags: ['body_armour', 'default'], ...fields })
    expect(rollable(body({ implicits: ['ItemCanAlsoRollRingMods'] }))).toEqual([
      ...['desecrated.A', 'explicit.A', 'explicit.B'],
    ])
    expect(rollable(body())).toEqual(['explicit.B'])
  })

  it('puts the hand wraps version of a mod on hand wraps, in the sections of the mod itself', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'explicit.A': 'A',
        'desecrated.A': 'A',
        'crafted.A': 'A',
        'explicit.B': 'B',
        'desecrated.B': 'B',
        'explicit.C': 'C',
        'explicit.D': 'D',
      },
      mods: {
        AbyssLife: mod('suffix', { domain: 'desecrated', text: 'C', spawn_weights: weights({ ring: 1 }) }),
        HandWrapsAbyssLife: mod('suffix', { text: 'A', ...dead }),
        HandWrapsUniqueLife1: mod('unique', { text: 'B', spawn_weights: [] }),
        // "Unique" is in this id for the monsters it is about, not for the item
        HandWrapsDamageVsUniqueEnemy1: mod('suffix', { text: 'D', ...dead }),
      },
    })
    const wraps = base('Gloves', { name: 'Fists of Stone', implicits: ['HandWrapsImplicitLocalCopyPlayerLevelValue'] })
    // The version of a unique's mod is for uniques only
    expect(rollable(wraps)).toEqual(['desecrated.A', 'explicit.A', 'explicit.D'])
    expect(rollable(base('Gloves'))).toEqual([])
  })

  it('puts a converted mod where the mod of the other element is', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'explicit.A': 'A', 'crafted.B': 'B', 'explicit.C': 'C', 'crafted.D': 'D' },
      mods: {
        LocalAddedFireDamage4: mod('prefix', { text: 'C', spawn_weights: weights({ bow: 1 }) }),
        ConvertedLocalAddedChaosDamage4: mod('prefix', { text: 'A', ...dead }),
        EssenceDamageasExtraFire1: mod('prefix', { text: 'D', ...dead }),
        ConvertedEssenceDamageasExtraChaos1: mod('prefix', { text: 'B', ...dead }),
      },
      essences: [{ mods: { Wand: ['EssenceDamageasExtraFire1'] } }],
    })
    expect(rollable(base('Bow', { tags: ['bow', 'default'] }))).toEqual(['explicit.A', 'explicit.C'])
    expect(rollable(base('Wand'))).toEqual(['crafted.B', 'crafted.D'])
  })

  it('puts an enchantment upgrade on the items its weights name, or its page when they name all', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'enchant.A': 'A', 'enchant.B': 'B' },
      mods: {
        CorruptionUpgradeJewelDamage1: mod('unique', { text: 'A' }),
        CorruptionUpgradeLife1: mod('unique', { text: 'B', spawn_weights: weights({ ring: 1 }) }),
      },
      slots: { corruption_upgrade: { CorruptionUpgradeJewelDamage1: ['Jewel/Ruby'] } },
    })
    expect(rollable(base('Jewel', { name: 'Ruby' }))).toEqual(['enchant.A'])
    expect(rollable(base('Ring', { tags: ['ring', 'default'] }))).toEqual(['enchant.B'])
    expect(rollable(base('Belt', { tags: ['belt', 'default'] }))).toEqual([])
  })

  it('leaves a mod that rolls off an item its weights rule out, though its page lists it', () => {
    const influence = (text, byTag) => mod('suffix', { text, spawn_weights: weights(byTag) })
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: { Mana: influence('A', { sword: 0, destruction: 1 }), Speed: influence('B', { destruction: 0 }) },
      slots: { destruction: { Mana: ['Two Hand Sword', 'Wand'], Speed: ['Two Hand Sword', 'Wand'] } },
    })
    expect(rollable(base('Two Hand Sword', { tags: ['sword', 'default'] }))).toEqual(['explicit.B'])
    expect(rollable(base('Wand', { tags: ['wand', 'default'] }))).toEqual(['explicit.A', 'explicit.B'])
  })
})

describe('bases with an implicit that rules mods out', () => {
  const noCaster = mod('unique', { text: 'Cannot roll Caster Modifiers', spawn_weights: [] })
  const onlyCold = mod('unique', {
    text: 'Cannot roll Modifiers of Non-Cold Damage Types\n+2% to maximum Cold Resistance',
    spawn_weights: [],
  })
  const wand = (fields) => base('Wand', { tags: ['wand', 'default'], ...fields })
  const kinetic = wand({ name: 'Kinetic Wand', implicits: ['NoCaster'] })
  const rolling = (text, implicit_tags, fields) => mod('prefix', { text, implicit_tags, ...fields })

  it('leaves out the ordinary mods with the tag it names, on that base only', () => {
    const { rollable } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: { NoCaster: noCaster, Spell: rolling('A', ['damage', 'caster']), Attack: rolling('B', ['attack']) },
    })
    expect(rollable(kinetic)).toEqual(['explicit.B'])
    expect(rollable(wand())).toEqual(['explicit.A', 'explicit.B'])
  })

  it('leaves out every other damage type when it names the one that stays', () => {
    const { rollable } = setup({
      texts: Object.fromEntries(
        ['Cold', 'Fire', 'Lightning', 'Chaos', 'Physical', 'All', 'Life'].map((t) => [`explicit.${t}`, t]),
      ),
      mods: {
        OnlyCold: onlyCold,
        A: rolling('Cold', ['elemental', 'cold', 'resistance']),
        B: rolling('Fire', ['elemental', 'fire', 'resistance']),
        C: rolling('Lightning', ['elemental', 'lightning', 'resistance']),
        D: rolling('Chaos', ['chaos', 'resistance']),
        E: rolling('Physical', ['physical', 'attack']),
        F: rolling('All', ['elemental', 'resistance']),
        G: rolling('Life', ['life']),
      },
    })
    expect(rollable(base('Ring', { implicits: ['OnlyCold'] }))).toEqual([
      'explicit.All',
      'explicit.Cold',
      'explicit.Life',
    ])
  })

  // Listings of 2026-12-30 have all of these on Kinetic Wands or Cryonic Rings
  it('keeps what influence, unveiling, essences, the bench and corruption add', () => {
    const caster = (text, fields) => rolling(text, ['caster'], fields)
    const { rollable } = setup({
      texts: {
        'explicit.A': 'A',
        'explicit.B': 'B',
        'explicit.C': 'C',
        'crafted.D': 'D',
        'implicit.E': 'E',
        'explicit.F': 'F',
      },
      mods: {
        NoCaster: noCaster,
        Shaper: caster('A', { spawn_weights: weights({ wand_shaper: 1 }) }),
        Unveiled: caster('B', { domain: 'unveiled', spawn_weights: weights({ wand: 1 }) }),
        Essence: caster('C'),
        Bench: caster('D', { domain: 'crafted' }),
        Corrupted: { ...caster('E'), generation_type: 'corrupted' },
        Ordinary: caster('F'),
      },
      essences: { E: { mods: { Wand: 'Essence' } } },
      bench: [{ item_classes: ['Wand'], actions: { add_explicit_mod: 'Bench' } }],
    })
    expect(rollable(kinetic)).toEqual(['crafted.D', 'explicit.A', 'explicit.B', 'explicit.C', 'implicit.E'])
  })
})

describe('placedMods', () => {
  it('builds once for the same sources and index, and again for another index', () => {
    const { sources, index } = setup({ texts: { 'explicit.A': 'A' }, mods: { A: mod('prefix', { text: 'A' }) } })
    const other = setup({ texts: { 'explicit.B': 'A' }, mods: sources.mods }).index
    expect(placedMods(sources, index)).toBe(placedMods(sources, index))
    expect(placedMods(sources, index)[0].ids).toEqual(['explicit.A'])
    expect(placedMods(sources, other)[0].ids).toEqual(['explicit.B'])
  })
})
