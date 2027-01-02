// test-data/tiers-poe1.json and tiers-poe2.json are pieces of the joined sources of 2026-12-29. They have the bases of
// the saved listings in packages/trade-extension/test/fixtures and of the other tests below, every prefix and suffix
// that placedMods puts on them and that still rolls, and the translations, slots, runes and explicit site stats of
// those mods. They have a mod's stat hashes only where its translations don't lead to the same site stats, and spawn
// weights only for tags that one of the bases can have. readPiece has the short forms they are written in. packTiers
// gave these bases the same tiers from the pieces as from all of the data.

import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createStatIndex } from './stats.mjs'
import { base, mod, setup, weights } from './test-setup.mjs'
import { findTierLosses, packTiers, TIERS_SCHEMA } from './tiers.mjs'

const released = (item_class, fields) => base(item_class, { release_state: 'released', ...fields })
const RING = released('Ring', { name: 'Iron Ring', tags: ['ring', 'default'] })
const GOLD = released('Ring', { name: 'Gold Ring', tags: ['ring', 'default'] })
const BELT = released('Belt', { name: 'Rope', tags: ['belt', 'default'] })

const LIFE = '# to maximum Life'
const MANA = '# to maximum Mana'
const texts = { 'explicit.life': LIFE, 'fractured.life': LIFE, 'explicit.mana': MANA }
const onRings = weights({ ring: 1 })
/** A prefix of the group Life: its name, level and text. */
const life = (name, required_level, text, fields) =>
  mod('prefix', { name, required_level, text, groups: ['Life'], spawn_weights: onRings, ...fields })
const LOW = life('Hale', 1, '+(10-19) to maximum Life')
const HIGH = life('Robust', 30, '+(20-29) to maximum Life')
const PLAIN = {
  affix: 'p',
  tiers: [
    [1, 'Robust', 30, 20, 29, '20–29'],
    [2, 'Hale', 1, 10, 19, '10–19'],
  ],
}

function pack({ baseItems = { RING }, ...rest }) {
  const { sources, index } = setup({ texts, baseItems, ...rest })
  return packTiers(sources, index)
}
/** The ladders of a stat on a base, read as the extension does. */
const read = ({ stats, ladders, sets, bases }, name, stat) =>
  (sets[bases[name][1]][stats.indexOf(stat)] ?? []).map((i) => ladders[i])
const laddersOf = (mods, { name = 'Iron Ring', stat = 'life', ...rest } = {}) =>
  read(pack({ mods, ...rest }).file, name, stat)

