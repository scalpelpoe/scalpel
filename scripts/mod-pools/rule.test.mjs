import { describe, expect, it } from 'vitest'
import { canSpawn, categoryLeaves, itemTags, leafCategory } from './rule.mjs'
import { generatedUniques } from './sources.mjs'
import { base, mod, setup, tablet, weights } from './test-setup.mjs'

const RING = base('Ring', { tags: ['ring', 'default'] })
const BOOTS = base('Boots', { tags: ['boots', 'default'] })
const JEWEL = base('Jewel', {
  domain: 'jewel',
  name: 'Cobalt Jewel',
  tags: ['jewel', 'default'],
})
const SMALL_CLUSTER = base('Jewel', {
  domain: 'affliction_jewel',
  name: 'Small Cluster Jewel',
  tags: ['expansion_jewel_small', 'default'],
})
const LARGE_CLUSTER = {
  ...SMALL_CLUSTER,
  name: 'Large Cluster Jewel',
  tags: ['expansion_jewel_large', 'default'],
}

describe('leafCategory and categoryLeaves', () => {
  it('splits PoE1 jewels by their tags', () => {
    expect(leafCategory('poe1', JEWEL)).toBe('jewel.base')
    expect(leafCategory('poe1', SMALL_CLUSTER)).toBe('jewel.cluster')
    expect(leafCategory('poe1', base('AbyssJewel'))).toBe('jewel.abyss')
    expect(leafCategory('poe2', JEWEL)).toBe('jewel')
  })

  it('tells apart the bases that share an item class', () => {
    expect(leafCategory('poe1', base('Support Skill Gem', { name: 'Awakened Chain Support' }))).toBe(
      'gem.supportgemplus',
    )
    expect(leafCategory('poe1', base('MapFragment', { tags: ['scarab'] }))).toBe('map.scarab')
    expect(leafCategory('poe1', base('MapFragment'))).toBe('map.fragment')
    expect(leafCategory('poe1', base('Viscera', { tags: ['viscera_arm'] }))).toBe('viscera.arm')
    expect(leafCategory('poe2', base('SoulCore', { tags: ['rune'] }))).toBe('currency.rune')
    expect(leafCategory('poe2', base('SoulCore', { tags: ['soul_core'] }))).toBe('currency.soulcore')
  })

  it('has no category for a base the site does not list', () => {
    expect(leafCategory('poe1', base('QuestItem'))).toBe(null)
  })

  it('lists the leaves of a parent, and a leaf as itself', () => {
    expect(categoryLeaves('poe1', 'weapon.staff')).toEqual(['weapon.basestaff', 'weapon.warstaff'])
    expect(categoryLeaves('poe1', 'weapon.one')).toContain('weapon.wand')
    expect(categoryLeaves('poe1', 'weapon.onemelee')).not.toContain('weapon.wand')
    expect(categoryLeaves('poe2', 'weapon.caster')).toEqual(['weapon.wand', 'weapon.sceptre', 'weapon.staff'])
    expect(categoryLeaves('poe1', 'armour.boots')).toEqual(['armour.boots'])
    expect(categoryLeaves('poe1', 'nonsense')).toEqual([])
  })
})

// The category options of the trade sites on 2026-12-27
const SITE_CATEGORIES = {
  poe1: [
    'weapon weapon.one weapon.onemelee weapon.twomelee weapon.bow weapon.claw weapon.dagger',
    'weapon.basedagger weapon.runedagger weapon.oneaxe weapon.onesword weapon.basesword weapon.rapier',
    'weapon.onemace weapon.basemace weapon.sceptre weapon.staff weapon.basestaff weapon.warstaff',
    'weapon.twoaxe weapon.twomace weapon.twosword weapon.wand weapon.rod armour armour.chest',
    'armour.boots armour.gloves armour.helmet armour.shield armour.quiver accessory accessory.amulet',
    'accessory.belt accessory.ring accessory.trinket gem gem.activegem gem.supportgem',
    'gem.supportgemplus jewel jewel.base jewel.abyss jewel.cluster flask map map.fragment',
    'map.breachstone map.invitation map.scarab leaguestone memoryline card monster.beast',
    'monster.yellowbeast monster.redbeast heistequipment heistequipment.heistweapon',
    'heistequipment.heisttool heistequipment.heistutility heistequipment.heistreward heistmission',
    'heistmission.contract heistmission.blueprint logbook sanctum.research sanctum.relic tincture',
    'corpse idol graft wombgift enshrouded chart viscera viscera.head viscera.arm viscera.body',
    'viscera.leg currency currency.piece currency.resonator currency.fossil currency.incubator',
    'currency.heistobjective currency.omen currency.tattoo',
  ].join(' '),
  poe2: [
    'weapon weapon.onemelee weapon.unarmed weapon.claw weapon.dagger weapon.onesword weapon.oneaxe',
    'weapon.onemace weapon.spear weapon.flail weapon.twomelee weapon.twosword weapon.twoaxe',
    'weapon.twomace weapon.warstaff weapon.talisman weapon.ranged weapon.bow weapon.crossbow',
    'weapon.caster weapon.wand weapon.sceptre weapon.staff weapon.rod weapon.trap armour',
    'armour.helmet armour.chest armour.gloves armour.boots armour.quiver armour.shield',
    'armour.towershield armour.targe armour.crestshield armour.focus armour.buckler accessory',
    'accessory.amulet accessory.belt accessory.ring gem gem.activegem gem.supportgem gem.metagem',
    'jewel flask flask.life flask.mana flask.charm map map.waystone map.fragment map.logbook',
    'map.breachstone map.barya map.bosskey map.ultimatum map.tablet card sanctum.relic currency',
    'currency.omen currency.socketable currency.rune currency.soulcore currency.idol',
  ].join(' '),
}

describe('SITE_CATEGORIES', () => {
  it.each(['poe1', 'poe2'])('has a leaf for every %s category', (game) => {
    const ids = SITE_CATEGORIES[game].split(' ')
    for (const id of ids) {
      const leaves = categoryLeaves(game, id)
      expect(leaves, id).not.toEqual([])
      expect(ids, id).toEqual(expect.arrayContaining(leaves))
    }
  })
})

