import { describe, expect, it } from 'vitest'
import { explainMissing } from './accounting.mjs'
import { base, mod, setup, weights } from './test-setup.mjs'

const RING = base('Ring', { tags: ['ring', 'default'] })
/** A mod of the masters that left the game. */
const old = (text, fields) => mod('prefix', { text, spawn_weights: weights({}), ...fields })
const never = (text, fields) => mod('prefix', { text, spawn_weights: weights({}), ...fields })

function explain({ game, texts, mods }) {
  const { sources, index } = setup({ game, texts, mods, baseItems: { RING } })
  const reasons = explainMissing(Object.keys(texts), sources, index)
  return Object.fromEntries([...reasons].map(([id, { reason }]) => [id, reason]))
}

describe('explainMissing', () => {
  it('knows the retired sections', () => {
    expect(explain({ texts: { 'crucible.mod_1': 'A', 'scourge.stat_1': 'B' }, mods: {} })).toEqual({
      'crucible.mod_1': 'retired-section',
      'scourge.stat_1': 'retired-section',
    })
  })

  it('calls a stat legacy only when every mod that carries it is retired', () => {
    const texts = { 'explicit.A': 'A', 'explicit.B': 'B' }
    const mods = { ToraMasterVendorItem: old('A'), HakuMasterVendorItem: old('B'), NeverB: never('B') }
    expect(explain({ texts, mods })).toEqual({ 'explicit.A': 'legacy' })
  })

  it('does not explain a stat that no mod carries', () => {
    expect(explain({ texts: { 'explicit.A': 'A' }, mods: {} })).toEqual({})
  })

  it('knows the mods of items that left the game, but takes no monster for a reason', () => {
    const mods = { W: never('A', { domain: 'watchstone' }), M: never('B', { domain: 'monster' }) }
    // The site has a stat because an item had it
    expect(explain({ texts: { 'explicit.A': 'A', 'explicit.B': 'B' }, mods })).toEqual({ 'explicit.A': 'other-thing' })
  })

  it('does not take a monster as the reason when an item has the stat too', () => {
    const mods = {
      M1: never('A', { domain: 'monster' }),
      ToraMasterVendorItem: old('A'),
      M2: never('B', { domain: 'monster' }),
      SomeUnique1: mod('unique', { text: 'B', spawn_weights: [] }),
    }
    // Nothing says why the site has B as an enchantment
    expect(explain({ texts: { 'explicit.A': 'A', 'enchant.B': 'B' }, mods })).toEqual({ 'explicit.A': 'legacy' })
  })

  it('knows that only prefixes and suffixes can be fractured, and only bench mods crafted', () => {
    const texts = { 'fractured.A': 'A', 'crafted.A': 'A', 'crafted.B': 'B', 'fractured.C': 'C' }
    const mods = {
      SomeUnique1: mod('unique', { text: 'A', spawn_weights: [] }),
      Rolls: mod('prefix', { text: 'B' }),
    }
    expect(explain({ texts, mods })).toEqual({ 'fractured.A': 'legacy', 'crafted.A': 'legacy', 'crafted.B': 'legacy' })
  })

  it('does not take the prefix of an item as a reason for an implicit', () => {
    const texts = { 'implicit.A': 'A', 'implicit.B': 'B' }
    const mods = {
      Rolls: mod('prefix', { text: 'A' }),
      HakuMasterVendorItem: mod('corrupted', { text: 'A', spawn_weights: weights({}) }),
      NeverRolls: never('B'),
    }
    expect(explain({ texts, mods })).toEqual({ 'implicit.A': 'legacy' })
  })

  it('knows that a stat has left a section when every mod with it has a place in another one', () => {
    const texts = { 'explicit.A': 'A', 'explicit.B': 'B', 'implicit.A': 'A', 'implicit.B': 'B' }
    const implicit = (text) => mod('eater_of_worlds_implicit', { text })
    const mods = { A: implicit('A'), B: implicit('B'), Unknown: mod('odd', { text: 'B', spawn_weights: [] }) }
    expect(explain({ texts, mods })).toMatchObject({ 'explicit.A': 'legacy' })
    expect(explain({ texts, mods })).not.toHaveProperty(['explicit.B'])
  })

  it('does not explain a fractured stat while the explicit one is not', () => {
    const texts = { 'explicit.A': 'A', 'fractured.A': 'A' }
    expect(explain({ texts, mods: {} })).toEqual({})
  })

  it('knows that only augments have rune stats', () => {
    expect(explain({ game: 'poe2', texts: { 'rune.A': 'A', 'explicit.A': 'A' }, mods: {} })).toEqual({
      'rune.A': 'legacy',
    })
  })

  it('takes no eldritch implicit, crucible tree or scourge mod for a reason in a section that never lists them', () => {
    const texts = { 'enchant.A': 'A', 'enchant.B': 'B', 'explicit.B': 'B', 'explicit.C': 'C', 'crucible.B': 'B' }
    const lab = (text) => mod('enchantment', { text })
    const tree = (text) => mod('crucible_tree', { text })
    const mods = {
      Lab: lab('A'),
      Eldritch: mod('eater_of_worlds_implicit', { text: 'A' }),
      Tree: tree('B'),
      Scourge: mod('scourge_detriment', { text: 'C' }),
    }
    expect(explain({ texts, mods })).toEqual({ 'enchant.A': 'legacy', 'crucible.B': 'retired-section' })
  })

  it('looks at the text of a stat that only crucible or scourge mods have', () => {
    const texts = { 'explicit.A': 'Grace has #% reduced Reservation', 'fractured.B': 'B', 'explicit.B': 'B' }
    const mods = {
      T: mod('crucible_tree', { text: 'Grace has #% reduced Reservation' }),
      U: mod('crucible_tree', { text: 'B' }),
    }
    expect(explain({ texts, mods })).toEqual({ 'explicit.A': 'legacy' })
  })

  it('explains only the option that a mod names', () => {
    const texts = { 'explicit.stat_1|1': 'Has A', 'explicit.stat_1|2': 'Has B' }
    expect(explain({ texts, mods: { ToraMasterVendorItem: old('Has A') } })).toEqual({ 'explicit.stat_1|1': 'legacy' })
  })

  it('knows a stat without a mod by the text that curated.mjs names', () => {
    const texts = { 'enchant.A': 'Does not consume Sextant Uses', 'explicit.B': 'Does not consume Sextant Uses' }
    expect(explain({ texts, mods: {} })).toEqual({ 'enchant.A': 'other-thing' })
  })
})
