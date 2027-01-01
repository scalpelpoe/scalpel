import { describe, expect, it } from 'vitest'
import { looseUniqueIds } from './loose-uniques.mjs'
import { packPools } from './pack.mjs'
import { base, mod, setup, tablet, weights } from './test-setup.mjs'

const own = (text, domain, spawnWeights = {}, fields = {}) =>
  mod('unique', { text, domain, spawn_weights: weights(spawnWeights), ...fields })

const loose = (item, { sources, index }) => {
  const { rollable, ofUniques, spare } = looseUniqueIds(item, sources, index)
  return {
    rollable: [...rollable],
    ofUniques: [...ofUniques],
    spare: { rollable: [...spare.rollable], ofUniques: [...spare.ofUniques] },
  }
}
const NOTHING = { rollable: [], ofUniques: [], spare: { rollable: [], ofUniques: [] } }

describe('looseUniqueIds', () => {
  const poe1 = setup({
    texts: {
      ...{ 'explicit.A': 'A', 'enchant.E': 'E', 'explicit.B': 'B', 'explicit.C': 'C', 'explicit.D': 'D' },
      'explicit.F': 'F',
    },
    mods: {
      MapUnique1: own('A', 'area'),
      MapOdd: own('E', 'area', { default: 1 }),
      MapNamed: own('F', 'area', { top_tier: 1 }),
      MapUnique2: own('B', 'area'),
      MapRare: mod('prefix', { text: 'C', domain: 'area' }),
      RingUnique1: own('D', 'item'),
    },
    uniques: [{ name: 'The Known Map', bases: ['Map'], lines: ['MapUnique2'] }],
    baseItems: { M: base('Map', { name: 'Map', domain: 'area' }) },
  })

  it('gives maps the unique map mods that no known unique has, and keeps the ones that say less apart', () => {
    expect(loose(base('Map', { domain: 'area' }), poe1)).toEqual({
      rollable: [],
      ofUniques: ['explicit.A'],
      spare: { rollable: ['enchant.E', 'explicit.F'], ofUniques: [] },
    })
  })

  it('takes the weights of a mod for the bases they name', () => {
    const map = base('Map', { domain: 'area', tags: ['top_tier', 'default'] })
    expect(loose(map, poe1)).toMatchObject({ rollable: ['explicit.F'], spare: { rollable: ['enchant.E'] } })
  })

  it.each([
    ['poe1', 'templar_relic'],
    ['poe2', 'sanctum_relic'],
  ])('gives relics the unique mods that the site has in its sanctum section: %s %s', (game, domain) => {
    const made = setup({
      game,
      texts: { 'sanctum.A': 'A', 'sanctum.B': 'B' },
      mods: { SanctumUniqueRelicA: own('A', domain), RingUniqueB: own('B', 'item') },
    })
    expect(loose(base('Relic', { domain }), made)).toEqual({ ...NOTHING, ofUniques: ['sanctum.A'] })
    expect(loose(base('Ring'), made)).toEqual(NOTHING)
  })

  it('reads the kind of item off some ids', () => {
    const poe2 = setup({
      game: 'poe2',
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        UniqueBiomeTabletGrass: own('A', 'item'),
        UniqueTabletCircle1: own('B', 'item', {}, { stats: [{ id: 'map_num_extra_stone_circles' }] }),
      },
    })
    expect(loose(base('TowerAugmentation', { domain: 'tablet' }), poe2).ofUniques).toEqual(['explicit.A', 'explicit.B'])
    expect(loose(base('Ring'), poe2)).toEqual(NOTHING)
    expect(loose(base('Map', { domain: 'area' }), poe2)).toEqual(NOTHING)
  })

  describe('on the types of tablets', () => {
    const breach = tablet('Breach Tablet', 'breach', { implicits: ['AddBreach'] })
    const overseer = tablet('Overseer Tablet', 'map_boss')
    const noWeight = (tag) => ({ [tag]: 0 })
    const made = setup({
      game: 'poe2',
      texts: {
        ...{ 'explicit.A': 'A', 'explicit.B': 'B', 'explicit.C': 'C', 'explicit.D': 'D' },
        'implicit.I': 'Adds a Breach',
      },
      mods: {
        AddBreach: own('Adds a Breach', 'tablet'),
        // The implicit of a unique, whose id doesn't name the type
        UniqueTabletHuntImplicit: own('Adds a Breach', 'tablet'),
        UniqueBreachWaves: own('A', 'tablet'),
        UniqueMapBossHunted: own('B', 'tablet'),
        UniqueTabletSanguar: own('C', 'tablet'),
        // Nothing rolls it any more, and only its weight of 0 says what it was for
        TowerSpeed: own('D', 'tablet', noWeight('tower_augment_breach')),
      },
      baseItems: { B: breach, O: overseer },
    })

    it('puts a mod that names a type on that type only, and one that names none on all', () => {
      expect(loose(breach, made).ofUniques.filter((id) => /^explicit/.test(id))).toEqual(['explicit.A', 'explicit.C'])
      expect(loose(overseer, made).ofUniques.filter((id) => /^explicit/.test(id))).toEqual(['explicit.B', 'explicit.C'])
    })

    it('takes the type from the weights too', () => {
      expect(loose(breach, made).spare.rollable).toContain('explicit.D')
      expect(loose(overseer, made).spare.rollable).not.toContain('explicit.D')
    })

    it('has no implicit of another type', () => {
      const implicits = (item) => {
        const { ofUniques, spare } = loose(item, made)
        return new Set([...ofUniques, ...spare.rollable].filter((id) => /^implicit/.test(id)))
      }
      expect(implicits(breach)).toEqual(new Set(['implicit.I']))
      expect(implicits(overseer)).toEqual(new Set())
    })
  })

  it('puts a mod with the game stat of a map on maps, though it says it is for gear', () => {
    const stats = [{ id: 'map_cowards_trial_extra_zombies' }]
    const waves = setup({ texts: { 'explicit.A': 'A' }, mods: { ExtraZombies: own('A', 'item', {}, { stats }) } })
    expect(loose(base('Map', { domain: 'area' }), waves).spare.rollable).toEqual(['explicit.A'])
    expect(loose(base('Ring'), waves)).toEqual(NOTHING)
  })

  it('gives gear and jewels only the mods whose ids name the item', () => {
    const gear = setup({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B', 'explicit.C': 'C', 'explicit.D': 'D', 'explicit.E': 'E' },
      mods: {
        LeechUniqueRing19: own('A', 'item'),
        LostUnique1: own('B', 'item'),
        SwordBonus1: own('C', 'item'),
        JewelExpansionPassives: own('D', 'affliction_jewel'),
        LostJewel1: own('E', 'jewel'),
      },
    })
    expect(loose(base('Ring'), gear)).toEqual({ ...NOTHING, spare: { rollable: [], ofUniques: ['explicit.A'] } })
    expect(loose(base('Two Hand Sword'), gear)).toEqual(NOTHING)
    expect(loose(base('Jewel', { domain: 'jewel' }), gear)).toEqual(NOTHING)
    const cluster = base('Jewel', { domain: 'affliction_jewel' })
    expect(loose(cluster, gear)).toEqual({ ...NOTHING, spare: { rollable: ['explicit.D'], ofUniques: [] } })
  })

  it('leaves out the mods that have a place or belong to no item', () => {
    const gear = setup({
      texts: { 'explicit.C': 'C', 'explicit.D': 'D' },
      mods: {
        UniqueWatchstoneUniqueRing1: own('C', 'item'),
        PlacedUniqueRing1: mod('eater_of_worlds_implicit', { text: 'D', spawn_weights: weights({ ring: 1 }) }),
      },
      baseItems: { R: base('Ring', { tags: ['ring', 'default'] }) },
    })
    expect(loose(base('Ring'), gear)).toEqual(NOTHING)
  })

  it('takes no corruption for the mod of a unique, though the data gives it that type', () => {
    const byWeight = { wand: 1 }
    const gear = setup({
      texts: { 'explicit.A': 'A', 'implicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        LifeLeechCorrupted_: own('A', 'item', byWeight),
        WandBonus: own('B', 'item', byWeight),
      },
    })
    expect(loose(base('Wand', { tags: ['wand', 'default'] }), gear)).toEqual({ ...NOTHING, rollable: ['explicit.B'] })
  })

  it('leaves out logbooks', () => {
    expect(loose(base('ExpeditionLogbook', { domain: 'area' }), poe1)).toEqual(NOTHING)
  })
})