describe('canSpawn and itemTags', () => {
  it('uses the first tag the item has', () => {
    const { sources } = setup()
    const weighted = {
      spawn_weights: [
        { tag: 'jewel', weight: 0 },
        { tag: 'default', weight: 500 },
      ],
    }
    const tagsOf = (...tags) => itemTags(base('Ring', { tags }), sources)
    expect(canSpawn(weighted, tagsOf('jewel', 'default'))).toBe(false)
    expect(canSpawn(weighted, tagsOf('ring', 'default'))).toBe(true)
    expect(canSpawn(weighted, tagsOf('ring'))).toBe(false)
  })

  it('lets a tag the item only may have allow a mod, but not rule it out', () => {
    const { sources } = setup()
    const sword = itemTags(base('One Hand Sword', { tags: ['sword', 'default'] }), sources)
    const weighted = (ghostly) => ({
      spawn_weights: [
        { tag: 'deepwater_sword', weight: ghostly },
        { tag: 'default', weight: 1 - ghostly },
      ],
    })
    expect(canSpawn(weighted(1), sword)).toBe(true)
    expect(canSpawn(weighted(0), sword)).toBe(true)
  })

  it('allows influence and unveiled mods', () => {
    const only = (tag) => ({
      spawn_weights: [
        { tag, weight: 1 },
        { tag: 'default', weight: 0 },
      ],
    })
    const { sources } = setup({
      mods: {
        V: mod('prefix', { domain: 'unveiled', ...only('leo_veiled_prefix') }),
      },
    })
    expect(canSpawn(only('boots_shaper'), itemTags(BOOTS, sources))).toBe(true)
    expect(canSpawn(only('boots_shaper'), itemTags(RING, sources))).toBe(false)
    expect(canSpawn(only('leo_veiled_prefix'), itemTags(RING, sources))).toBe(true)
    expect(canSpawn(only('leo_veiled_prefix'), itemTags(JEWEL, sources))).toBe(false)
  })

  it("keeps Catarina's unveiled mods on the item types she can drop", () => {
    const tag = 'catarina_veiled_prefix'
    const weights = { spawn_weights: [{ tag, weight: 1 }] }
    const { sources } = setup({ mods: { C: mod('prefix', { domain: 'unveiled', ...weights }) } })
    expect(itemTags(RING, sources).has(tag)).toBe(false)
    expect(itemTags(base('Helmet', { tags: ['helmet'] }), sources).has(tag)).toBe(true)
    expect(itemTags(base('UtilityFlask', { domain: 'flask', tags: ['flask'] }), sources).has(tag)).toBe(true)
  })

  it('uses the influence tag of the item class where it differs from the base tags', () => {
    const { sources } = setup()
    const tagsOf = (item_class, ...tags) => itemTags(base(item_class, { tags }), sources)
    const twoHander = tagsOf('Two Hand Axe', 'axe', 'two_hand_weapon')
    expect(twoHander.has('2h_axe_shaper')).toBe(true)
    expect(twoHander.has('axe_shaper')).toBe(false)
    expect(tagsOf('One Hand Axe', 'axe').has('axe_shaper')).toBe(true)
    expect(tagsOf('Rune Dagger', 'dagger').has('rune_dagger_elder')).toBe(true)
    expect(tagsOf('Warstaff', 'staff').has('warstaff_elder')).toBe(true)
  })

  it('adds the tags a PoE2 rune grants to the item classes it fits', () => {
    const { sources } = setup({
      game: 'poe2',
      augments: {
        Rune: {
          categories: {
            Gloves: {
              stat_text: ['Can roll [Marksman|Marksman] modifiers'],
              stats: [],
            },
          },
        },
      },
    })
    expect(itemTags(base('Gloves'), sources).has('marksman')).toBe(true)
    expect(itemTags(BOOTS, sources).has('marksman')).toBe(false)
  })
})