describe('packTiers', () => {
  it('numbers the tiers from the best down', () => {
    const { file } = pack({ mods: { LOW, HIGH }, categories: [{ id: 'accessory.ring', text: 'Any Ring' }] })
    expect(read(file, 'Iron Ring', 'life')).toEqual([PLAIN])
    expect(file).toMatchObject({
      schemaVersion: TIERS_SCHEMA,
      stats: ['life'],
      bases: { 'Iron Ring': ['accessory.ring', 0] },
      categories: { 'accessory.ring': { label: 'Ring', leaves: ['accessory.ring'] } },
    })
  })

  it('gives a hybrid a ladder of its own, after the plain one', () => {
    const hybrid = (name, level, text) => life(name, level, text, { groups: ['LifeAndMana'] })
    const mods = {
      A: hybrid('Vile', 20, '+(5-9) to maximum Life\n+(3-4) to maximum Mana'),
      B: hybrid('Low', 2, '+(1-4) to maximum Life\n+(1-2) to maximum Mana'),
      LOW,
      HIGH,
    }
    expect(laddersOf(mods)).toEqual([
      PLAIN,
      {
        affix: 'p',
        with: MANA,
        tiers: [
          [1, 'Vile', 20, 5, 9, '5–9'],
          [2, 'Low', 2, 1, 4, '1–4'],
        ],
      },
    ])
    expect(laddersOf(mods, { stat: 'mana' })).toEqual([
      {
        affix: 'p',
        with: LIFE,
        tiers: [
          [1, 'Vile', 20, 3, 4, '3–4'],
          [2, 'Low', 2, 1, 2, '1–2'],
        ],
      },
    ])
  })

  it('numbers the mods of a group apart by the stats they give', () => {
    const mods = {
      A: life('Azure', 30, '+(5-6) to maximum Mana'),
      B: life('Beryl', 10, '+(3-4) to maximum Mana'),
      C: life('Vile', 20, '+(5-9) to maximum Life\n+(1-2) to maximum Mana'),
      // The site's stats without a number tell mods apart too
      D: life('Cold', 15, '+(1-4) to maximum Life\nCannot be Frozen'),
      LOW,
      HIGH,
    }
    const own = { ...texts, 'explicit.frozen': 'Cannot be Frozen' }
    expect(laddersOf(mods, { texts: own })).toEqual([
      PLAIN,
      { affix: 'p', with: MANA, tiers: [[1, 'Vile', 20, 5, 9, '5–9']] },
      { affix: 'p', with: 'Cannot be Frozen', tiers: [[1, 'Cold', 15, 1, 4, '1–4']] },
    ])
    expect(laddersOf(mods, { texts: own, stat: 'mana' })).toEqual([
      {
        affix: 'p',
        tiers: [
          [1, 'Azure', 30, 5, 6, '5–6'],
          [2, 'Beryl', 10, 3, 4, '3–4'],
        ],
      },
      { affix: 'p', with: LIFE, tiers: [[1, 'Vile', 20, 1, 2, '1–2']] },
    ])
  })

  it('does not take two site stats of one wording for a hybrid', () => {
    const { file } = pack({ mods: { LOW, HIGH }, texts: { 'explicit.life': LIFE, 'explicit.twin': LIFE } })
    expect(read(file, 'Iron Ring', 'life')).toEqual([PLAIN])
    expect(read(file, 'Iron Ring', 'twin')).toEqual([PLAIN])
  })

  it('puts influence mods last, with a number and a source of their own', () => {
    const influenced = (name, tag, level) =>
      life(name, level, '+(50-60) to maximum Life', { spawn_weights: weights({ [`ring_${tag}`]: 1 }) })
    const mods = {
      A: influenced("The Shaper's", 'shaper', 80),
      B: influenced("Redeemer's", 'eyrie', 81),
      C: influenced("Hunter's", 'basilisk', 82),
      D: influenced("Warlord's", 'adjudicator', 83),
      LOW,
      HIGH,
    }
    expect(laddersOf(mods)).toEqual([
      PLAIN,
      { affix: 'p', source: 'Hunter', tiers: [[1, "Hunter's", 82, 50, 60, '50–60']] },
      { affix: 'p', source: 'Redeemer', tiers: [[1, "Redeemer's", 81, 50, 60, '50–60']] },
      { affix: 'p', source: 'Shaper', tiers: [[1, "The Shaper's", 80, 50, 60, '50–60']] },
      { affix: 'p', source: 'Warlord', tiers: [[1, "Warlord's", 83, 50, 60, '50–60']] },
    ])
  })

  it('leaves out what a mod repeats of its enemy line', () => {
    const own = { ...texts, 'explicit.enemies': 'Enemies within 6 metres have +#% to Chaos Resistance' }
    own['explicit.chaos'] = '+#% to Chaos Resistance'
    own['explicit.companions'] = 'Companions have #% increased Attack Speed'
    own['explicit.speed'] = '#% increased Attack Speed'
    const mods = {
      ENEMIES: life('Cold', 9, 'Enemies within 6 metres have -9% to Chaos Resistance\n-9% to Chaos Resistance'),
      // Here the item gives both
      BOTH: life('Swift', 9, 'Companions have (5-7)% increased Attack Speed\n(5-7)% increased Attack Speed'),
    }
    const lists = (stat) => laddersOf(mods, { texts: own, stat })
    expect(lists('chaos')).toEqual([])
    expect(lists('enemies')).toEqual([{ affix: 'p', tiers: [[1, 'Cold', 9, -9, -9, '-9']] }])
    expect(lists('speed')).toMatchObject([{ with: own['explicit.companions'], tiers: [[1, 'Swift', 9, 5, 7, '5–7']] }])
  })

  it('keeps the tiers of an influence mod that share a name, best first', () => {
    const shaped = (level, text) => life("The Shaper's", level, text, { spawn_weights: weights({ ring_shaper: 1 }) })
    const mods = { B: shaped(68, '+(30-39) to maximum Life'), A: shaped(80, '+(40-49) to maximum Life') }
    expect(laddersOf(mods)).toEqual([
      {
        affix: 'p',
        source: 'Shaper',
        tiers: [
          [1, "The Shaper's", 80, 40, 49, '40–49'],
          [2, "The Shaper's", 68, 30, 39, '30–39'],
        ],
      },
    ])
  })

  it('gives Delve mods a ladder of their own', () => {
    const DELVE = life('Subterranean', 1, '+(50-60) to maximum Life', { domain: 'delve' })
    expect(laddersOf({ DELVE, LOW, HIGH })).toEqual([
      PLAIN,
      { affix: 'p', source: 'Delve', tiers: [[1, 'Subterranean', 1, 50, 60, '50–60']] },
    ])
  })

  it('names the family of a rune that lets the item roll a mod', () => {
    const augments = { Rune: { categories: { Ring: { stat_text: ['Can roll [Soul] modifiers'] } } } }
    const SOUL = life("Medved's", 65, '+(50-60) to maximum Life', { spawn_weights: weights({ soul: 1 }) })
    expect(laddersOf({ SOUL, LOW, HIGH }, { game: 'poe2', augments })).toEqual([
      PLAIN,
      { affix: 'p', source: 'Soul', tiers: [[1, "Medved's", 65, 50, 60, '50–60']] },
    ])
  })

  describe('leaves out of the numbers', () => {
    const text = '+(50-60) to maximum Life'
    const other = {
      'a mod without a name': ['poe1', life('', 40, text)],
      'a veiled mod': ['poe1', life("Leo's", 40, text, { spawn_weights: weights({ leo_veiled_prefix: 1 }) })],
      'an unveiled mod': ['poe1', life('Chosen', 40, text, { domain: 'unveiled' })],
      'a mod of the ducats': ['poe1', life('Of Tides', 40, text, { domain: 'ducat_crafted' })],
      'an Infamous mod': ['poe1', life('Infamous', 40, text, { domain: 'mercenary' })],
      'a desecrated mod': ['poe2', life("Kurgal's", 40, text, { domain: 'desecrated' })],
      'a conqueror mod': ['poe2', life('of Blood', 40, text, { domain: 'conquerors' })],
    }
    it.each(Object.entries(other))('%s', (_, [game, OTHER]) => {
      expect(laddersOf({ OTHER, LOW, HIGH }, { game })).toEqual([PLAIN])
    })

    it('a mod of the gone Royale mode', () => {
      const LifeRoyale__ = life('Hale', 20, '+(15-25) to maximum Life')
      expect(laddersOf({ LifeRoyale__, LOW, HIGH })).toEqual([PLAIN])
      expect(laddersOf({ LifeRoyale__ })).toEqual([])
    })

    it('a mod that needs a tag from something else', () => {
      const baseItems = { SWORD: released('One Hand Sword', { name: 'Iron Ring', tags: ['sword', 'default'] }) }
      const on = (all, tag) => ({ ...all, spawn_weights: weights({ [tag]: 1 }) })
      const OTHER = on(life('Ravaging', 20, text), 'deepwater_sword')
      const mods = { OTHER, LOW: on(LOW, 'sword'), HIGH: on(HIGH, 'sword') }
      expect(laddersOf(mods, { baseItems })).toEqual([PLAIN])
      expect(laddersOf({ OTHER }, { baseItems })).toEqual([])
    })

    it.each([
      ['a mod that only an essence adds', {}],
      ['a mod that an essence adds here, and that rolls on other items', { belt: 1 }],
    ])('%s', (_, byTag) => {
      const OTHER = life('Essences', 40, text, { spawn_weights: weights(byTag) })
      const essences = { Essence: { mods: { Ring: 'OTHER' } } }
      expect(laddersOf({ OTHER, LOW, HIGH }, { essences })).toEqual([PLAIN])
    })
  })

  describe('leaves out a list in doubt', () => {
    const reasonFor = (mods, rest) => {
      const { file, report } = pack({ mods, ...rest })
      return { ladders: read(file, 'Iron Ring', 'life'), unsure: report.unsure, worst: report.worst }
    }
    it('when one name has two ranges', () => {
      expect(reasonFor({ LOW, HIGH: { ...HIGH, name: 'Hale' } })).toEqual({
        ladders: [],
        unsure: { 'one name at two ranges': 1 },
        worst: ['prefix Life: 1'],
      })
    })
    it('when two mods with the same stats have the same level', () => {
      const TWIN = life('Fecund', 30, '+(30-39) to maximum Life')
      expect(reasonFor({ TWIN, LOW, HIGH })).toEqual({
        ladders: [],
        unsure: { 'two mods at the same level': 1 },
        worst: ['prefix Life: 1'],
      })
    })
    /** With the first stat of the mod, which can be another one than the stat of the list. */
    const sized = (of, min, max) => ({ ...of, stats: [{ id: 'first', min, max }] })
    const TOP = life('Rotund', 40, '+(30-39) to maximum Life')

    it('when the first number of a mod has another order than its level', () => {
      const mana = (name, level, text) => life(name, level, text, { groups: ['Mana'] })
      const beside = { A: mana('Azure', 30, '+(5-6) to maximum Mana'), B: mana('Beryl', 10, '+(3-4) to maximum Mana') }
      const mods = { LOW: sized(LOW, 10, 15), HIGH: sized(HIGH, 21, 30), TOP: sized(TOP, 16, 20), ...beside }
      const { file, report } = pack({ mods })
      expect(read(file, 'Iron Ring', 'life')).toEqual([])
      expect(read(file, 'Iron Ring', 'mana')).toMatchObject([{ tiers: [{ 1: 'Azure' }, { 1: 'Beryl' }] }])
      expect(report.unsure).toEqual({ 'its first number has another order than its level': 1 })
    })

    it.each([
      ['goes up with the level', [10, 15], [16, 20], [21, 30]],
      ['is the same on two levels', [10, 15], [16, 20], [16, 20]],
      ['gets more negative with the level', [-22, -18], [-28, -23], [-36, -32]],
      ['is missing on one mod', [16, 20], undefined, [21, 30]],
    ])('but not when it %s', (_, low, high, top) => {
      const withFirst = (of, range) => (range ? sized(of, ...range) : of)
      const mods = { TOP: withFirst(TOP, top), LOW: withFirst(LOW, low), HIGH: withFirst(HIGH, high) }
      const { ladders, unsure } = reasonFor(mods)
      expect(ladders[0].tiers.map(([, name]) => name)).toEqual(['Rotund', 'Robust', 'Hale'])
      expect(unsure).toEqual({})
    })

    it('when the roll of one tier cannot be read', () => {
      const translations = [{ ids: ['life'], trade_stats: [{ id: 'explicit.life' }] }]
      const ODD = life('Odd', 40, 'Much Life', { stats: [{ id: 'life' }] })
      const { file, report } = pack({ mods: { ODD, LOW, HIGH }, translations })
      expect(read(file, 'Iron Ring', 'life')).toEqual([])
      expect(report).toMatchObject({ unread: 1, unsure: { 'a roll that cannot be read': 1 } })
    })
    it('when two bases of one name disagree', () => {
      const sash = { ...RING, tags: ['belt', 'default'] }
      const BELTS = { ...HIGH, spawn_weights: weights({ belt: 1 }) }
      expect(reasonFor({ LOW, BELTS }, { baseItems: { RING, sash } })).toMatchObject({
        ladders: [],
        unsure: { 'two bases of one name': 1 },
      })
      expect(reasonFor({ LOW, BELTS }, { baseItems: { RING, twin: RING } }).unsure).toEqual({})
    })
  })

  describe('gives no tiers to a base that changes its mods', () => {
    const like = (id, text) => ({
      baseItems: { RING: { ...RING, implicits: [id] }, GOLD },
      mods: { LOW, HIGH, [id]: mod('unique', { text, spawn_weights: [] }) },
    })
    it.each([
      ['their rolls', 'poe1', 'RingScaled', '-1 Suffix Modifier allowed\n50% increased Prefix Modifier magnitudes'],
      ['them into others', 'poe2', 'HandWrapsImplicit1', 'Turns mods into others'],
      ['their number, with those of another class', 'poe2', 'ItemCanAlsoRollRingMods', 'Can roll Ring Modifiers'],
    ])('%s', (_, game, id, text) => {
      const { file } = pack({ game, ...like(id, text) })
      expect(read(file, 'Iron Ring', 'life')).toEqual([])
      expect(read(file, 'Gold Ring', 'life')).toEqual([PLAIN])
    })
  })

  it('shares a set between bases with the same mods, and keeps a base without tiers', () => {
    const { file } = pack({ mods: { LOW, HIGH }, baseItems: { RING, GOLD, BELT } })
    expect(file.bases['Gold Ring']).toEqual(file.bases['Iron Ring'])
    expect(file.sets).toHaveLength(2)
    expect(file.sets[file.bases.Rope[1]]).toEqual({})
  })
})

