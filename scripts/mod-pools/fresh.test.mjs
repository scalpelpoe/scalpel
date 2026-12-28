import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { packPools } from './pack.mjs'
import { assertMayWrite, takeSnapshot } from './snapshot.mjs'
import { base, mod, setup, weights } from './test-setup.mjs'

const released = (item_class, fields) => base(item_class, { release_state: 'released', ...fields })
const RING = released('Ring', { name: 'Iron Ring', tags: ['ring', 'default'] })
const BELT = released('Belt', { name: 'Rope', tags: ['belt', 'default'] })
const JEWEL = released('Jewel', { name: 'Cobalt Jewel', domain: 'jewel', tags: ['jewel', 'default'] })
const MAP = released('Map', { name: 'Crypt', domain: 'area' })

const nowhere = weights({})
const odd = (type, fields) => mod(type, { text: 'A', spawn_weights: nowhere, ...fields })
/** Puts the stat A on belts, so that it isn't unexplained. */
const OnBelts = mod('prefix', { text: 'A', spawn_weights: weights({ belt: 1 }) })

/** `families` and `ids` are the ones that the snapshot has. */
function pack({ families = [], ids = [], ...rest }) {
  const snapshot = { families: new Set(['OnBelts', ...families]), ids: new Set(ids) }
  const { sources, index } = setup({ game: 'poe1', baseItems: { RING, BELT, JEWEL }, snapshot, ...rest })
  const { file } = packPools(sources, index)
  const decode = (set) => {
    let at = 0
    return file.sets[set].map((step) => file.ids[(at += step)])
  }
  const everywhere = file.unexplained.map((at) => file.ids[at])
  const rollable = (item) => decode(file.bases[item.name][1])
  return {
    file,
    everywhere,
    rollable,
    ofUniques: (item) => decode(file.bases[item.name][2]),
    unique: (name, item) => decode(file.uniques[name][item.name]),
    visible: (item) => [...rollable(item), ...everywhere],
  }
}