describe('rollableIds', () => {
  it('puts one mod in every section it can sit in', () => {
    const { rollable } = setup({
      texts: {
        'explicit.stat_1': '+# to X',
        'fractured.stat_1': '+# to X',
        'crafted.stat_1': '+# to X',
      },
      mods: { A: mod('prefix', { text: '+5 to X' }) },
    })
    expect(rollable(RING)).toEqual(['explicit.stat_1', 'fractured.stat_1'])
  })

  it('needs the right domain', () => {
    const { rollable } = setup({
      texts: {
        'explicit.stat_1': 'A',
        'explicit.stat_2': 'B',
        'explicit.stat_3': 'C',
      },
      mods: {
        A: mod('prefix', { text: 'A' }),
        B: mod('prefix', { text: 'B', domain: 'flask' }),
        C: mod('prefix', { text: 'C', domain: 'jewel' }),
      },
    })
    expect(rollable(RING)).toEqual(['explicit.stat_1'])
    expect(rollable(JEWEL)).toEqual(['explicit.stat_3'])
  })

  it('lets PoE1 jewels and flasks be unveiled, and PoE2 waystones be desecrated', () => {
    const texts = { 'explicit.stat_1': 'A', 'explicit.stat_2': 'B', 'desecrated.stat_3': 'C' }
    const mods = {
      A: mod('prefix', { text: 'A', domain: 'unveiled' }),
      B: mod('prefix', { text: 'B', domain: 'delve' }),
      C: mod('prefix', { text: 'C', domain: 'desecrated' }),
    }
    const poe1 = setup({ texts, mods })
    for (const domain of ['jewel', 'abyss_jewel', 'affliction_jewel']) {
      expect(poe1.rollable(base('Jewel', { domain }))).toEqual(['explicit.stat_1', 'explicit.stat_2'])
    }
    expect(poe1.rollable(base('UtilityFlask', { domain: 'flask' }))).toEqual(['explicit.stat_1'])
    expect(setup({ game: 'poe2', texts, mods }).rollable(base('Map', { domain: 'area' }))).toEqual([
      'desecrated.stat_3',
    ])
  })

  it('leaves the stats that only uniques have off the other items of a base', () => {
    const texts = {
      'explicit.stat_1': 'With 40 total Strength in Radius, A',
      'explicit.stat_2': 'With 40 total Dexterity in Radius, B',
    }
    // The second one is also an ordinary mod here
    const mods = { B: mod('prefix', { text: texts['explicit.stat_2'], domain: 'jewel' }) }
    expect(setup({ texts, mods }).rollable(JEWEL)).toEqual(['explicit.stat_2'])
  })

  it('puts the area implicits of a logbook on logbooks only', () => {
    const { rollable } = setup({
      texts: { 'implicit.stat_1': 'A', 'implicit.stat_2': 'B', 'implicit.stat_3': 'C' },
      mods: {
        A: mod('expedition_logbook', { text: 'A', domain: 'area' }),
        // The faction is on the item, not on the base
        B: mod('expedition_logbook', { text: 'B', domain: 'area', spawn_weights: [{ tag: 'faction', weight: 1 }] }),
        C: mod('expedition_logbook', { text: 'C', domain: 'area', spawn_weights: [{ tag: 'old_faction', weight: 0 }] }),
      },
    })
    expect(rollable(base('ExpeditionLogbook', { domain: 'area' }))).toEqual(['implicit.stat_1', 'implicit.stat_2'])
    expect(rollable(base('Map', { domain: 'area' }))).toEqual([])
  })

  it('puts corruptions in implicit for PoE1 and enchant for PoE2', () => {
    const data = {
      texts: { 'implicit.stat_1': 'A', 'enchant.stat_1': 'A' },
      mods: { A: mod('corrupted', { text: 'A' }) },
    }
    expect(setup(data).rollable(RING)).toEqual(['implicit.stat_1'])
    expect(setup({ ...data, game: 'poe2' }).rollable(RING)).toEqual(['enchant.stat_1'])
  })

  it('lists PoE2 desecrated and ordinary mods in the desecrated section', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'explicit.stat_1': 'A',
        'desecrated.stat_1': 'A',
        'desecrated.stat_2': 'B',
      },
      mods: {
        A: mod('suffix', { text: 'A' }),
        B: mod('suffix', { text: 'B', domain: 'desecrated' }),
      },
    })
    expect(rollable(RING)).toEqual(['desecrated.stat_1', 'desecrated.stat_2', 'explicit.stat_1'])
  })

  it('adds essences and bench crafts by item class', () => {
    const { rollable } = setup({
      texts: { 'explicit.stat_1': 'A', 'crafted.stat_2': 'B', 'explicit.stat_2': 'B', 'fractured.stat_2': 'B' },
      mods: {
        A: mod('prefix', { text: 'A', spawn_weights: [] }),
        B: mod('prefix', { text: 'B', domain: 'crafted' }),
      },
      essences: { E: { mods: { Ring: 'A' } } },
      bench: [{ item_classes: ['Ring'], actions: { add_explicit_mod: 'B' } }],
    })
    // A search for the explicit finds the crafted one, and a bench mod can be fractured
    expect(rollable(RING)).toEqual(['crafted.stat_2', 'explicit.stat_1', 'explicit.stat_2', 'fractured.stat_2'])
    expect(rollable(BOOTS)).toEqual([])
  })

  it('gives a PoE2 wand its granted skill', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'skill.mana_drain': 'Grants Skill: Level # Mana Drain',
        'skill.other': 'Grants Skill: Level # Other',
      },
      baseItems: { 'Metadata/Items/Gems/ManaDrain': { name: 'Mana Drain' } },
    })
    expect(rollable(base('Wand'))).toEqual([])
    expect(rollable(base('Wand', { skills_granted: ['Metadata/Items/Gems/ManaDrain'] }))).toEqual(['skill.mana_drain'])
  })

  it('puts PoE2 runes on the item classes they fit', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'rune.stat_1': '#% increased Damage',
        'rune.stat_2': 'Bonded: +# to Life',
        'rune.stat_3': '+# to Life',
      },
      augments: {
        Rune: {
          categories: {
            'Martial Weapon': {
              stat_text: ['5% increased Damage'],
              bonded_stat_text: ['+5 to Life'],
            },
          },
        },
      },
    })
    expect(rollable(base('Bow'))).toEqual(['rune.stat_1', 'rune.stat_2'])
    expect(rollable(base('TrapTool'))).toEqual(['rune.stat_1', 'rune.stat_2'])
    expect(rollable(base('Wand'))).toEqual([])
  })

  it('finds the lines of a PoE2 rune that the site words in another way', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'rune.stat_1': 'Targets can be affected by # of your Poisons at the same time',
        'rune.stat_2': 'Poisons you inflict deal Damage #% faster',
        'rune.stat_3': 'Bonded: Charms gain # charge per Second',
        'rune.stat_4': 'Bonded: Damage Blocked is Recouped as Mana',
      },
      augments: {
        Idol: {
          categories: {
            Bow: {
              stat_text: [
                'Targets can be affected by +1 of your Poisons at the same time',
                'Poisons you inflict deal Damage 10% slower',
              ],
              bonded_stat_text: [
                '[Charm|Charms] gain 0.25 charges per Second',
                '20% of damage [Block|Blocked] is [Recoup|Recouped] as Mana',
              ],
            },
          },
        },
      },
    })
    expect(rollable(base('Bow'))).toEqual(['rune.stat_1', 'rune.stat_2', 'rune.stat_3', 'rune.stat_4'])
  })

  it('adds the skills a PoE2 item class always has', () => {
    const { rollable } = setup({ game: 'poe2', texts: { 'skill.parry': 'Grants Skill: Level # Parry' } })
    expect(rollable(base('Buckler'))).toEqual(['skill.parry'])
    expect(rollable(base('Wand'))).toEqual([])
  })

  it('puts a Genesis Tree craft on the ring, amulet or belt that its dead weights name', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'crafted.stat_1': 'A' },
      mods: { GenesisTreeManaCrafted: mod('suffix', { text: 'A', spawn_weights: [{ tag: 'ring', weight: 0 }] }) },
    })
    expect(rollable(RING)).toEqual(['crafted.stat_1'])
    expect(rollable(base('Belt', { tags: ['belt', 'default'] }))).toEqual([])
  })

  it('puts a PoE2 essence mod on the item classes its essence names, and nowhere without one', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'crafted.stat_1': 'A', 'explicit.stat_1': 'A', 'crafted.stat_2': 'B' },
      mods: {
        EssenceMana1: mod('prefix', { text: 'A', spawn_weights: [] }),
        EssenceUnused1: mod('prefix', { text: 'B', spawn_weights: [] }),
      },
      essences: [{ mods: { Ring: ['EssenceMana1'] } }],
    })
    expect(rollable(RING)).toEqual(['crafted.stat_1', 'explicit.stat_1'])
    expect(rollable(BOOTS)).toEqual([])
  })

  it('lists an ordinary PoE2 mod as crafted only where an essence adds it', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'explicit.stat_1': '+# to Life',
        'crafted.stat_1': '+# to Life',
        'explicit.stat_2': '+# to Speed',
        'crafted.stat_2': '+# to Speed',
      },
      mods: {
        Life1: mod('prefix', { text: '+1 to Life' }),
        Life3: mod('prefix', { text: '+3 to Life' }),
        // No essence of today adds it, though the site lists it as crafted
        Speed1: mod('suffix', { text: '+1 to Speed' }),
      },
      essences: [{ mods: { Ring: ['Life3'] } }],
    })
    expect(rollable(RING)).toEqual(['crafted.stat_1', 'crafted.stat_2', 'explicit.stat_1', 'explicit.stat_2'])
    expect(rollable(BOOTS)).toEqual(['crafted.stat_2', 'explicit.stat_1', 'explicit.stat_2'])
  })

  it("puts the Sanguar's spell essence on staves and wands, not on sceptres", () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'crafted.stat_1': 'A' },
      mods: { EssenceVampireSpellsWithEmpoweredSpells1: mod('suffix', { text: 'A', spawn_weights: [] }) },
    })
    expect(rollable(base('Staff'))).toEqual(['crafted.stat_1'])
    expect(rollable(base('Wand'))).toEqual(['crafted.stat_1'])
    expect(rollable(base('Sceptre'))).toEqual([])
  })

  it('replaces the text an essence shows for a choice of mods by those mods', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'crafted.stat_1': 'S', 'crafted.stat_2': 'D', 'crafted.stat_3': 'I', 'crafted.stat_4': 'E' },
      mods: {
        EssenceDisplayAttributes1: mod('prefix', { text: 'S, D or I', spawn_weights: [] }),
        EssenceDisplayDefences1: mod('prefix', { text: 'E', spawn_weights: [] }),
        Strength1: mod('suffix', { text: 'S', spawn_weights: [] }),
        Dexterity1: mod('suffix', { text: 'D', spawn_weights: [] }),
        Intelligence1: mod('suffix', { text: 'I', spawn_weights: [] }),
        LocalIncreasedEnergyShieldPercent1: mod('prefix', {
          text: 'E',
          spawn_weights: [
            { tag: 'int_armour', weight: 1 },
            { tag: 'default', weight: 0 },
          ],
        }),
      },
      essences: [
        { mods: { Gloves: ['EssenceDisplayAttributes1'] } },
        { mods: { Boots: ['EssenceDisplayDefences1'], Helmet: ['EssenceDisplayDefences1'] } },
      ],
    })
    expect(rollable(base('Gloves'))).toEqual(['crafted.stat_1', 'crafted.stat_2', 'crafted.stat_3'])
    expect(rollable(BOOTS)).toEqual([])
    expect(rollable(base('Helmet', { tags: ['int_armour', 'default'] }))).toEqual(['crafted.stat_4'])
  })

  describe('liquid emotions', () => {
    const jewel = (name) => base('Jewel', { domain: 'misc', name })
    const crafted = (text) => mod('suffix', { text, domain: 'misc', spawn_weights: [] })
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        ...{ 'crafted.R': 'R', 'crafted.S': 'S', 'crafted.E': 'E', 'crafted.D': 'D' },
        ...{ 'crafted.O': 'O', 'crafted.TR': 'TR', 'crafted.TE': 'TE', 'crafted.U': 'U' },
      },
      mods: Object.fromEntries(['R', 'S', 'E', 'D', 'O', 'TR', 'TE', 'U'].map((text) => [text, crafted(text)])),
      emotions: [
        { radiusJewel: false, mods: { Ruby: ['R'], Sapphire: ['S'], Emerald: ['E'], Diamond: [] } },
        { radiusJewel: false, mods: { Ruby: ['O'], Diamond: ['D'] } },
        { radiusJewel: true, mods: { Ruby: ['TR'], Emerald: ['TE'], Diamond: [] } },
      ],
    })

    it('put their mod on the jewels they name', () => {
      expect(rollable(jewel('Ruby'))).toEqual(['crafted.O', 'crafted.R'])
      expect(rollable(jewel('Time-Lost Ruby'))).toEqual(['crafted.TR'])
    })

    it('give a Diamond the mod of any colour, unless they name one for it', () => {
      expect(rollable(jewel('Diamond'))).toEqual(['crafted.D', 'crafted.E', 'crafted.R', 'crafted.S'])
      expect(rollable(jewel('Time-Lost Diamond'))).toEqual(['crafted.TE', 'crafted.TR'])
    })
  })

  it('keeps a PoE2 jewel mod that no longer rolls on jewels, but not as crafted', () => {
    const weights = (...tags) => ({ domain: 'misc', spawn_weights: tags.map((tag) => ({ tag, weight: 0 })) })
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'explicit.stat_1': 'A', 'crafted.stat_1': 'A' },
      mods: { JewelBowSpeed: mod('suffix', { text: 'A', ...weights('dexjewel', 'default') }) },
    })
    const jewel = (tag) => base('Jewel', { domain: 'misc', tags: ['jewel', tag, 'default'] })
    expect(rollable(jewel('dexjewel'))).toEqual(['explicit.stat_1'])
    expect(rollable(base('Ring'))).toEqual([])
  })

  it('puts an alloy mod on the item classes of the table, and nowhere when it is not in it', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'crafted.stat_1': 'A', 'crafted.stat_2': 'B' },
      mods: {
        AlloySpiritOnBoots1: mod('suffix', { text: 'A', spawn_weights: [] }),
        AlloyFlaskChargesPerSecond1: mod('suffix', { text: 'B', spawn_weights: [] }),
      },
    })
    expect(rollable(BOOTS)).toEqual(['crafted.stat_1'])
    expect(rollable(RING)).toEqual([])
  })

  it('trusts the spawn weights over the local stats', () => {
    const { rollable } = setup({
      texts: { 'explicit.stat_1': 'A' },
      mods: { A: mod('prefix', { text: 'A', stats: [{ id: 'local_energy_shield' }] }) },
    })
    expect(rollable(BOOTS)).toEqual(['explicit.stat_1'])
  })

  it('keeps a vestigial implicit in the item class of the unique it copies', () => {
    const { rollable } = setup({
      texts: { 'implicit.stat_1': 'A' },
      // The unique names the slot, so a local stat needs no matching defence
      mods: { DivergentCold: mod('unique', { text: 'A', stats: [{ id: 'local_energy_shield' }], spawn_weights: [] }) },
      baseItems: { B: { name: 'Iron Hat', item_class: 'Helmet' } },
      uniques: [{ name: 'U', bases: ['Iron Hat'], lines: ['Cold'] }],
    })
    expect(rollable(base('Helmet'))).toEqual(['implicit.stat_1'])
    expect(rollable(BOOTS)).toEqual([])
  })

  it('gives a viscera only its own implicits', () => {
    const CRAB = base('Viscera', { visual_identity: { id: 'VisceraCrab' } })
    const { rollable } = setup({
      texts: { 'implicit.stat_1': 'A', 'implicit.stat_2': 'B' },
      mods: { VisceraModCrabLow: mod('unique', { text: 'A' }), VisceraModBearLow: mod('unique', { text: 'B' }) },
      baseItems: { CRAB },
    })
    expect(rollable(CRAB)).toEqual(['implicit.stat_1'])
  })

  it('knows a viscera by its art, whatever ends the id, and gives it the mods of its uber boss', () => {
    const viscera = (id) => base('Viscera', { name: id, visual_identity: { id } })
    const [CRAB, KING] = [viscera('VisceraCrab__'), viscera('VisceraCrabKing')]
    const own = (text) => mod('unique', { text, spawn_weights: [] })
    const { rollable } = setup({
      texts: { 'implicit.A': 'A', 'implicit.C': 'C', 'implicit.D': 'D' },
      mods: {
        VisceraModCrab1: own('A'),
        VisceraModCrabUber: own('C'),
        VisceraModCrabKingLow: own('D'),
      },
      baseItems: { CRAB, KING },
    })
    expect(rollable(CRAB)).toEqual(['implicit.A', 'implicit.C'])
    expect(rollable(KING)).toEqual(['implicit.D'])
  })

  it("gives Coven Queen's Crown four queen mods with stats of its own, which the regular parts don't have", () => {
    const viscera = (id) => base('Viscera', { name: id, visual_identity: { id } })
    const [CROWN, RHYS, QUEEN] = ['VisceraCovenQueen_', 'VisceraRhys', 'VisceraBoneQueen__'].map(viscera)
    const own = (text) => mod('unique', { text, spawn_weights: [] })
    const { rollable } = setup({
      texts: {
        'implicit.stat_1450081919': 'Undead',
        'implicit.stat_2844915624': 'Undead',
        'implicit.stat_586568910': 'Corpses',
      },
      mods: {
        VisceraModRhysLow: own('Undead'),
        VisceraModRhysQueen: own('Undead'),
        VisceraModBoneQueenLow: own('Corpses'),
      },
      baseItems: { CROWN, RHYS, QUEEN },
    })
    expect(rollable(CROWN)).toEqual(['implicit.stat_1450081919'])
    expect(rollable(RHYS)).toEqual(['implicit.stat_2844915624'])
    expect(rollable(QUEEN)).toEqual(['implicit.stat_586568910'])
  })

  it('lists the veiled mods on what the syndicate can unveil', () => {
    const { rollable } = setup({ texts: { 'veiled.mod_1': 'of the Veil' } })
    expect(rollable(RING)).toEqual(['veiled.mod_1'])
    expect(rollable(base('LifeFlask', { domain: 'flask' }))).toEqual(['veiled.mod_1'])
    expect(rollable(base('Map', { domain: 'area' }))).toEqual([])
  })

  it('leaves crucible and scourge out', () => {
    const { rollable } = setup({
      texts: {
        'crucible.mod_1': 'A',
        'scourge.stat_2': 'B',
        'enchant.stat_3': 'C',
        'explicit.stat_4': 'D',
      },
      mods: {
        A: mod('crucible_tree', { text: 'A' }),
        B: mod('scourge_benefit', { text: 'B' }),
        Labyrinth: mod('enchantment', { text: 'C' }),
        D: mod('prefix', { text: 'D' }),
      },
    })
    expect(rollable(RING)).toEqual(['explicit.stat_4'])
  })

  it('limits a small cluster jewel enchant to small cluster jewels', () => {
    const passive = (tag, ...stat_text) => ({ tag, stat_text })
    const { rollable } = setup({
      texts: {
        'enchant.stat_9|1': 'Added Small Passive Skills grant: 4% increased maximum Life',
        'enchant.stat_9|2':
          'Added Small Passive Skills grant: Axe Damage\nAdded Small Passive Skills grant: Sword Damage',
        'explicit.stat_1': '1 Added Passive Skill is Fettle',
      },
      mods: {
        N: mod('prefix', {
          domain: 'affliction_jewel',
          text: '1 Added Passive Skill is Fettle',
          spawn_weights: [
            { tag: 'affliction_life', weight: 1 },
            { tag: 'default', weight: 0 },
          ],
        }),
      },
      clusterJewels: {
        S: {
          name: 'Small Cluster Jewel',
          passive_skills: [passive('affliction_life', '4% increased maximum Life')],
        },
        L: {
          name: 'Large Cluster Jewel',
          passive_skills: [passive('affliction_axe', 'Sword Damage', 'Axe Damage')],
        },
      },
    })
    expect(rollable(SMALL_CLUSTER)).toEqual(['enchant.stat_9|1', 'explicit.stat_1'])
    expect(rollable(LARGE_CLUSTER)).toEqual(['enchant.stat_9|2'])
    expect(rollable(JEWEL)).toEqual([])
  })

  it('puts influence and delirium on maps, and graft skills on grafts', () => {
    const { rollable } = setup({
      texts: {
        'implicit.stat_1|1': 'Area is influenced by The Shaper',
        'implicit.stat_2|4': 'Map is occupied by The Purifier',
        'enchant.delirium_reward_maps': 'Delirium Reward Type: Map Items',
        'implicit.graft|1': 'Uses level # Falling Crystals',
      },
    })
    expect(rollable(base('MapKey', { domain: 'area' }))).toEqual([
      'enchant.delirium_reward_maps',
      'implicit.stat_1|1',
      'implicit.stat_2|4',
    ])
    expect(rollable(base('RemovedItem', { domain: 'brequel_graft' }))).toEqual(['implicit.graft|1'])
    expect(rollable(RING)).toEqual([])
  })

  it('puts Harvest quality enchantments on weapons or body armours', () => {
    const { rollable } = setup({
      texts: { 'enchant.stat_1': 'A', 'enchant.stat_2': 'B' },
      mods: {
        HarvestAlternateWeaponQualityA: mod('unique', { text: 'A', spawn_weights: [] }),
        HarvestAlternateArmourQualityB: mod('unique', { text: 'B', spawn_weights: [] }),
      },
    })
    expect(rollable(base('Bow'))).toEqual(['enchant.stat_1'])
    expect(rollable(base('Body Armour'))).toEqual(['enchant.stat_2'])
    expect(rollable(BOOTS)).toEqual([])
  })

  it('puts a PoE2 forgemark on the items its text names', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'explicit.forgemarked|1': 'Forgemark (Weapons)',
        'explicit.forgemarked|4': 'Forgemark (Armour)',
        'explicit.forgemarked|10': 'Forgemark (Jewel)',
        'explicit.forgemarked|11': 'Bloodmarked by Komaki',
      },
    })
    expect(rollable(base('Bow'))).toEqual(['explicit.forgemarked|1', 'explicit.forgemarked|11'])
    expect(rollable(BOOTS)).toEqual(['explicit.forgemarked|11', 'explicit.forgemarked|4'])
    expect(rollable(base('Jewel', { domain: 'misc' }))).toEqual(['explicit.forgemarked|10', 'explicit.forgemarked|11'])
  })

  it('puts what an anointed Putrid Seed grows on its base only', () => {
    const { rollable, unique } = setup({
      texts: {
        'enchant.stat_3599615742|1006': '1 added passive skill is Potency of Will',
        'explicit.stat_1': 'Grows four random Passive Skills when Anointed',
      },
    })
    const CORE = { ...JEWEL, name: 'Mycelium Core' }
    const seed = { name: 'Putrid Seed', bases: ['Mycelium Core'], lines: ['Grows four random Passive Skills when Anointed'] }
    expect(rollable(CORE)).toEqual(['enchant.stat_3599615742|1006'])
    expect(unique(seed, CORE)).toEqual(['enchant.stat_3599615742|1006', 'explicit.stat_1'])
    expect(rollable(JEWEL)).toEqual([])
    // Its notables are those of the passive tree. The ones of cluster jewels have stats of their own.
    expect(rollable(LARGE_CLUSTER)).toEqual([])
  })

  it('puts anointed notables on amulets only', () => {
    const { rollable } = setup({
      texts: { 'enchant.stat_9|1': 'Allocates Instinct' },
    })
    expect(rollable(base('Amulet'))).toEqual(['enchant.stat_9|1'])
    expect(rollable(RING)).toEqual([])
  })

  it('keeps only the option a mod names', () => {
    const { rollable } = setup({
      texts: {
        'explicit.stat_9|1': 'Legacy of Ruby',
        'explicit.stat_9|2': 'Legacy of Jade',
      },
      translations: [{ ids: ['s'], trade_stats: [{ id: 'explicit.stat_9' }] }],
      mods: {
        A: mod('prefix', { text: 'Legacy of Jade', stats: [{ id: 's' }] }),
      },
    })
    expect(rollable(RING)).toEqual(['explicit.stat_9|2'])
  })
})