const readJson = (url) => JSON.parse(fs.readFileSync(new URL(url, import.meta.url), 'utf8'))
function readPiece(game) {
  const { mods, texts, translations, modHashes, ...rest } = readJson(`./test-data/tiers-${game}.json`)
  const readMod = ([id, { affix, spawn_weights, stats, ...fields }]) => [
    id,
    mod(affix === 'p' ? 'prefix' : 'suffix', {
      ...fields,
      spawn_weights: Object.entries(spawn_weights).map(([tag, weight]) => ({ tag, weight })),
      stats: stats.map((stat) => ({ id: stat })),
    }),
  ]
  return {
    ...rest,
    texts,
    modHashes: new Map(modHashes),
    mods: Object.fromEntries(Object.entries(mods).map(readMod)),
    translations: translations.map(([ids, siteIds]) => ({ ids, trade_stats: siteIds.map((id) => ({ id })) })),
  }
}
const packed = Object.fromEntries(
  ['poe1', 'poe2'].map((game) => {
    const { sources } = setup({ game, ...readPiece(game) })
    return [game, packTiers(sources, createStatIndex(sources)).file]
  }),
)

describe('packTiers on a piece of the real data', () => {
  it.each([
    ['poe2', 'Ruby Ring', 'stat_3299347043', 8, [1, 'Virile', 54, 120, 139]],
    ['poe2', 'Fur Plate', 'stat_3299347043', 13, [1, 'Prime', 80, 225, 250]],
    ['poe2', 'Ruby Ring', 'stat_1573130764', 9, [1, 'Cremating', 75, 31, 37]],
    ['poe1', 'Ruby Ring', 'stat_3299347043', 8, [1, 'Virile', 44, 100, 114]],
  ])('%s %s %s', (game, base, stat, count, best) => {
    const [plain] = read(packed[game], base, stat)
    expect(plain.tiers).toHaveLength(count)
    expect(plain.tiers[0].slice(0, 5)).toEqual(best)
  })

  it('averages the two rolls of a stat', () => {
    const [{ tiers }] = read(packed.poe2, 'Ruby Ring', 'stat_1573130764')
    expect(tiers[1]).toEqual([2, 'Blasting', 65, 26.5, 30, '20–24 · 33–36'])
  })

  // Copied items with "(Tier: N)", from the test data of other tools. Their place in the whole group is another one,
  // apart from Layered Vest's, where the mod in between is a rune's. The sceptre's text has a minimum of 17, under
  // today's 18 to 23, so it is from an older version of the game. Its value here is the lowest of today.
  it.each([
    ['poe1', 'Void Sceptre', 'stat_2469416729', 5, 'Freezing', 26.5],
    ['poe2', 'Soldier Cuirass', 'stat_1692879867', 3, 'of Allaying', -48],
    ['poe2', 'Layered Vest', 'stat_3299347043', 11, 'Sanguine', 38],
    ['poe2', 'Transcendent Life Flask', 'stat_2503377690', 1, 'Bubbling', 29],
  ])('agrees with a copied %s %s: %s T%i %s', (game, base, stat, number, name, value) => {
    const tiers = read(packed[game], base, stat).flatMap((ladder) => ladder.tiers.filter((tier) => tier[0] === number))
    const [, , , min, max] = tiers.find((tier) => tier[1] === name) ?? []
    expect(min).toBeLessThanOrEqual(value)
    expect(max).toBeGreaterThanOrEqual(value)
  })

  it('has the 8 tiers of attack speed on a PoE1 weapon', () => {
    const [{ tiers }] = read(packed.poe1, 'Void Sceptre', 'stat_210067635')
    expect(tiers).toHaveLength(8)
    expect(tiers[0]).toEqual([1, 'of Celebration', 77, 26, 27, '26–27'])
  })

  it.each([
    ['fire', 'stat_3372524247', 'stat_3914021960'],
    ['chaos', 'stat_2923486259', 'stat_1902595112'],
  ])('gives a PoE1 helmet the %s resistance of nearby enemies only under its own stat', (_, own, ofEnemies) => {
    const sources = read(packed.poe1, 'Hubris Circlet', own).map(({ source }) => source)
    expect(sources).toContain(undefined)
    expect(sources).not.toContain('Delve')
    const enemies = read(packed.poe1, 'Hubris Circlet', ofEnemies)
    expect(enemies.map(({ source }) => source)).toContain('Delve')
    expect(enemies.filter((ladder) => ladder.with)).toEqual([])
  })

  it('agrees with every tier label and range of the saved listings', () => {
    const average = (magnitudes, end) =>
      Math.round((magnitudes.reduce((sum, roll) => sum + Number(roll[end]), 0) / magnitudes.length) * 10_000) / 10_000
    const misses = []
    let checked = 0
    for (const [dir, game] of [
      ['poe1', 'poe1'],
      ['poe2', 'poe2'],
      ['poe2-legacy', 'poe2'],
    ]) {
      const { result } = readJson(`../../packages/trade-extension/test/fixtures/${dir}/fetch-response.json`)
      for (const { item } of result) {
        for (const { hash, mods } of item.explicitMods ?? []) {
          const stat = /^stat\.(?:explicit|fractured)\.(.+)$/.exec(hash)?.[1]
          // P0 is a mod without a real tier
          for (const { name, tier, magnitudes } of mods.filter((own) => stat && /^[PS][1-9]\d*$/.test(own.tier))) {
            checked++
            const label = `${item.baseType} ${stat} ${tier} ${name}`
            const ladders = read(packed[game], item.baseType, stat).filter(
              ({ affix }) => affix === tier[0].toLowerCase(),
            )
            const wanted = [Number(tier.slice(1)), name, average(magnitudes, 'min'), average(magnitudes, 'max')]
            const isWanted = ([number, own, , min, max]) => `${[number, own, min, max]}` === `${wanted}`
            if (!ladders.some(({ tiers }) => tiers.some(isWanted))) misses.push(label)
          }
        }
      }
    }
    expect(misses).toEqual([])
    expect(checked).toBeGreaterThan(50)
  })
})

