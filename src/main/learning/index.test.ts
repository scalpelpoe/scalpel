// src/main/learning/index.test.ts
import { defaultPoeItem } from '@shared/poe-item'
import { NO_OVERRIDES } from '@shared/price-check-overrides'
import type { AppSettings, PoeItem } from '@shared/types'
import type Store from 'electron-store'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StatFilter } from '../trade/trade'

const disk = vi.hoisted(() => new Map<string, Record<string, unknown>>())

vi.mock('electron-store', () => ({
  default: class {
    private data: Record<string, unknown>
    constructor({ name, defaults }: { name: string; defaults: Record<string, unknown> }) {
      this.data = { ...defaults, ...disk.get(name) }
      disk.set(name, this.data)
    }
    has(key: string) {
      return key in this.data
    }
    get(key: string) {
      return this.data[key]
    }
    set(key: string, value: unknown) {
      this.data[key] = value
    }
  },
}))

import {
  adoptLearned,
  beginSession,
  clearOverride,
  decisionsForSession,
  forgetLearned,
  forgetLearnedEntries,
  getOverrides,
  initLearning,
  listOverrides,
  recordSession,
  removeOverrides,
  setOverride,
  updateOverride,
} from './index'

const settings = { get: () => 'eager' } as unknown as Store<AppSettings>
const STORE = 'scalpel-learning-poe1'

const chip = (id: string, enabled: boolean): StatFilter => ({
  id,
  type: 'explicit',
  text: id,
  value: null,
  min: null,
  max: null,
  enabled,
})

const rareRing = (): PoeItem => defaultPoeItem({ rarity: 'Rare', itemClass: 'Rings', baseType: 'Ruby Ring' })

beforeEach(() => {
  disk.clear()
  initLearning(settings, 1)
})

describe('pin migration', () => {
  it('converts old pins once and leaves them in place', () => {
    const overrides = { 'Rare|Rings': { 'explicit.life': true } }
    disk.set(STORE, { buckets: {}, overrides })
    initLearning(settings, 1)
    expect(listOverrides()).toMatchObject([{ scope: 'class', value: 'Rings', id: 'explicit.life', enabled: true }])
    expect(disk.get(STORE)?.overrides).toEqual(overrides)
    removeOverrides(listOverrides())
    initLearning(settings, 1)
    expect(listOverrides()).toEqual([])
  })

  it('does not migrate over a damaged value', () => {
    disk.set(STORE, { buckets: {}, overrides: { 'Rare|Rings': { a: true } }, priceCheckOverrides: 'broken' })
    initLearning(settings, 1)
    expect(listOverrides()).toEqual([])
  })
})

describe('overrides from a check', () => {
  it('takes the scope value from the session item', () => {
    const id = beginSession(rareRing())
    const result = setOverride(id, 'base', { id: 'explicit.life' }, false, '+80 to maximum Life')
    expect(result.scopes.map((s) => s.kind)).toEqual(['base', 'class', 'all'])
    expect(result.entries).toEqual([
      { scope: 'base', value: 'Ruby Ring', id: 'explicit.life', enabled: false, text: '+80 to maximum Life' },
    ])
    expect(getOverrides(id)).toEqual(result)
  })

  it('ignores a scope the item does not have', () => {
    const id = beginSession(rareRing())
    expect(setOverride(id, 'unique', { id: 'explicit.life' }, true, '').entries).toEqual([])
  })

  it('clears at one scope', () => {
    const id = beginSession(rareRing())
    setOverride(id, 'class', { id: 'explicit.life' }, true, '')
    setOverride(id, 'all', { id: 'explicit.life' }, false, '')
    expect(clearOverride(id, 'class', { id: 'explicit.life' }).entries).toMatchObject([{ scope: 'all' }])
  })

  it('returns nothing for an unknown session', () => {
    expect(getOverrides(99)).toEqual(NO_OVERRIDES)
    expect(setOverride(99, 'all', { id: 'x' }, true, '')).toEqual(NO_OVERRIDES)
    expect(clearOverride(99, 'all', { id: 'x' })).toEqual(NO_OVERRIDES)
    expect(listOverrides()).toEqual([])
  })

  it('stays out of the learned decisions', () => {
    const item = rareRing()
    const id = beginSession(item)
    setOverride(id, 'all', { id: 'explicit.life' }, false, '')
    expect(decisionsForSession([chip('explicit.life', true)], item)).toEqual({})
  })
})

