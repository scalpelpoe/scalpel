import { describe, expect, it } from 'vitest'
import { packPools } from './pack.mjs'
import { base, mod, setup, weights } from './test-setup.mjs'

const released = (item_class, fields) => base(item_class, { release_state: 'released', ...fields })
const RING = released('Ring', { name: 'Iron Ring', tags: ['ring', 'default'] })
const GOLD = released('Ring', { name: 'Gold Ring', tags: ['ring', 'default'] })
const BELT = released('Belt', { name: 'Rope', tags: ['belt', 'default'] })

function pack(rest) {
  const { sources, index } = setup({ baseItems: { RING, GOLD, BELT }, ...rest })
  return packPools(sources, index)
}
/** The site ids of a set, read as the extension does. */
function decode({ ids, sets }, set) {
  let at = 0
  return sets[set].map((step) => ids[(at += step)])
}
const unexplained = ({ ids, unexplained: list }) => list.map((i) => ids[i])

describe('packPools', () => {
  const texts = { 'explicit.Z': 'Z', 'explicit.A': 'A', 'explicit.M': 'M', 'explicit.U': 'U' }
  const mods = {
    Z: mod('prefix', { text: 'Z', spawn_weights: weights({ ring: 1 }) }),
    A: mod('prefix', { text: 'A', spawn_weights: weights({ ring: 1 }) }),
    M: mod('prefix', { text: 'M', spawn_weights: weights({ belt: 1 }) }),
    Own: mod('unique', { text: 'U', spawn_weights: [] }),
  }
  const uniques = [
    { name: 'Two Forms', bases: ['Iron Ring', 'Rope'], lines: ['Own'] },
    { name: 'Unknown', bases: ['Gold Ring'], lines: [] },
  ]

  it('writes each set once, in a form that reads back to the same ids', () => {
    const { file } = pack({ texts, mods, uniques })
    expect(file.ids).toEqual(['explicit.A', 'explicit.M', 'explicit.U', 'explicit.Z'])
    const [category, rollable, own] = file.bases['Iron Ring']
    expect(category).toBe('accessory.ring')
    expect(decode(file, rollable)).toEqual(['explicit.A', 'explicit.Z'])
    expect(decode(file, own)).toEqual(['explicit.U'])
    expect(file.bases['Gold Ring'][1]).toBe(rollable)
    expect(new Set(file.sets.map(String)).size).toBe(file.sets.length)
  })

  it('has a set for each base of a unique, and leaves out one without data', () => {
    const { file, report } = pack({ texts, mods, uniques })
    expect(Object.keys(file.uniques)).toEqual(['Two Forms'])
    expect(Object.keys(file.uniques['Two Forms'])).toEqual(['Iron Ring', 'Rope'])
    expect(report.openBases).toEqual(['Gold Ring'])
  })

  it('has a base that is not released only when a unique uses it', () => {
    const odd = (name, release_state) => ({ ...RING, name, release_state })
    const baseItems = {
      A: odd('Used', 'unique_only'),
      B: odd('Old', 'legacy'),
      C: odd('Unused', 'unique_only'),
      D: odd('Coming', 'unreleased'),
    }
    const owner = { name: 'U', bases: ['Used', 'Old', 'Coming'], lines: ['Own'] }
    expect(Object.keys(pack({ texts, mods, baseItems, uniques: [owner] }).file.bases)).toEqual(['Old', 'Used'])
  })

  it('joins two bases of one name and category', () => {
    const sash = { ...RING, tags: ['belt', 'default'] }
    const { file } = pack({ texts, mods, uniques, baseItems: { RING, sash } })
    expect(decode(file, file.bases['Iron Ring'][1])).toEqual(['explicit.A', 'explicit.M', 'explicit.Z'])
  })

  it('gives a name that is a base in two categories no category, with a warning', () => {
    const belt = { ...BELT, name: 'Iron Ring' }
    const { file, report } = pack({ texts, mods, baseItems: { RING, belt } })
    expect(file.bases['Iron Ring'][0]).toBe(null)
    expect(decode(file, file.bases['Iron Ring'][1])).toEqual(['explicit.A', 'explicit.M', 'explicit.Z'])
    expect(report.warnings).toEqual([expect.stringMatching(/Iron Ring.*accessory\.belt/)])
    expect(report.warnings[0]).toContain('accessory.ring')
  })

  it('warns of no name that curated.mjs knows to be in two categories', () => {
    const [ring, belt] = [RING, BELT].map((item) => ({ ...item, name: 'Energy Blade' }))
    const { file, report } = pack({ texts, mods, uniques, baseItems: { ring, belt } })
    expect(report.warnings).toEqual([])
    expect(file.bases['Energy Blade'][0]).toBe(null)
    expect(decode(file, file.bases['Energy Blade'][1])).toEqual(['explicit.A', 'explicit.M', 'explicit.Z'])
  })

  it('takes the item that has a category over a quest item of the same name', () => {
    const quest = released('QuestItem', { name: 'Iron Ring', domain: 'undefined' })
    const { file } = pack({ texts, mods, baseItems: { quest, RING } })
    expect(file.bases['Iron Ring'][0]).toBe('accessory.ring')
  })

  it('puts a stat that nothing else has on the items its mod names, and on all maps when it is of maps', () => {
    const MAP = released('Map', { name: 'Crypt', domain: 'area' })
    const own = (text, domain = 'item') => mod('unique', { text, domain, spawn_weights: [] })
    const { file, report } = pack({
      texts: { ...texts, 'explicit.V': 'V', 'explicit.W': 'W', 'explicit.X': 'X' },
      mods: {
        ...mods,
        LeechUniqueRing1: own('V'),
        MoreUniqueRing2: own('M'),
        SwordBonus1: own('W'),
        MapOdd: own('X', 'area'),
      },
      uniques,
      baseItems: { RING, BELT, MAP },
    })
    expect(decode(file, file.bases['Iron Ring'][2])).toEqual(['explicit.U', 'explicit.V'])
    expect(decode(file, file.bases.Rope[2])).not.toContain('explicit.V')
    expect(decode(file, file.bases.Crypt[1])).toEqual(['explicit.X'])
    expect(report.strays).toEqual([['explicit.X', 'X']])
    // Nothing says which gear the bonus is for
    expect(unexplained(file)).toEqual(['explicit.W'])
  })

  it('keeps a stat on maps when only a guess puts it on another kind of item', () => {
    const { file } = pack({
      texts: { 'explicit.A': 'A' },
      mods: {
        OfSomeMap: mod('unique', { domain: 'area', text: 'A', spawn_weights: [] }),
        OldRelic: mod('prefix', { domain: 'map_relic', text: 'A', spawn_weights: weights({}) }),
      },
      baseItems: {
        MAP: released('Map', { name: 'Crypt', domain: 'area' }),
        RELIC: released('AtlasRelic', { name: 'Idol', domain: 'map_relic' }),
      },
    })
    expect(decode(file, file.bases.Crypt[1])).toEqual(['explicit.A'])
    expect(decode(file, file.bases.Idol[1])).toEqual(['explicit.A'])
  })

  it('leaves a stat unexplained unless every mod that carries it is retired', () => {
    const { file, report } = pack({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B', 'explicit.C': 'C', 'explicit.D': 'D', 'crucible.E': 'E' },
      mods: {
        A: mod('prefix', { text: 'A', spawn_weights: weights({ ring: 1 }) }),
        ToraMasterVendorItem: mod('prefix', { text: 'C', spawn_weights: weights({}) }),
        Unplaced: mod('prefix', { text: 'D', spawn_weights: weights({}) }),
      },
    })
    expect(unexplained(file)).toEqual(['explicit.B', 'explicit.D'])
    expect(report.reasons).toEqual({ legacy: 1, 'retired-section': 1 })
  })

  it('shows a stat only where it has a place, and lists it as in doubt when an unplaced mod has it too', () => {
    const { file, report } = pack({
      texts,
      mods: { ...mods, Unplaced: mod('prefix', { text: 'A', spawn_weights: weights({}) }) },
    })
    expect(unexplained(file)).not.toContain('explicit.A')
    expect(decode(file, file.bases['Iron Ring'][1])).toContain('explicit.A')
    expect(decode(file, file.bases.Rope[1])).not.toContain('explicit.A')
    expect(report.inDoubt).toEqual([['explicit.A', 'A', ['Unplaced']]])
  })

  it('puts no corruption that is in doubt on the items its weights name', () => {
    const { file, report } = pack({
      texts: { ...texts, 'implicit.A': 'A' },
      mods: {
        ...mods,
        OnRings: mod('corrupted', { text: 'A', spawn_weights: weights({ ring: 1 }) }),
        LeechCorrupted: mod('unique', { text: 'A', spawn_weights: weights({ belt: 1 }) }),
      },
    })
    expect(report.inDoubt).toEqual([['implicit.A', 'A', ['LeechCorrupted']]])
    expect(decode(file, file.bases['Iron Ring'][1])).toContain('implicit.A')
    expect(decode(file, file.bases.Rope[1])).toEqual(['explicit.M'])
  })

  it('puts a threshold stat with the uniques of a jewel, and keeps one that a mod rolls on the others too', () => {
    const JEWEL = released('Jewel', { name: 'Cobalt Jewel', domain: 'jewel', tags: ['jewel', 'default'] })
    const threshold = {
      'explicit.A': 'With 40 total Strength in Radius, A',
      'explicit.B': 'With 40 total Dexterity in Radius, B',
    }
    const { file } = pack({
      texts: threshold,
      mods: { B: mod('prefix', { text: threshold['explicit.B'], domain: 'jewel' }) },
      baseItems: { JEWEL },
    })
    const [category, rollable, own] = file.bases['Cobalt Jewel']
    expect(category).toBe('jewel.base')
    expect(decode(file, rollable)).toEqual(['explicit.B'])
    expect(decode(file, own)).toContain('explicit.A')
    expect(unexplained(file)).toEqual([])
  })

  it('puts the hand wraps version of a mod of a unique with the uniques of the base', () => {
    const WRAPS = released('Gloves', { name: 'Fists of Stone', implicits: ['HandWrapsImplicitLife'] })
    const { file } = pack({
      game: 'poe2',
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        HandWrapsAbyssLife: mod('suffix', { text: 'A', spawn_weights: weights({}) }),
        HandWrapsUniqueLife1: mod('unique', { text: 'B', spawn_weights: [] }),
      },
      baseItems: { WRAPS },
    })
    const [, rollable, own] = file.bases['Fists of Stone']
    expect(decode(file, rollable)).toEqual(['explicit.A'])
    expect(decode(file, own)).toContain('explicit.B')
  })

  it('names the categories by their label and leaves', () => {
    const categories = [
      { id: 'accessory', text: 'Any Accessory' },
      { id: 'accessory.ring', text: 'Ring' },
    ]
    const { file } = pack({ texts, mods, categories })
    expect(file.categories.accessory.label).toBe('Accessory')
    expect(file.categories.accessory.leaves).toContain('accessory.ring')
    expect(file.categories['accessory.ring']).toEqual({ label: 'Ring', leaves: ['accessory.ring'] })
  })

  it('names the mods that carry an unexplained stat', () => {
    const none = { spawn_weights: weights({}) }
    const { report } = pack({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: { Odd1: mod('prefix', { text: 'A', ...none }), Odd2_: mod('prefix', { text: 'A', ...none }) },
    })
    expect(report.unexplained).toEqual([
      ['explicit.A', 'A', ['Odd']],
      ['explicit.B', 'B', []],
    ])
  })

  it('reports categories where only some bases have stats, and cultivated uniques it does not know', () => {
    const { report } = pack({ texts, mods, uniques, cultivated: { Band: [], Lost: [] } })
    expect(report.unevenCategories).toEqual([])
    expect(report.unknownCultivated).toContain('Lost')
    const PART = released('Viscera', { name: 'Part', tags: ['viscera_head'], visual_identity: { id: 'VisceraA' } })
    const EMPTY = { ...PART, name: 'Empty', visual_identity: { id: 'VisceraB' } }
    const viscera = pack({
      texts: { 'implicit.A': 'A' },
      mods: { VisceraModA1: mod('unique', { text: 'A', spawn_weights: [] }) },
      baseItems: { PART, EMPTY },
    })
    expect(viscera.report.unevenCategories).toEqual([['viscera.head', ['Empty']]])
  })

  it('counts no stat as unmatched without a snapshot', () => {
    expect(pack({ texts, mods }).file.unmatched).toBe(0)
  })

  it('gives the same bytes for the same input, in any order', () => {
    const backwards = (record) => Object.fromEntries(Object.entries(record).reverse())
    const one = pack({ texts, mods, uniques })
    const two = pack({
      texts: backwards(texts),
      mods: backwards(mods),
      uniques: [...uniques].reverse(),
      baseItems: { BELT, GOLD, RING },
    })
    expect(JSON.stringify(two.file)).toBe(JSON.stringify(one.file))
  })
})