describe('the affixes of the file', () => {
  const affixesOf = (mods, rest = {}) => {
    const { stats, byLeaf } = pack({ baseItems: { RING, BELT }, mods, ...rest }).file.affixes
    const named = (places) => places.map((at) => stats[at])
    return Object.fromEntries(Object.entries(byLeaf).map(([leaf, { p, s }]) => [leaf, { p: named(p), s: named(s) }]))
  }

  it('says for each type of item which stats its prefixes and suffixes give', () => {
    const mana = (type, tag) => mod(type, { text: '+(1-9) to maximum Mana', spawn_weights: weights({ [tag]: 1 }) })
    expect(affixesOf({ LOW, A: mana('suffix', 'ring'), B: mana('prefix', 'belt') })).toEqual({
      'accessory.belt': { p: ['mana'], s: [] },
      'accessory.ring': { p: ['life'], s: ['mana'] },
    })
  })

  it('has a stat in both when a prefix and a suffix give it', () => {
    const suffix = { ...LOW, generation_type: 'suffix' }
    expect(affixesOf({ LOW, suffix })['accessory.ring']).toEqual({ p: ['life'], s: ['life'] })
  })

  it('lets a base that changes its mods only add stats, not change what the other bases of its type have', () => {
    const gloves = (name, implicits) => released('Gloves', { name, implicits, tags: ['gloves', 'default'] })
    const ofFists = (text) => mod('suffix', { text, spawn_weights: weights({}) })
    const mods = {
      LOW: life('Hale', 1, LOW.text, { spawn_weights: weights({ gloves: 1 }) }),
      HandWrapsLife: ofFists(LOW.text),
      HandWrapsMana: ofFists('+(1-9) to maximum Mana'),
      HandWrapsImplicit1: mod('unique', {}),
    }
    // The odd one first: the order must not matter.
    const baseItems = { A: gloves('Fists of Stone', ['HandWrapsImplicit1']), B: gloves('Plain Gloves', []) }
    expect(affixesOf(mods, { game: 'poe2', baseItems })['armour.gloves']).toEqual({ p: ['life'], s: ['mana'] })
  })

  it('has the stats without a number, which have no tiers, and leaves out implicits', () => {
    const texts = { 'explicit.frozen': 'Cannot be Frozen', 'explicit.life': LIFE, 'implicit.life': LIFE }
    const mods = {
      A: mod('suffix', { text: 'Cannot be Frozen', spawn_weights: onRings }),
      B: mod('corrupted', { text: LOW.text, spawn_weights: onRings }),
    }
    expect(affixesOf(mods, { texts })['accessory.ring']).toEqual({ p: [], s: ['frozen'] })
  })
})