describe('overrides from settings', () => {
  const saved = { scope: 'all', value: '', id: 'misc.corrupted', enabled: true } as const

  beforeEach(() => {
    setOverride(beginSession(rareRing()), 'all', { id: 'misc.corrupted' }, true, '')
  })

  it('lists with names, flips and removes', () => {
    expect(listOverrides()).toMatchObject([{ id: 'misc.corrupted', name: 'Corrupted' }])
    expect(updateOverride({ ...saved, enabled: false })).toMatchObject([{ enabled: false }])
    expect(removeOverrides([saved])).toEqual([])
  })

  it('does not add an entry on update', () => {
    expect(updateOverride({ ...saved, id: 'misc.mirrored' })).toHaveLength(1)
  })
})

describe('learned preferences in the settings list', () => {
  const LEARNED = { scope: 'class', value: 'Rings', id: 'explicit.life', enabled: true } as const

  beforeEach(() => {
    for (let i = 0; i < 3; i++) {
      recordSession(beginSession(rareRing()), [{ id: 'explicit.life', type: 'explicit', enabled: true, base: false }])
    }
  })

  it('lists them beside overrides, unless an override beats them', () => {
    const id = beginSession(rareRing())
    expect(listOverrides()).toMatchObject([{ ...LEARNED, learned: true }])
    setOverride(id, 'base', { id: 'explicit.life' }, false, '')
    expect(listOverrides()).toHaveLength(2)
    setOverride(id, 'all', { id: 'explicit.life' }, false, '')
    expect(listOverrides().map((e) => [e.scope, e.learned])).toEqual([
      ['base', undefined],
      ['all', undefined],
    ])
  })

  it('turns one into an override and forgets what was learned', () => {
    const list = adoptLearned({ ...LEARNED, enabled: false })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ ...LEARNED, enabled: false })
    expect(list[0].learned).toBeUndefined()
    expect(removeOverrides([LEARNED])).toEqual([])
  })

  it('forgets one, so it no longer decides', () => {
    forgetLearnedEntries([LEARNED])
    expect(listOverrides()).toEqual([])
    expect(decisionsForSession([chip('explicit.life', false)], rareRing())).toEqual({})
  })
})

describe('baseline', () => {
  it('forgets the attribute totals once when their default has moved, and keeps the rest', () => {
    const record = { enabledWeight: 3, shownWeight: 3, lastTs: Date.now() }
    const bucket = { 'pseudo.pseudo_total_strength': record, 'explicit.life': record }
    disk.set(STORE, { buckets: { g: bucket, 'Rare|Rings': bucket }, baselineVersion: 1 })
    initLearning(settings, 1)
    const total = { ...chip('pseudo.pseudo_total_strength', false), type: 'pseudo' }
    expect(decisionsForSession([total, chip('explicit.life', false)], rareRing())).toEqual({ 'explicit.life': true })
    expect(disk.get(STORE)?.baselineVersion).toBe(2)
  })
})

describe('forgetLearned', () => {
  const observe = (item: PoeItem, chips: StatFilter[]): number => {
    let id = 0
    for (let i = 0; i < 3; i++) {
      id = beginSession(item)
      recordSession(id, chips)
    }
    return id
  }

  it('resets the specific rungs and keeps the global one and other chips', () => {
    const item = rareRing()
    const id = observe(item, [chip('explicit.coldres', false), chip('explicit.life', false)])
    forgetLearned(id, 'explicit.coldres')
    expect(decisionsForSession([chip('explicit.coldres', true), chip('explicit.life', true)], item)).toEqual({
      'explicit.life': false,
    })
    const buckets = disk.get(STORE)?.buckets as Record<string, Record<string, unknown>>
    expect(buckets.g['explicit.coldres']).toBeDefined()
    expect(buckets['Rare|Rings']['explicit.coldres']).toBeUndefined()
  })
})
