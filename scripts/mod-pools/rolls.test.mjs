import { describe, expect, it } from 'vitest'
import { rollsOf } from './rolls.mjs'
import { mod, setup } from './test-setup.mjs'

const read = (texts, text) => {
  const { sources, index } = setup({ texts, mods: { M: mod('prefix', { text }) } })
  return Object.fromEntries(rollsOf('M', sources, index))
}

describe('rollsOf', () => {
  it('averages a stat with two numbers, and shows both ranges', () => {
    const texts = { 'explicit.stat_1': 'Adds # to # Fire Damage to Attacks' }
    expect(read(texts, 'Adds (20-24) to (33-36) [Fire] damage to [Attack|Attacks]')).toEqual({
      stat_1: { min: 26.5, max: 30, text: '20–24 · 33–36' },
    })
  })
  it('takes numbers as the site shows them', () => {
    const texts = { 'explicit.stat_1': '# Life Regeneration per second' }
    expect(read(texts, '(23.1-29) Life Regeneration per second').stat_1).toMatchObject({ min: 23.1, max: 29 })
  })
  it('is negative where the site has the opposite wording', () => {
    const texts = { 'explicit.stat_1': '#% increased Duration of Bleeding on You' }
    expect(read(texts, '(55-51)% reduced Duration of [Bleeding] on You').stat_1).toEqual({
      min: -55,
      max: -51,
      text: '-55 to -51',
    })
  })
  it("reads a negative roll in the site's own wording", () => {
    const texts = { 'explicit.stat_1': '#% to Fire Resistance' }
    for (const text of ['-(20-15)% to Fire Resistance', '(-20--15)% to Fire Resistance']) {
      expect(read(texts, text).stat_1).toEqual({ min: -20, max: -15, text: '-20 to -15' })
    }
  })
  it('takes "+#" of the site as the plain number', () => {
    const texts = { 'explicit.stat_1': '+#% to Fire Resistance' }
    expect(read(texts, '+(12-15)% to Fire Resistance').stat_1).toMatchObject({ min: 12, max: 15 })
  })
  it('gives each stat of a hybrid its own range', () => {
    const texts = { 'explicit.stat_1': '#% increased Armour', 'explicit.stat_2': '# to maximum Life' }
    expect(read(texts, '(39-42)% increased Armour\n+(42-49) to maximum Life')).toMatchObject({
      stat_1: { min: 39, max: 42 },
      stat_2: { min: 42, max: 49 },
    })
  })
  it('reads a stat written over several lines', () => {
    const texts = { 'explicit.stat_1': '#% increased Armour\nCannot be Frozen' }
    expect(read(texts, '(39-42)% increased Armour\nCannot be Frozen').stat_1).toMatchObject({ min: 39, max: 42 })
  })
  it('reads a fixed value', () => {
    expect(read({ 'explicit.stat_1': '#% increased Movement Speed' }, '30% increased Movement Speed').stat_1).toEqual({
      min: 30,
      max: 30,
      text: '30',
    })
  })
  it('ignores a number that the site has in its own text', () => {
    const texts = { 'explicit.stat_1': '#% increased Damage per 10 Strength' }
    expect(read(texts, '(2-3)% increased Damage per 10 Strength').stat_1).toMatchObject({ min: 2, max: 3 })
  })
  it('rounds away floating point noise', () => {
    const texts = { 'explicit.stat_1': 'Adds # to # Fire Damage' }
    expect(read(texts, 'Adds (0.1-0.2) to (0.2-0.4) Fire Damage').stat_1).toMatchObject({ min: 0.15, max: 0.3 })
  })
  it('leaves out a stat without a number, and one it cannot read', () => {
    expect(read({ 'explicit.stat_1': 'Cannot be Frozen' }, 'Cannot be Frozen')).toEqual({})
    expect(read({ 'explicit.stat_1': '# # # Test' }, '1 2 3 Test')).toEqual({})
    expect(read({ 'explicit.stat_1': '# and # Test' }, '1 and 2 Test')).toEqual({})
  })
  it('leaves out lines that give one stat different numbers', () => {
    const texts = { 'explicit.stat_1': '# to maximum Life' }
    expect(read(texts, '+10 to maximum Life\n+20 to maximum Life')).toEqual({})
  })
  it("leaves out a line with another number than the site's own", () => {
    const texts = { 'explicit.stat_1': '#% increased Damage per 10 Strength' }
    expect(read(texts, '(2-3)% increased Damage per 5 Strength')).toEqual({})
  })
  it('takes a line that is only plural when asked to', () => {
    const texts = { 'explicit.stat_1': 'Life Flasks gain # Charge every 3 seconds' }
    const { sources, index } = setup({
      texts,
      mods: { M: mod('unique', { text: 'Life Flasks gain (0-3) Charges every 3 seconds', stats: [{ id: 's' }] }) },
      translations: [{ ids: ['s'], trade_stats: [{ id: 'explicit.stat_1' }] }],
    })
    expect(rollsOf('M', sources, index).size).toBe(0)
    expect(rollsOf('M', sources, index, { isLoose: true }).get('stat_1')).toMatchObject({ min: 0, max: 3 })
  })
  it('leaves out a stat that the site words with "-#"', () => {
    const texts = { 'explicit.stat_1': '-# to Total Mana Cost of Skills' }
    expect(read(texts, '-(8-5) to Total Mana Cost of Skills')).toEqual({})
  })
})