describe('pseudos', () => {
  const texts = {
    'explicit.stat_1': '+# to Strength',
    'explicit.stat_2': '+# to maximum Mana',
    'pseudo.pseudo_total_life': '+# total maximum Life',
    'pseudo.pseudo_total_mana': '+# total maximum Mana',
  }

  it('shows Total Life when only Strength can roll, and not when neither can', () => {
    expect(
      setup({
        texts,
        mods: { A: mod('suffix', { text: '+5 to Strength' }) },
      }).rollable(RING),
    ).toEqual(['explicit.stat_1', 'pseudo.pseudo_total_life'])
    expect(
      setup({
        texts,
        mods: { A: mod('prefix', { text: '+5 to maximum Mana' }) },
      }).rollable(RING),
    ).toEqual(['explicit.stat_2', 'pseudo.pseudo_total_mana'])
  })

  it('shows a category pseudo on its own category', () => {
    const { rollable } = setup({
      texts: {
        'pseudo.pseudo_number_of_empty_affix_mods': '# Empty Modifiers',
        'pseudo.pseudo_logbook_area_bluffs': 'Has Logbook Area: Bluffs',
        'pseudo.pseudo_temple_apex': 'Has Room: Apex of Atzoatl',
      },
    })
    expect(rollable(RING)).toEqual(['pseudo.pseudo_number_of_empty_affix_mods'])
    expect(rollable(base('ExpeditionLogbook'))).toContain('pseudo.pseudo_logbook_area_bluffs')
    expect(rollable(base('MiscMapItem', { name: 'Chronicle of Atzoatl' }))).toEqual(['pseudo.pseudo_temple_apex'])
  })
})

