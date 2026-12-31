// src/main/learning/price-check-overrides.test.ts
import type { PriceCheckOverride } from '@shared/price-check-overrides'
import { describe, expect, it } from 'vitest'
import { migratePins, type PriceCheckOverridePersistence, PriceCheckOverrideStore } from './price-check-overrides'

function fakePersistence(initial: unknown = []): PriceCheckOverridePersistence & { data: unknown; saves: number } {
  const p = {
    data: initial,
    saves: 0,
    load: () => p.data,
    save: (entries: PriceCheckOverride[]) => {
      p.data = entries
      p.saves++
    },
  }
  return p
}

const entry = (over: Partial<PriceCheckOverride> = {}): PriceCheckOverride => ({
  scope: 'class',
  value: 'Rings',
  id: 'explicit.life',
  enabled: true,
  ...over,
})

describe('PriceCheckOverrideStore', () => {
  it('replaces rather than duplicates an entry for the same filter and scope', () => {
    const p = fakePersistence()
    const store = new PriceCheckOverrideStore(p)
    store.set(entry())
    store.set(entry({ enabled: false }))
    expect(store.all()).toEqual([entry({ enabled: false })])
    expect(new PriceCheckOverrideStore(p).all()).toEqual([entry({ enabled: false })])
  })

  it('keeps entries that differ by option or scope apart', () => {
    const store = new PriceCheckOverrideStore(fakePersistence())
    store.set(entry())
    store.set(entry({ option: 1 }))
    store.set(entry({ option: 2 }))
    store.set(entry({ scope: 'all', value: '' }))
    expect(store.all()).toHaveLength(4)
  })

  it('caps the saved text at 200 characters', () => {
    const store = new PriceCheckOverrideStore(fakePersistence())
    store.set(entry({ text: 'x'.repeat(250) }))
    expect(store.all()[0].text).toHaveLength(200)
  })

  it('returns only the entries at the given scopes', () => {
    const store = new PriceCheckOverrideStore(fakePersistence())
    const rings = entry()
    const every = entry({ scope: 'all', value: '' })
    store.set(rings)
    store.set(every)
    store.set(entry({ value: 'Belts' }))
    store.set(entry({ scope: 'base', value: 'Rings' }))
    expect(
      store.forScopes([
        { kind: 'class', value: 'Rings' },
        { kind: 'all', value: '' },
      ]),
    ).toEqual([rings, every])
  })

  it('removes the matching entry and does not save when there is none', () => {
    const p = fakePersistence()
    const store = new PriceCheckOverrideStore(p)
    store.set(entry())
    store.remove([entry({ value: 'Belts' })])
    expect(p.saves).toBe(1)
    store.remove([entry({ enabled: false })])
    expect(store.all()).toEqual([])
  })

  it('clears an id-only pin from a row that has an option', () => {
    const store = new PriceCheckOverrideStore(fakePersistence())
    store.set(entry())
    store.clearScope({ kind: 'class', value: 'Rings' }, { id: 'explicit.life', option: 3 })
    expect(store.all()).toEqual([])
  })

  it('clears the exact-option entry before the id-only one', () => {
    const store = new PriceCheckOverrideStore(fakePersistence())
    store.set(entry())
    store.set(entry({ option: 3, enabled: false }))
    store.clearScope({ kind: 'class', value: 'Rings' }, { id: 'explicit.life', option: 3 })
    expect(store.all()).toEqual([entry()])
  })

  it('removes only the entries it is given', () => {
    const p = fakePersistence([entry(), entry({ id: 'explicit.mana' }), entry({ value: 'Belts' })])
    const store = new PriceCheckOverrideStore(p)
    store.remove([entry(), entry({ value: 'Belts' })])
    expect(p.data).toEqual([entry({ id: 'explicit.mana' })])
    expect(p.saves).toBe(1)
  })

  it('moves an entry to the end when it is set again, but not when it is flipped', () => {
    const store = new PriceCheckOverrideStore(fakePersistence())
    const ids = () => store.all().map((e) => e.id)
    store.set(entry({ text: 'Life' }))
    store.set(entry({ id: 'explicit.mana' }))
    store.update(entry({ enabled: false }))
    expect(ids()).toEqual(['explicit.life', 'explicit.mana'])
    expect(store.all()[0]).toEqual(entry({ enabled: false, text: 'Life' }))
    store.set(entry())
    expect(ids()).toEqual(['explicit.mana', 'explicit.life'])
  })

  it('drops malformed entries on load', () => {
    const good = [entry(), entry({ option: 2 }), entry({ option: 'a', text: 'Life', id: 'explicit.mana' })]
    const bad = [
      null,
      'explicit.life',
      entry({ scope: 'rarity' as never }),
      entry({ value: 1 as never }),
      entry({ id: undefined as never }),
      entry({ enabled: 'yes' as never }),
      entry({ option: true as never }),
      entry({ text: 5 as never }),
    ]
    expect(new PriceCheckOverrideStore(fakePersistence([...bad, ...good])).all()).toEqual(good)
  })

  it.each([undefined, null, 'nope', 3, { 'Rare|Rings': { a: true } }])('treats %j as empty', (data) => {
    const p = fakePersistence()
    p.data = data
    expect(new PriceCheckOverrideStore(p).all()).toEqual([])
  })
})

describe('migratePins', () => {
  it('turns a u| pin into a unique override', () => {
    expect(migratePins({ 'u|Headhunter': { 'explicit.life': false } })).toEqual([
      { scope: 'unique', value: 'Headhunter', id: 'explicit.life', enabled: false },
    ])
  })

  it('turns rarity|class pins into class overrides', () => {
    expect(migratePins({ 'Rare|Rings': { 'explicit.life': true } })).toEqual([
      { scope: 'class', value: 'Rings', id: 'explicit.life', enabled: true },
    ])
    expect(migratePins({ 'Gem|Skill Gems': { 'misc.quality': true } })).toEqual([
      { scope: 'class', value: 'Skill Gems', id: 'misc.quality', enabled: true },
    ])
  })

  it.each([
    ['Rare', ['Currency', 'Normal', 'Magic', 'Rare']],
    ['Magic', ['Currency', 'Normal', 'Magic']],
    ['Normal', ['Currency', 'Normal']],
  ])('lets %s win whatever the key order', (winner, rarities) => {
    for (const order of [rarities, [...rarities].reverse()]) {
      const old = Object.fromEntries(order.map((r) => [`${r}|Rings`, { 'explicit.life': r === winner }]))
      expect(migratePins(old)).toEqual([{ scope: 'class', value: 'Rings', id: 'explicit.life', enabled: true }])
    }
  })

  it('splits on the first separator only and skips keys it cannot read', () => {
    expect(migratePins({ 'u|A|B': { x: true }, junk: { x: true }, 'Rare|': { x: true } })).toEqual([
      { scope: 'unique', value: 'A|B', id: 'x', enabled: true },
    ])
  })

  it('skips damaged pins', () => {
    expect(migratePins({ 'Rare|Rings': { a: 'yes' as never, b: true }, 'Rare|Belts': null as never })).toEqual([
      { scope: 'class', value: 'Rings', id: 'b', enabled: true },
    ])
    expect(migratePins(null as never)).toEqual([])
  })
})
