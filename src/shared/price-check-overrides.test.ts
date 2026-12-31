import { describe, expect, it } from 'vitest'
import {
  entryAtScope,
  isOverridable,
  overrideTarget,
  sameOverride,
  winningOverride,
  type OverrideScope,
  type PriceCheckOverride,
} from './price-check-overrides'

const base: OverrideScope = { kind: 'base', value: 'Two-Stone Ring' }
const rings: OverrideScope = { kind: 'class', value: 'Rings' }
const all: OverrideScope = { kind: 'all', value: '' }
const scopes = [base, rings, all]

const at = (scope: OverrideScope, enabled: boolean, over: Partial<PriceCheckOverride> = {}): PriceCheckOverride => ({
  scope: scope.kind,
  value: scope.value,
  id: 'explicit.life',
  enabled,
  ...over,
})

describe('isOverridable', () => {
  it('covers rows and chips', () => {
    for (const type of ['explicit', 'misc', 'socket', 'defence', 'weapon', 'map', 'gem']) {
      expect(isOverridable({ type })).toBe(true)
    }
  })

  it('leaves out timeless chips and random supports', () => {
    expect(isOverridable({ type: 'timeless' })).toBe(false)
    expect(isOverridable({ type: 'explicit', randomSupport: true })).toBe(false)
  })
})

describe('overrideTarget', () => {
  it('tells the item level chip apart from the rows that share its id', () => {
    const f = (type: string, text: string) => overrideTarget({ id: 'misc.ilvl', type, text }).id
    expect(f('misc', 'ilvl: 84')).toBe('misc.ilvl')
    expect(f('gem', 'Item Level')).toBe('misc.synthetic_ilvl')
    expect(f('gem', 'Mercenary Level')).toBe('misc.mercenary_level')
  })

  it('carries the option', () => {
    expect(overrideTarget({ id: 'enchant.x', type: 'enchant', text: 'x', option: 3 })).toEqual({
      id: 'enchant.x',
      option: 3,
    })
    expect(overrideTarget({ id: 'explicit.life', type: 'explicit', text: 'x' })).toEqual({ id: 'explicit.life' })
  })
})

describe('overrideTarget for Ultimatum rows', () => {
  it('drops the option, so one override covers every challenge', () => {
    const f = { id: 'ultimatum.challenge', type: 'ultimatum', text: 'Challenge', option: 'Exterminate' }
    expect(overrideTarget(f)).toEqual({ id: 'ultimatum.challenge' })
  })
})

describe('winningOverride', () => {
  const life = { id: 'explicit.life' }

  it('takes the narrowest scope, whatever order they were saved in', () => {
    const entries = [at(all, true), at(rings, false), at(base, true)]
    expect(winningOverride({ scopes, entries }, life)).toEqual(at(base, true))
    expect(winningOverride({ scopes, entries: entries.slice(0, 2) }, life)).toEqual(at(rings, false))
    expect(winningOverride({ scopes, entries: entries.slice(0, 1) }, life)).toEqual(at(all, true))
  })

  it('ignores other filters and scopes the item is not in', () => {
    const boots: OverrideScope = { kind: 'class', value: 'Boots' }
    expect(winningOverride({ scopes, entries: [at(boots, true)] }, life)).toBeUndefined()
    expect(winningOverride({ scopes, entries: [at(all, true, { id: 'explicit.mana' })] }, life)).toBeUndefined()
  })

  it('lets an entry without an option cover a row that has one', () => {
    const pin = at(rings, false)
    expect(winningOverride({ scopes, entries: [pin] }, { ...life, option: 3 })).toBe(pin)
  })

  it('prefers the exact option at the same scope, but scope still comes first', () => {
    const exact = at(rings, true, { option: 3 })
    expect(winningOverride({ scopes, entries: [at(rings, false), exact] }, { ...life, option: 3 })).toBe(exact)
    const narrower = at(base, false)
    expect(winningOverride({ scopes, entries: [exact, narrower] }, { ...life, option: 3 })).toBe(narrower)
  })

  it('does not apply one option to another', () => {
    const entries = [at(rings, true, { option: 3 })]
    expect(winningOverride({ scopes, entries }, { ...life, option: 4 })).toBeUndefined()
    expect(entryAtScope(entries, rings, life)).toBeUndefined()
  })
})

describe('sameOverride', () => {
  it('compares the filter and scope, not the choice', () => {
    expect(sameOverride(at(rings, true), at(rings, false, { text: 'x' }))).toBe(true)
    expect(sameOverride(at(rings, true), at(base, true))).toBe(false)
    expect(sameOverride(at(rings, true), at(rings, true, { option: 3 }))).toBe(false)
  })
})