describe('findTierLosses', () => {
  /** A file with this many bases, stats, and tiers in all. */
  const file = (bases, stats, tiers) => ({
    stats: Array.from({ length: stats }, (_, i) => `stat_${i}`),
    ladders: [{ affix: 'p', tiers: Array.from({ length: tiers / bases }, (_, i) => [i + 1, 'Hale', 1, 1, 2, '1–2']) }],
    sets: [{ 0: [0] }, {}],
    bases: Object.fromEntries([
      ...Array.from({ length: bases }, (_, i) => [`Base ${i}`, [null, 0]]),
      ['Coin', [null, 1]],
    ]),
  })
  const last = file(100, 100, 9000)

  it('says nothing when little is gone, and without a last file', () => {
    expect(findTierLosses(last, file(90, 90, 4500))).toEqual([])
    expect(findTierLosses(undefined, last)).toEqual([])
  })
  it('compares the prefixes and suffixes only when the last file has them', () => {
    const affixes = (count) => ({ affixes: { stats: Array(count).fill('stat'), byLeaf: {} } })
    expect(findTierLosses(last, { ...last, ...affixes(5) })).toEqual([])
    expect(findTierLosses({ ...last, ...affixes(100) }, { ...last, ...affixes(95) })).toEqual([])
    expect(findTierLosses({ ...last, ...affixes(100) }, last)).toEqual(['affixes: 100 last time, 0 now'])
  })
  it.each([
    ['bases', file(80, 100, 8000), 'bases: 100 last time, 80 now'],
    ['stats', file(100, 89, 9000), 'stats: 100 last time, 89 now'],
    ['tiers', file(100, 100, 4000), 'tiers: 9000 last time, 4000 now'],
  ])('says when too many %s are gone', (_, next, line) => {
    expect(findTierLosses(last, next)).toEqual([line])
  })
})