describe('the loose mods of one base', () => {
  const area = (item_class, name) => base(item_class, { name, domain: 'area', release_state: 'released' })
  /** The stats of Valdo Map and of an ordinary map, as packPools writes them. */
  function maps(texts, mods, rest) {
    const baseItems = { V: area('MapKey', 'Valdo Map'), M: area('Map', 'Map (Tier 16)') }
    const { sources, index } = setup({ texts, mods, baseItems, ...rest })
    const { ids, sets, bases } = packPools(sources, index).file
    const on = (name) => {
      const found = bases[name].slice(1).flatMap((at) => {
        let position = 0
        return sets[at].map((step) => ids[(position += step)])
      })
      return [...new Set(found)].sort()
    }
    return { valdo: on('Valdo Map'), other: on('Map (Tier 16)') }
  }
  const supporter = (text) => own(text, 'area', {}, { spawn_weights: [] })

  it('has a stat that only they have on that base and on no other map', () => {
    const mods = {
      MapSupporterA: supporter('A'),
      // This one says it is for no unique: it would be a spare stat that can be rolled
      MapSupporterUniqueB: supporter('B'),
    }
    expect(maps({ 'explicit.A': 'A', 'explicit.B': 'B' }, mods)).toEqual({
      valdo: ['explicit.A', 'explicit.B'],
      other: [],
    })
  })

  it('leaves what other mods share with them on ordinary maps: a spare and a guess', () => {
    const mods = {
      MapSupporterA: supporter('A'),
      MapSupporterB: supporter('B'),
      MapOdd: own('A', 'area'),
      MapDeadSuffix: mod('suffix', { text: 'B', domain: 'area', spawn_weights: weights({}) }),
    }
    const texts = { 'explicit.A': 'A', 'explicit.B': 'B' }
    const both = ['explicit.A', 'explicit.B']
    expect(maps(texts, mods)).toEqual({ valdo: both, other: both })
  })

  it('keeps off ordinary maps what only they and a gone mod carry', () => {
    const mods = {
      MapSupporterA: supporter('A'),
      MapAtlasHeist: mod('prefix', { text: 'A', domain: 'atlas', spawn_weights: [] }),
    }
    const snapshot = { families: new Set(['MapSupporterA', 'MapAtlasHeist']), ids: new Set(['explicit.A']) }
    expect(maps({ 'explicit.A': 'A' }, mods, { snapshot })).toEqual({ valdo: ['explicit.A'], other: [] })
  })

  it('has a mod on that base that came after the snapshot, also when another item has its stat', () => {
    const mods = {
      MapSupporterNew: supporter('A'),
      Stone: mod('prefix', { text: 'A', domain: 'leaguestone', spawn_weights: weights({ default: 1 }) }),
    }
    const snapshot = { families: new Set(['Stone']), ids: new Set(['explicit.A']) }
    expect(maps({ 'explicit.A': 'A' }, mods, { snapshot })).toEqual({ valdo: ['explicit.A'], other: [] })
  })

  it('leaves on ordinary maps what only the kind of another mod puts there', () => {
    const mods = {
      MapSupporterA: supporter('A'),
      // No rule places a mod of this type: its stat goes on maps because nothing explains it
      MapStorm: mod('tempest', { text: 'A', domain: 'area', spawn_weights: [] }),
    }
    const snapshot = { families: new Set(['MapSupporterA', 'MapStorm']), ids: new Set(['explicit.A']) }
    expect(maps({ 'explicit.A': 'A' }, mods, { snapshot })).toEqual({ valdo: ['explicit.A'], other: ['explicit.A'] })
  })
})