describe('uniqueIds', () => {
  const texts = {
    'explicit.stat_1': 'Own mod',
    'implicit.stat_1': 'Own mod',
    'explicit.stat_2': '#% increased Own Text',
    'explicit.stat_3': 'Base prefix',
    'crafted.stat_3': 'Base prefix',
    'explicit.stat_4': 'Foulborn mod',
    'implicit.stat_5': 'Base implicit',
    'implicit.stat_6': 'Corruption',
    'enchant.stat_7': 'Enchant',
  }
  const mods = {
    Own: mod('unique', { text: 'Own mod', spawn_weights: [] }),
    Prefix: mod('prefix', { text: 'Base prefix' }),
    Implicit: mod('unique', { text: 'Base implicit', spawn_weights: [] }),
    Corrupted: mod('corrupted', { text: 'Corruption' }),
    Enchant: mod('flask_enchantment_enkindling', { text: 'Enchant' }),
  }

  it('gives a unique its own mods, corruptions and enchants, but no prefixes', () => {
    const { unique } = setup({
      texts,
      mods,
      bench: [{ item_classes: ['Ring'], actions: { add_explicit_mod: 'Prefix' } }],
      foulborn: new Map([['Test Ring', ['Foulborn mod']]]),
    })
    const on = { ...RING, implicits: ['Implicit'] }
    expect(
      unique(
        {
          name: 'Test Ring',
          bases: ['Ring'],
          lines: ['Own', '10% reduced Own Text'],
        },
        on,
      ),
    ).toEqual([
      'enchant.stat_7',
      'explicit.stat_1',
      'explicit.stat_2',
      'explicit.stat_4',
      'implicit.stat_1',
      'implicit.stat_5',
      'implicit.stat_6',
    ])
  })

  it('reads a Foulborn line by the mod that has it, where the site words it in another way', () => {
    const { unique } = setup({
      texts: { 'explicit.stat_1': 'Rage Loss starts 1 second later' },
      translations: [{ ids: ['rage'], trade_stats: [{ id: 'explicit.stat_1' }] }],
      mods: {
        MutatedUniqueRing1Rage: mod('unique', { text: 'Rage Loss\nstarts 2 seconds later', stats: [{ id: 'rage' }] }),
      },
      foulborn: new Map([['U', ['Rage Loss starts 2 seconds later']]]),
    })
    expect(unique({ name: 'U', bases: ['Ring'], lines: [] }, RING)).toEqual(['explicit.stat_1'])
  })

  it('gives a second site id of the same mod to what has the first', () => {
    const { unique } = setup({
      texts: {
        'explicit.stat_3486646279': 'Grants level # Affliction',
        'explicit.effect_459241192': 'Grants Level # of it',
      },
    })
    const ring = { name: 'U', bases: ['Ring'], lines: ['Grants level 20 Affliction'] }
    expect(unique(ring, RING)).toEqual(['explicit.effect_459241192', 'explicit.stat_3486646279'])
  })

  it('files the extra Strongbox of a PoE2 tablet under its second id too', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: {
        'explicit.stat_3040603554': 'Map contains an additional Strongbox',
        'explicit.stat_3240183538': 'Map contains # additional Strongboxes',
      },
      mods: {
        TowerAdditionalStrongbox1: mod('prefix', { text: 'Map contains an additional Strongbox', domain: 'tablet' }),
      },
    })
    expect(rollable(base('TowerAugmentation', { domain: 'tablet' }))).toEqual([
      'explicit.stat_3040603554',
      'explicit.stat_3240183538',
    ])
  })

  it('puts a tablet mod that no longer rolls on the type it names, and one that names none on all', () => {
    const breach = tablet('Breach Tablet', 'breach')
    const abyss = tablet('Abyss Tablet', 'abyss')
    const gone = (text, byTag) => mod('suffix', { text, domain: 'tablet', spawn_weights: weights(byTag) })
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: { TowerPerChasm: gone('A', { tower_augment_abyss: 0 }), TowerRareModChance: gone('B', {}) },
      baseItems: { B: breach, A: abyss },
    })
    expect(rollable(abyss)).toEqual(['explicit.A', 'explicit.B'])
    expect(rollable(breach)).toEqual(['explicit.B'])
  })

  it('puts the tablet stats that no mod has on the type they name, and all of them on waystones', () => {
    const texts = {
      'explicit.A': 'Breaches expand to at least # metre in radius',
      'explicit.B': 'Delirious Monsters Killed in Area provide #% increased Reward Progress',
      'explicit.C': 'Map Boss has +#% chance to drop a Waystone of the current tier or higher',
      'explicit.D': 'Area has #% chance to contain a Shrine',
    }
    const { rollable } = setup({ game: 'poe2', texts })
    expect(rollable(tablet('Breach Tablet', 'breach'))).toEqual(['explicit.A', 'explicit.D'])
    expect(rollable(tablet('Delirium Tablet', 'delirium'))).toEqual(['explicit.B', 'explicit.D'])
    expect(rollable(tablet('Overseer Tablet', 'map_boss'))).toEqual(['explicit.C', 'explicit.D'])
    expect(rollable(tablet('Ritual Tablet', 'ritual'))).toEqual(['explicit.D'])
    expect(rollable(base('Map', { domain: 'area' }))).toEqual(Object.keys(texts))
  })

  it('gives every PoE2 belt the Charm Slot implicit, though its data does not have it', () => {
    const { rollable } = setup({
      game: 'poe2',
      texts: { 'implicit.stat_1416292992': 'Has # Charm Slot', 'explicit.stat_1416292992': 'Has # Charm Slot' },
    })
    expect(rollable(base('Belt'))).toEqual(['implicit.stat_1416292992'])
    expect(rollable(RING)).toEqual([])
  })

  describe('the implicits of a unique', () => {
    const sections = (key) => ({ [`explicit.${key}`]: key, [`implicit.${key}`]: key })
    const { unique } = setup({
      texts: { ...sections('A'), ...sections('B'), ...sections('Worded') },
      mods: {
        BeltImplicitA1: mod('unique', { text: 'A', spawn_weights: [] }),
        UniqueA1: mod('unique', { text: 'A', spawn_weights: [] }),
        UniqueB1: mod('unique', { text: 'B', spawn_weights: [] }),
      },
    })
    const ids = (lines, implicits) => unique({ name: 'U', bases: ['Ring'], lines, implicits }, RING)

    it('are no explicits', () => {
      expect(ids(['BeltImplicitA1', 'UniqueB1'], ['BeltImplicitA1'])).toEqual(['explicit.B', 'implicit.A', 'implicit.B'])
      expect(ids(['Worded', 'UniqueB1'], ['Worded'])).toEqual(['explicit.B', 'implicit.B', 'implicit.Worded'])
    })

    it('leave the explicit of the same stat', () => {
      expect(ids(['BeltImplicitA1', 'UniqueA1'], ['BeltImplicitA1'])).toEqual(['explicit.A', 'implicit.A'])
    })

    it("stay both when the mod is a unique's own, as the source may have counted wrong", () => {
      expect(ids(['UniqueA1'], ['UniqueA1'])).toEqual(['explicit.A', 'implicit.A'])
    })
  })

  it('gives a PoE2 unique the cultivated mods of its own row only', () => {
    const { unique, rollable } = setup({
      game: 'poe2',
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        Own: mod('unique', { text: 'A', spawn_weights: [] }),
        UniqueMutatedVaalLife: mod('unique', { text: 'B', spawn_weights: [] }),
      },
      cultivated: { Vaal: ['UniqueMutatedVaalLife'] },
    })
    const named = (name) => unique({ name, bases: ['Ring'], lines: ['Own'] }, RING)
    expect(named('Vaal')).toEqual(['explicit.A', 'explicit.B'])
    expect(named('Other')).toEqual(['explicit.A'])
    expect(rollable(RING)).toEqual([])
  })

  it('gives a unique the older wording of its mod', () => {
    const { unique } = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'Gain Unholy Might for 2 seconds on Critical Strike' },
      mods: { Own: mod('unique', { text: 'A', spawn_weights: [] }) },
    })
    const ids = (name) => unique({ name, bases: ['Ring'], lines: ['Own'] }, RING)
    expect(ids("Death's Hand")).toEqual(['explicit.A', 'explicit.B'])
    expect(ids('Other')).toEqual(['explicit.A'])
  })

  it('finds a PoE2 unique skill that has no text', () => {
    const { unique } = setup({
      game: 'poe2',
      texts: { 'skill.fire': 'Grants Skill: Level # Fire' },
      mods: { S: mod('unique', { grants_skill_gems: ['Gems/Fire'] }) },
      baseItems: { 'Gems/Fire': { name: 'Fire' } },
    })
    expect(unique({ name: 'U', bases: ['Ring'], lines: ['S'] }, RING)).toEqual(['skill.fire'])
  })

  it('gives a generated unique the stats its text rule names', () => {
    const { unique } = setup({
      texts: {
        'explicit.stat_1|1': 'Allocates A if you have the matching modifier on Forbidden Flesh',
        'explicit.stat_2|1': 'Allocates A if you have the matching modifier on Forbidden Flame',
      },
    })
    expect(unique({ name: 'Forbidden Flame', bases: ['Crimson Jewel'], lines: [] }, JEWEL)).toEqual([
      'explicit.stat_1|1',
    ])
    expect(unique({ name: 'Forbidden Flesh', bases: ['Cobalt Jewel'], lines: [] }, JEWEL)).toEqual([
      'explicit.stat_2|1',
    ])
  })

  it("gives a Foulborn Dream the lucky hits of its Nightmare, and not the Nightmare's other mod", () => {
    const lucky = (element, after) => `${element} Damage with Hits is Lucky if you've ${after} Recently`
    const conversion = 'Passives in Radius also grant Cold Damage Converted to Chaos Damage'
    const cold = lucky('Cold', 'Suppressed Spell Damage')
    const { unique } = setup({
      texts: {
        'explicit.stat_3601177816': lucky('Fire', 'Blocked an Attack'),
        'explicit.stat_3810337989': cold,
        'explicit.stat_1327356547': lucky('Lightning', 'Blocked Spell Damage'),
        'explicit.stat_1': conversion,
        'explicit.stat_2': '#% increased Movement Speed per Frenzy Charge',
      },
      foulborn: new Map([
        ['The Green Dream', ['1% increased Movement Speed per Frenzy Charge']],
        ['The Green Nightmare', [cold, conversion]],
      ]),
    })
    const ids = (name) => unique({ name, bases: ['Jewel'], lines: [] }, JEWEL)
    expect(ids('The Red Dream')).toEqual(['explicit.stat_3601177816'])
    expect(ids('The Green Dream')).toEqual(['explicit.stat_2', 'explicit.stat_3810337989'])
    expect(ids('The Blue Dream')).toEqual(['explicit.stat_1327356547'])
    expect(ids('The Green Nightmare')).toEqual(['explicit.stat_1', 'explicit.stat_3810337989'])
  })

  it('gives Megalomaniac the two mods it always has, next to its notables', () => {
    const own = (text) => mod('unique', { text, domain: 'affliction_jewel', spawn_weights: [] })
    const { unique } = setup({
      texts: {
        'explicit.stat_3086156145': 'Adds # Passive Skills',
        'explicit.stat_2557943734': 'Added Small Passive Skills grant Nothing',
        'explicit.stat_1': '1 Added Passive Skill is Fettle',
      },
      mods: {
        JewelExpansionPassiveNodesUnique__1: own('Adds 4 Passive Skills'),
        LocalAfflictionJewelDisplaySmallNodesGrantNothingUnique_1: own('Added Small Passive Skills grant Nothing'),
      },
    })
    const megalomaniac = generatedUniques('poe1').find(({ name }) => name === 'Megalomaniac')
    expect(unique(megalomaniac, SMALL_CLUSTER)).toEqual([
      'explicit.stat_1',
      'explicit.stat_2557943734',
      'explicit.stat_3086156145',
    ])
  })

  it('matches older wording, and gives an anointable unique the notables', () => {
    const { unique } = setup({
      texts: {
        'explicit.stat_1': '#% increased Mine Throwing Speed',
        'implicit.stat_2': 'Can be Anointed',
        'enchant.stat_3|1': 'Allocates Instinct',
      },
    })
    const lines = ['10% increased Mine Laying Speed', 'This item can be anointed by Cassia']
    expect(unique({ name: 'U', bases: ['Boots'], lines }, BOOTS)).toEqual([
      'enchant.stat_3|1',
      'explicit.stat_1',
      'implicit.stat_2',
    ])
  })

  it('gives runes of the slots a belt counts as', () => {
    const { unique } = setup({
      game: 'poe2',
      texts: { 'explicit.stat_1': 'Own', 'rune.stat_2': 'Helmet rune', 'rune.stat_3': 'Boots rune' },
      mods: { LocalItemBenefitSocketableAsIfHelmetUnique__1: mod('unique', { text: 'Own' }) },
      augments: {
        R: { categories: { Helmet: { stat_text: ['Helmet rune'] }, Boots: { stat_text: ['Boots rune'] } } },
      },
    })
    const lines = ['LocalItemBenefitSocketableAsIfHelmetUnique__1']
    expect(unique({ name: 'U', bases: ['Belt'], lines }, base('Belt'))).toEqual(['explicit.stat_1', 'rune.stat_2'])
  })

  it('adds the random mods of a unique that has a pool', () => {
    const { unique } = setup({
      texts: { 'explicit.stat_1': 'Own', 'explicit.stat_2': 'Eaten' },
      mods: { Own: mod('unique', { text: 'Own' }), HungryLoopEaten: mod('unique', { text: 'Eaten' }) },
    })
    const loop = { name: 'The Hungry Loop', bases: ['Ring'], lines: ['Own'] }
    expect(unique(loop, RING)).toEqual(['explicit.stat_1', 'explicit.stat_2'])
  })

  it('still lists what the base gives a unique without mods of its own', () => {
    expect(setup({ texts, mods }).unique({ name: 'Tabula Rasa', bases: ['Simple Robe'], lines: [] }, RING)).toEqual([
      'enchant.stat_7',
      'implicit.stat_6',
    ])
  })

  it("adds Watcher's Eye's cold damage line, which the game data words differently", () => {
    const { unique } = setup({
      texts: {
        'explicit.stat_1': '#% increased maximum Life',
        'explicit.stat_2': '+#% to Cold Damage over Time Multiplier while affected by Malevolence',
      },
    })
    const eye = { name: "Watcher's Eye", bases: ['Prismatic Jewel'], lines: ['(4-6)% increased maximum Life'] }
    expect(unique(eye, JEWEL)).toEqual(['explicit.stat_1', 'explicit.stat_2'])
  })

  it('gives the PoE2 uniques with a named pool the mods of that pool', () => {
    const own = (text, fields) => mod('unique', { text, spawn_weights: [], ...fields })
    const { unique } = setup({
      game: 'poe2',
      texts: {
        'desecrated.stat_1': 'Heart',
        'explicit.stat_1': 'Heart',
        'explicit.stat_2': 'Passage',
        'explicit.stat_3': 'Left out',
        'explicit.stat_4': 'Lore',
        'explicit.stat_5|7': 'Passives in Radius of Conduit can be Allocated\nwithout being connected to your tree',
      },
      mods: {
        UniqueHeartPrefixA: own('Heart', { domain: 'desecrated' }),
        PassageUniqueUlamanA: own('Passage'),
        PassageUniqueAmanamuReducedMovementPenalty: own('Left out'),
        UniqueLoreweaveA1: own('Lore'),
      },
    })
    const ids = (name) => unique({ name, bases: ['X'], lines: [] }, base('Jewel', { domain: 'misc' }))
    expect(ids('Heart of the Well')).toEqual(['desecrated.stat_1', 'explicit.stat_1'])
    expect(ids('Grip of Kulemak')).toEqual(['explicit.stat_2'])
    expect(ids('Loreweave')).toEqual(['explicit.stat_4'])
    expect(ids('From Nothing')).toEqual(['explicit.stat_5|7'])
  })

  it('has nothing for a unique with mods the data does not list', () => {
    const { unique } = setup({ texts, mods })
    expect(unique({ name: 'Bound by Destiny', bases: ['Prismatic Jewel'], lines: [] }, RING)).toEqual([])
    expect(unique({ name: 'Paradoxica', bases: ['Vaal Rapier'], lines: ['Own'] }, RING)).toEqual([])
  })
})