describe('what the snapshot does not have', () => {
  const texts = { 'explicit.A': 'A' }
  const ids = Object.keys(texts)

  it('shows a new mod it cannot place on every base of its kind', () => {
    const { rollable, ofUniques, everywhere } = pack({ texts, ids, mods: { OnBelts, Odd1: odd('suffix') } })
    expect(rollable(RING)).toEqual(ids)
    expect(ofUniques(RING)).toEqual(ids)
    expect(rollable(JEWEL)).toEqual([])
    expect(ofUniques(JEWEL)).toEqual([])
    expect(everywhere).toEqual([])
  })

  it('leaves the same mod alone when the snapshot has it', () => {
    const mods = { OnBelts, Odd1: odd('suffix') }
    const known = pack({ texts, ids, mods, families: ['Odd'] })
    expect(known.rollable(RING)).toEqual([])
    expect(known.file).toEqual(pack({ texts, mods, snapshot: undefined }).file)
  })

  it('counts a new mod as placed only on a base that has a category', () => {
    const OnRings1 = mod('prefix', { text: 'A', spawn_weights: weights({ ring: 1 }) })
    const twin = { ...BELT, name: 'Iron Ring', tags: ['default'] }
    const of = (items) => pack({ texts, ids, mods: { OnBelts, OnRings1 }, baseItems: { ...items, RING, JEWEL } })
    const GLOVES = released('Gloves', { name: 'Iron Gauntlets', tags: ['gloves', 'default'] })
    expect(of({ BELT, GLOVES }).rollable(GLOVES)).toEqual([])
    expect(of({ BELT, GLOVES, twin }).rollable(GLOVES)).toEqual(ids)
  })

  it('no retirement rule hides a new mod', () => {
    const crafted = { texts: { 'crafted.A': 'A' }, ids: ['crafted.A'] }
    // The bench has no option for it
    const mods = { Craft1: odd('prefix', { domain: 'crafted' }) }
    expect(pack({ ...crafted, mods }).visible(RING)).toEqual(['crafted.A'])
    expect(pack({ ...crafted, mods, families: ['Craft'] }).visible(RING)).toEqual([])

    // Belts have the stat, so only the mod itself can bring it to rings
    const sold = { texts, ids, mods: { OnBelts, ToraMasterVendorItem1: odd('prefix') } }
    expect(pack(sold).rollable(RING)).toEqual(ids)
    expect(pack({ ...sold, families: ['ToraMasterVendorItem'] }).rollable(RING)).toEqual([])
  })

  it('no closed section hides a new stat', () => {
    const closed = { texts: { 'crafted.A': 'A' }, mods: {} }
    const fresh = pack(closed)
    expect(fresh.everywhere).toEqual(['crafted.A'])
    expect(fresh.file.unmatched).toBe(1)
    const known = pack({ ...closed, ids: ['crafted.A'] })
    expect(known.everywhere).toEqual([])
    expect(known.file.unmatched).toBe(0)
  })

  it('a search result stops counting when a new mod carries the stat', () => {
    const checked = { league: 'L', date: 'D', none: ids, on: {}, settled: [] }
    const mods = { Odd1: odd('suffix') }
    expect(pack({ texts, ids, mods, checked, families: ['Odd'] }).visible(RING)).toEqual([])
    const { rollable, visible } = pack({ texts, ids, mods, checked })
    expect(rollable(RING)).toEqual(ids)
    expect(visible(JEWEL)).toEqual([])
    // Nor does one for a stat that was not there when somebody searched
    expect(pack({ texts, mods, checked, families: ['Odd'] }).everywhere).toEqual(ids)
  })

  it('a search result keeps no new mod off the items that a rule guesses', () => {
    const inverted = {
      texts: { 'explicit.A': 'A', 'explicit.I': 'I' },
      mods: { OnBelts, OnRings: mod('prefix', { text: 'A', spawn_weights: weights({ ring: 1 }) }) },
      checked: { league: 'L', date: 'D', none: ['explicit.I'], on: {}, settled: [] },
      ids: ['explicit.A', 'explicit.I'],
    }
    inverted.mods.OnRingsInverted = odd('prefix', { text: 'I' })
    const families = ['OnRings', 'OnRingsInverted']
    expect(pack({ ...inverted, families }).visible(RING)).toEqual(['explicit.A'])
    const fresh = pack({ ...inverted, families: ['OnRings'] })
    expect(fresh.rollable(RING)).toEqual(['explicit.A', 'explicit.I'])
    expect(fresh.visible(BELT)).toEqual(['explicit.A'])
  })

  it('shows an old stat without an explanation on its own kind only', () => {
    const { rollable, visible, everywhere } = pack({ texts, ids, mods: { Odd1: odd('suffix') }, families: ['Odd'] })
    expect(everywhere).toEqual([])
    expect(rollable(RING)).toEqual(ids)
    expect(visible(JEWEL)).toEqual([])
  })

  it('keeps a stat everywhere when its mod is for no base', () => {
    const mods = { Odd1: odd('suffix'), Odd2: odd('suffix', { domain: 'new_league' }) }
    const known = { ids, families: ['Odd'] }
    for (const [has, unmatched] of [
      [known, 0],
      [{}, 1],
    ]) {
      const { file, everywhere, rollable } = pack({ texts, mods, ...has })
      expect(everywhere).toEqual(ids)
      expect(file.unmatched).toBe(unmatched)
      // It shows there already
      expect(rollable(RING)).toEqual([])
    }
  })

  it('shows a new stat everywhere when only old mods have its words', () => {
    const both = { 'explicit.A': 'A', 'enchant.A': 'A' }
    const mods = { OnJewels: mod('prefix', { domain: 'jewel', text: 'A', spawn_weights: weights({ jewel: 1 }) }) }
    const { file, everywhere, rollable } = pack({ texts: both, ids, mods, families: ['OnJewels'] })
    expect(rollable(JEWEL)).toEqual(ids)
    expect(everywhere).toEqual(['enchant.A'])
    expect(file.unmatched).toBe(1)
  })

  it('shows a new mod of a unique whose base is not in the data yet', () => {
    const mods = { OnBelts, OddUnique1: odd('unique') }
    const uniques = [{ name: 'New', bases: [], lines: ['OddUnique1'] }]
    expect(pack({ texts, ids, mods, uniques }).ofUniques(RING)).toEqual(ids)
    expect(pack({ texts, ids, mods, uniques, families: ['OddUnique'] }).ofUniques(RING)).toEqual([])
  })

  it('shows a new mod on its own unique, also in a section where uniques have none', () => {
    const own = mod('unique', { text: 'U', spawn_weights: [] })
    const known = {
      texts: { 'enchant.A': 'A', 'explicit.U': 'U' },
      ids: ['enchant.A', 'explicit.U'],
      mods: { Own: own, OddUnique1: odd('unique'), Oils1: odd('blight_tower') },
      uniques: [
        { name: 'Band', bases: ['Iron Ring'], lines: ['Own', 'OddUnique1'] },
        { name: 'Other', bases: ['Rope'], lines: ['Own'] },
      ],
    }
    // A stat that rings have, but no unique one
    const old = pack({ ...known, families: ['Own', 'Oils', 'OddUnique'] })
    expect(old.unique('Other', BELT)).toEqual(['explicit.U'])
    const fresh = pack({ ...known, families: ['Own', 'Oils'] })
    expect(fresh.unique('Band', RING)).toEqual(['enchant.A', 'explicit.U'])
    expect(fresh.ofUniques(BELT)).toContain('enchant.A')
    expect(fresh.unique('Other', BELT)).toEqual(['explicit.U'])
  })

  it('shows a new mod of one form of a unique on the bases of that form', () => {
    const uniques = [
      { name: 'Spectrum', bases: ['Iron Ring'], lines: ['Own'] },
      { name: 'Spectrum', bases: ['Rope'], lines: ['OddUnique1'] },
    ]
    const mods = { Own: mod('unique', { text: 'U', spawn_weights: [] }), OddUnique1: odd('unique') }
    const known = { texts: { ...texts, 'explicit.U': 'U' }, ids: ['explicit.A', 'explicit.U'], families: ['Own'] }
    const { unique } = pack({ ...known, mods, uniques })
    expect(unique('Spectrum', RING)).toEqual(['explicit.U'])
    expect(unique('Spectrum', BELT)).toEqual(['explicit.A'])
  })

  it('shows a new implicit on its own base, also when a rule puts it on other items', () => {
    const VESSEL = released('MapFragment', { name: 'Vessel', domain: 'map_device', implicits: ['Deified'] })
    const known = { texts: { 'enchant.A': 'A' }, ids: ['enchant.A'], baseItems: { VESSEL, MAP, JEWEL } }
    // Every mod of this domain counts as an enchantment of maps
    const packed = (families) =>
      pack({ ...known, mods: { Deified: odd('unique', { spawn_weights: [], domain: 'map_device' }) }, families })
    expect(packed(['Deified']).visible(VESSEL)).toEqual([])
    const fresh = packed([])
    expect(fresh.rollable(VESSEL)).toEqual(['enchant.A'])
    expect(fresh.rollable(MAP)).toEqual(['enchant.A'])
    expect(fresh.visible(JEWEL)).toEqual([])
  })

  it('shows a new mod of a domain that is on the list of no items when a base has it', () => {
    const KEY = released('MapFragment', { name: 'Key', domain: 'map_device' })
    const mods = { OnBelts, Odd1: odd('unique', { domain: 'map_device' }) }
    const packed = (families) => pack({ game: 'poe2', texts, ids, mods, families, baseItems: { KEY, BELT, RING } })
    expect(packed(['Odd']).visible(KEY)).toEqual([])
    expect(packed([]).rollable(KEY)).toEqual(ids)
    expect(packed([]).visible(RING)).toEqual([])
  })

  it('shows a new mod on the items its weights name too, when they are of another domain', () => {
    const FLASK = released('LifeFlask', { name: 'Flask', domain: 'flask', tags: ['flask', 'default'] })
    const packed = (spawn_weights) =>
      pack({
        texts,
        ids,
        mods: { OnBelts, Odd1: odd('prefix', { spawn_weights }) },
        baseItems: { RING, BELT, FLASK, JEWEL },
      })
    const both = packed(weights({ flask: 1 }))
    expect(both.rollable(FLASK)).toEqual(ids)
    expect(both.rollable(RING)).toEqual(ids)
    expect(both.visible(JEWEL)).toEqual([])
    // Nothing to roll on, or any item of its domain
    expect(packed(nowhere).visible(FLASK)).toEqual([])
    const onAny = [
      { tag: 'flask', weight: 1 },
      { tag: 'default', weight: 1 },
    ]
    expect(packed(onAny).visible(FLASK)).toEqual([])
  })

  it('shows a new mod of a domain that no base has on the items its weights name', () => {
    const league = (text, spawn_weights) => mod('prefix', { domain: 'new_league', text, spawn_weights })
    const both = { ...texts, 'explicit.N': 'N' }
    const packed = (spawn_weights) =>
      pack({ texts: both, ids, mods: { OnBelts, Odd1: league('A', spawn_weights), Odd2: league('N', spawn_weights) } })

    const onRings = packed(weights({ ring: 1, belt: 0 }))
    // A stat that belts have too, and one that nothing else has
    expect(onRings.rollable(RING)).toEqual(['explicit.A', 'explicit.N'])
    expect(onRings.rollable(BELT)).toEqual(['explicit.A'])
    expect(onRings.visible(JEWEL)).toEqual([])

    // Every item has the tag "default", so that names none
    const onAny = packed([{ tag: 'default', weight: 1 }])
    expect(onAny.rollable(RING)).toEqual([])
    expect(onAny.everywhere).toEqual(['explicit.N'])
  })

  it('shows a new bench mod that no bench option has on gear', () => {
    const mods = { OnBelts, Craft1: odd('prefix', { domain: 'crafted' }) }
    const { rollable, visible } = pack({ texts, ids, mods })
    expect(rollable(RING)).toEqual(ids)
    expect(visible(JEWEL)).toEqual([])
    expect(pack({ texts, ids, mods, families: ['Craft'] }).visible(RING)).toEqual([])
  })

  it('counts no new pseudo stat as unmatched', () => {
    const { file, everywhere } = pack({ texts: { 'pseudo.A': 'A' }, mods: {} })
    expect(everywhere).toEqual(['pseudo.A'])
    expect(file.unmatched).toBe(0)
  })

  it('shows a new mod of a type that the build skips', () => {
    const own = mod('unique', { text: 'U', spawn_weights: [] })
    const uniques = [{ name: 'Band', bases: ['Iron Ring'], lines: ['Own'] }]
    const all = { 'explicit.A': 'A', 'enchant.A': 'A', 'explicit.U': 'U' }
    const packed = (mods) =>
      pack({ texts: all, ids: Object.keys(all), uniques, families: ['Own'], mods: { OnBelts, Own: own, ...mods } })

    const shown = packed({ Odd1: odd('new_type') })
    expect(shown.rollable(RING)).toEqual(['enchant.A', 'explicit.A'])
    expect(shown.unique('Band', RING)).toEqual(['enchant.A', 'explicit.A', 'explicit.U'])
    expect(shown.visible(JEWEL)).not.toContain('explicit.A')

    // The mods of the uniques that we know are known
    const ofUnique = packed({ OddUnique1: odd('unique') })
    expect(ofUnique.rollable(RING)).not.toContain('explicit.A')
    expect(ofUnique.ofUniques(RING)).toEqual(['enchant.A', 'explicit.A', 'explicit.U'])
    expect(ofUnique.unique('Band', RING)).toEqual(['explicit.U'])

    // An affix goes on no unique
    expect(packed({ Odd1: odd('prefix') }).unique('Band', RING)).toEqual(['explicit.U'])
  })

  it('takes the other sections for a new mod that the site does not list in its own', () => {
    const inEnchant = { texts: { 'enchant.A': 'A' }, ids: ['enchant.A'] }
    const mods = { TalismanEnchantA: odd('unique', { text: 'A' }), Odd1: odd('prefix') }
    const TALISMAN = released('Amulet', { name: 'Talisman', tags: ['talisman', 'default'] })
    const fresh = pack({ ...inEnchant, mods, families: ['TalismanEnchantA'], baseItems: { TALISMAN, RING, JEWEL } })
    expect(fresh.rollable(TALISMAN)).toEqual(['enchant.A'])
    expect(fresh.rollable(RING)).toEqual(['enchant.A'])
    expect(fresh.visible(JEWEL)).toEqual([])
  })

  it('shows a new mod on the rest of its kind when the rules put it only where its stat is already', () => {
    const tincture = (name, tags) => released('Tincture', { name, domain: 'tincture', tags: [...tags, 'default'] })
    const [PLAIN, OTHER] = [tincture('Plain', ['plain']), tincture('Other', [])]
    const mods = {
      Rolls1: odd('prefix', { domain: 'tincture', spawn_weights: weights({ plain: 1 }) }),
      Odd1: odd('prefix', { domain: 'tincture' }),
    }
    const packed = (families) => pack({ texts, ids, mods, families, baseItems: { PLAIN, OTHER, RING } })
    expect(packed(['Rolls', 'Odd']).visible(OTHER)).toEqual([])
    expect(packed(['Rolls']).rollable(OTHER)).toEqual(ids)
    expect(packed(['Rolls']).visible(RING)).toEqual([])
  })

  it('shows a new mod of maps on maps, also where the game keeps it among those of gear', () => {
    const mods = { OnBelts, MapOdd: odd('unique') }
    const packed = (families) => pack({ texts, ids, mods, families, baseItems: { BELT, JEWEL, MAP } })
    expect(packed(['MapOdd']).visible(MAP)).toEqual([])
    expect(packed([]).rollable(MAP)).toEqual(ids)
    expect(packed([]).visible(JEWEL)).toEqual([])
  })

  it('takes a stat off no map because a new mod has it too', () => {
    const mods = {
      MapOdd: odd('unique', { domain: 'area' }),
      // Not a mod of today, going by its name
      ImplicitR1: odd('unique', { domain: 'jewel', spawn_weights: weights({ jewel: 1 }) }),
    }
    const packed = (families) => pack({ texts, ids, mods, families, baseItems: { JEWEL, MAP } })
    expect(packed(['MapOdd', 'ImplicitR']).rollable(MAP)).toEqual(ids)
    const fresh = packed(['MapOdd'])
    expect(fresh.rollable(MAP)).toEqual(ids)
    expect(fresh.rollable(JEWEL)).toEqual(ids)
  })

  it('takes no mod of monsters or of things that are gone for a new one', () => {
    const mods = {
      Horror1: odd('prefix', { domain: 'monster' }),
      Stone1: odd('prefix', { domain: 'watchstone' }),
    }
    expect(pack({ texts, ids, mods }).visible(RING)).toEqual([])
  })
})

describe('the snapshot', () => {
  it('has the mod families of every domain, without their tiers', () => {
    const mods = { Life1: odd('prefix'), Life2_: odd('prefix'), Horror1: odd('prefix', { domain: 'monster' }) }
    const { sources, index } = setup({ texts: { 'explicit.B': 'B', 'explicit.A': 'A' }, mods })
    expect(takeSnapshot(sources, index)).toEqual({ families: ['Horror', 'Life'], ids: ['explicit.A', 'explicit.B'] })
  })

  it('is written over only when asked to', () => {
    const [there, missing] = [fileURLToPath(import.meta.url), fileURLToPath(new URL('./no-such-file', import.meta.url))]
    expect(() => assertMayWrite([missing, there], false)).toThrow('--overwrite')
    expect(() => assertMayWrite([missing, there], true)).not.toThrow()
    expect(() => assertMayWrite([missing], false)).not.toThrow()
  })
})
