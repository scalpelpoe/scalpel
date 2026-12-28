import { describe, expect, it } from 'vitest'
import { skippedFamilies } from './skipped.mjs'
import { base, mod, setup, weights } from './test-setup.mjs'

const RING = base('Ring', { tags: ['ring', 'default'] })

function skipped({ game = 'poe1', mods, texts, ...rest }) {
  const { sources, index } = setup({ game, mods, texts, baseItems: { RING }, ...rest })
  return skippedFamilies(sources, index)
}

describe('skippedFamilies', () => {
  it('groups the mods nothing places by their id, with their stats', () => {
    const found = skipped({
      texts: { 'explicit.A': 'A', 'fractured.A': 'A', 'explicit.B': 'B', 'explicit.C': 'C' },
      mods: {
        Life1: mod('prefix', { text: 'A', spawn_weights: weights({ ring: 1 }) }),
        // No source, but its stat rolls on rings
        Odd1: mod('prefix', { text: 'A', spawn_weights: weights({}) }),
        Odd2__: mod('prefix', { text: 'A', spawn_weights: weights({}) }),
        Strange: mod('suffix', { text: 'B', spawn_weights: weights({}) }),
        // Its stat isn't on the site
        NotListed: mod('suffix', { text: 'D', spawn_weights: weights({}) }),
        // Belongs to a unique, not to a base
        SomeUnique1: mod('unique', { text: 'C', spawn_weights: [] }),
      },
    })
    expect(found).toEqual([
      { family: 'Odd', domain: 'item', type: 'prefix', mods: 2, ids: ['explicit.A', 'fractured.A'], shared: true },
      { family: 'Strange', domain: 'item', type: 'suffix', mods: 1, ids: ['explicit.B'], shared: false },
    ])
  })

  it('leaves out what a unique has', () => {
    const found = skipped({
      texts: { 'explicit.A': 'A' },
      mods: { A: mod('prefix', { text: 'A', spawn_weights: weights({}) }) },
      uniques: [{ name: 'U', bases: ['Ring'], lines: ['A'] }],
    })
    expect(found).toEqual([])
  })

  it('leaves out a mod with weights of 0 only when the items they name have its stats already', () => {
    const roll = (text) => mod('prefix', { text, spawn_weights: weights({ ring: 1 }) })
    const old = (text, byTag) => mod('prefix', { text, spawn_weights: weights(byTag) })
    const BELT = base('Belt', { tags: ['belt', 'default'] })
    const found = skipped({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B' },
      mods: {
        Roll: roll('A'),
        Same: old('A', { ring: 0 }),
        OnBelts: old('A', { belt: 0 }),
        OnBoth: old('A', { ring: 0, belt: 0 }),
        NoSuchTag: old('A', { grants_support: 0 }),
        // Says that jewels can't have it, not that they had it
        NotJewels: { ...old('A', { jewel: 0, ring: 0 }), domain: 'unveiled' },
        NowhereElse: old('B', { ring: 0 }),
      },
      baseItems: { RING, BELT },
    })
    expect(found.map(({ family }) => family)).toEqual(['NoSuchTag', 'NowhereElse', 'OnBelts', 'OnBoth'])
  })

  it('keeps an older copy of a mod that rolls: its item can be another one', () => {
    const life = (byTag) => mod('prefix', { text: 'A', groups: ['Life'], spawn_weights: weights(byTag) })
    const found = skipped({ texts: { 'explicit.A': 'A' }, mods: { New1: life({ ring: 1 }), Old1: life({}) } })
    expect(found.map(({ family }) => family)).toEqual(['Old'])
  })

  it('leaves out a ward mod that no base has the tags for, but keeps any other mod like it', () => {
    const onNoBase = [
      { tag: 'ring', weight: 0 },
      { tag: 'default', weight: 1 },
    ]
    const found = skipped({
      texts: { 'explicit.A': 'A', 'explicit.B': 'B', 'explicit.C': 'C' },
      mods: {
        LocalIncreasedWard11: mod('prefix', { text: 'A', spawn_weights: onNoBase }),
        LocalIncreasedWardPercent8: mod('prefix', { text: 'B', spawn_weights: weights({ voyage: 1 }) }),
        Life1: mod('prefix', { text: 'C', spawn_weights: onNoBase }),
      },
    })
    expect(found.map(({ family }) => family)).toEqual(['Life', 'LocalIncreasedWardPercent'])
  })

  it('leaves out jewel and flask mods without a place, but no tincture mod', () => {
    const none = (domain) => mod('prefix', { domain, text: 'A', spawn_weights: weights({}) })
    const mods = { J: none('jewel'), E: none('abyss_jewel'), F: none('flask'), T: none('tincture') }
    // Not searched, so still open
    mods.FlaskBuffCastSpeedWhileHealing1 = none('flask')
    const found = skipped({ texts: { 'explicit.A': 'A' }, mods })
    expect(found.map(({ family }) => family)).toEqual(['FlaskBuffCastSpeedWhileHealing', 'T'])
  })

  it('takes no page of poedb for proof that a mod is gone', () => {
    const mods = {
      FireDelve1: mod('prefix', { text: 'A', spawn_weights: weights({}) }),
      ColdDelve1: mod('prefix', { text: 'B', spawn_weights: weights({}) }),
    }
    const texts = { 'explicit.A': 'A', 'explicit.B': 'B' }
    expect(skipped({ texts, mods, slots: { delve: { FireDelve1: ['Ring'] } } })).toMatchObject([
      { family: 'ColdDelve' },
    ])
  })

  it('leaves out bench mods the bench no longer has', () => {
    const found = skipped({
      texts: { 'crafted.A': 'A' },
      mods: { Craft1: mod('prefix', { domain: 'crafted', text: 'A' }) },
    })
    expect(found).toEqual([])
  })

  it('lists the mods of a domain it does not know, but not those of monsters', () => {
    const found = skipped({
      texts: { 'explicit.A': 'A' },
      mods: {
        Horror: mod('prefix', { domain: 'monster', text: 'A' }),
        NewLeague: mod('prefix', { domain: 'new_league', text: 'A' }),
      },
    })
    expect(found.map(({ family }) => family)).toEqual(['NewLeague'])
  })
})