describe('what a search on the trade site found', () => {
  const texts = { 'explicit.A': 'A', 'explicit.P': 'P', 'explicit.Q': 'Q' }
  const mods = {
    A: mod('prefix', { text: 'A', spawn_weights: weights({ ring: 1 }) }),
    Own: mod('unique', { text: 'A', spawn_weights: [] }),
  }
  const uniques = [{ name: 'Band', bases: ['Iron Ring'], lines: ['Own'] }]
  const check = (checked) =>
    pack({
      ...{ texts, mods, uniques },
      checked: { league: 'Covens', date: '2026-12-28', none: [], on: {}, settled: [], ...checked },
    })

  it('explains a stat that no item has', () => {
    const { file, report } = check({ none: ['explicit.P'] })
    expect(unexplained(file)).toEqual(['explicit.Q'])
    expect(report.explained.get('explicit.P')).toEqual({
      reason: 'legacy',
      why: 'No item in Covens has it (checked 2026-12-28)',
    })
    expect(report.reasons).toEqual({ legacy: 1 })
  })

  it('puts a stat on the categories and uniques that have it', () => {
    const { file } = check({ on: { 'explicit.P': ['accessory.belt'], 'explicit.Q': ['Band'] } })
    expect(unexplained(file)).toEqual([])
    expect(decode(file, file.bases.Rope[1])).toEqual(['explicit.P'])
    expect(decode(file, file.bases['Iron Ring'][1])).toEqual(['explicit.A'])
    expect(decode(file, file.bases['Iron Ring'][2])).toEqual(['explicit.A', 'explicit.Q'])
    expect(decode(file, file.uniques.Band['Iron Ring'])).toEqual(['explicit.A', 'explicit.Q'])
    expect(decode(file, file.bases['Gold Ring'][2])).toEqual([])
  })

  it('puts a stat on a whole group of categories, and on one base', () => {
    const { file } = check({ on: { 'explicit.P': ['accessory'], 'explicit.Q': ['Gold Ring'] } })
    expect(unexplained(file)).toEqual([])
    expect(decode(file, file.bases.Rope[1])).toEqual(['explicit.P'])
    expect(decode(file, file.bases['Gold Ring'][1])).toEqual(['explicit.A', 'explicit.P', 'explicit.Q'])
    expect(decode(file, file.bases['Iron Ring'][1])).toEqual(['explicit.A', 'explicit.P'])
  })

  it('has no doubt of a settled stat', () => {
    const { file, report } = pack({
      texts,
      mods: { ...mods, Unplaced: mod('prefix', { text: 'A', spawn_weights: weights({}) }) },
      checked: { league: 'L', date: 'D', none: [], on: {}, settled: ['explicit.A', 'explicit.P'] },
    })
    expect(report.inDoubt).toEqual([])
    expect(unexplained(file)).toEqual(['explicit.P', 'explicit.Q'])
    // On no item, so there is nothing to settle
    expect(report.outdatedChecks).toEqual(['explicit.P'])
  })

  it('lists the stats that need no search, and those the data has on an item against it', () => {
    const { file, report } = check({ none: ['explicit.A', 'explicit.gone'], on: { 'explicit.P': ['accessory.belt'] } })
    expect(report.outdatedChecks).toEqual(['explicit.gone'])
    // The data puts it on an item, and no listing had it
    expect(report.conflicts).toEqual([['explicit.A', 'A']])
    expect(decode(file, file.bases['Iron Ring'][1])).toEqual(['explicit.A'])
  })

  it('needs a search that keeps a guess off an item, also when the stat is explained without it', () => {
    const inverted = {
      texts: { ...texts, 'explicit.I': 'I' },
      mods: { ...mods, AInverted: mod('prefix', { text: 'I', spawn_weights: weights({}) }) },
    }
    const shown = pack(inverted)
    expect(decode(shown.file, shown.file.bases['Iron Ring'][1])).toContain('explicit.I')
    const checked = { league: 'L', date: 'D', none: ['explicit.I'], on: {}, settled: [] }
    const { file, report } = pack({ ...inverted, checked })
    expect(decode(file, file.bases['Iron Ring'][1])).not.toContain('explicit.I')
    expect(report.outdatedChecks).toEqual([])
    expect(unexplained(file)).not.toContain('explicit.I')
  })

  it('skips a name that is no category, base or unique, and reports it', () => {
    const { file, report } = check({ on: { 'explicit.P': ['Lost Ring', 'accessory.belt'] } })
    expect(report.unknownChecks).toEqual([['explicit.P', 'Lost Ring']])
    expect(report.warnings).toEqual([])
    expect(decode(file, file.bases.Rope[1])).toEqual(['explicit.P'])
    expect(unexplained(file)).toEqual(['explicit.Q'])
  })

  it('leaves a stat unexplained when it knows none of the names', () => {
    const { file, report } = check({ on: { 'explicit.P': ['Lost Ring', 'Lost Belt'] } })
    expect(report.unknownChecks).toHaveLength(2)
    expect(unexplained(file)).toEqual(['explicit.P', 'explicit.Q'])
    expect(report.outdatedChecks).toEqual([])
  })
})
