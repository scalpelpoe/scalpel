import { describe, it, expect, beforeEach } from 'vitest'
import type { PoeItem } from '@shared/types'
import type { StatFilter } from './types'
import {
  FILTER_MEMORY_LIMIT,
  applyMemory,
  forgetItem,
  itemMemoryKey,
  recallCategoryCurrency,
  rememberCategoryCurrency,
  rememberSession,
  recallItem,
  snapshotSession,
  type MemoryStorage,
  type SessionSettings,
} from './filter-memory'

function f(overrides: Partial<StatFilter>): StatFilter {
  return {
    id: 'explicit.stat_x',
    text: 'test mod',
    value: 10,
    min: 9,
    max: null,
    enabled: true,
    type: 'explicit',
    ...overrides,
  }
}

function item(overrides: Partial<PoeItem> = {}): PoeItem {
  return {
    itemClass: 'Bows',
    rarity: 'Rare',
    name: 'Doom Thirst',
    baseType: 'Spine Bow',
    explicits: ['Adds 10 to 20 Physical Damage'],
    implicits: [],
    ...overrides,
  } as PoeItem
}

class MapStorage implements MemoryStorage {
  data = new Map<string, string>()
  getItem(k: string): string | null {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v)
  }
}

const settings: SessionSettings = { listedTime: '', priceOption: 'chaos_divine', statusOption: 'securable' }
const defaults = [
  f({ id: 'explicit.a', enabled: true, min: 9 }),
  f({ id: 'explicit.b', enabled: false, min: 18, value: 20 }),
  f({ id: 'misc.corrupted', type: 'misc', value: null, min: null, enabled: false }),
]

describe('itemMemoryKey', () => {
  it('is stable for the same item and ignores the raw copy text', () => {
    expect(itemMemoryKey(item({ originalItemText: 'a' }))).toBe(itemMemoryKey(item({ originalItemText: 'b' })))
  })

  it('differs when any mod line differs', () => {
    expect(itemMemoryKey(item())).not.toBe(itemMemoryKey(item({ explicits: ['Adds 10 to 21 Physical Damage'] })))
  })
})

describe('snapshotSession', () => {
  it('returns null when nothing differs from the defaults', () => {
    expect(snapshotSession(defaults, settings, null, defaults, settings, null)).toBeNull()
  })

  it('captures a toggle, a min edit and a ternary chip', () => {
    const current = [
      { ...defaults[0], min: 12 },
      { ...defaults[1], enabled: true },
      { ...defaults[2], chipState: 'no' as const },
    ]
    const snap = snapshotSession(current, settings, null, defaults, settings, null)
    expect(snap).not.toBeNull()
    expect(snap!.filters.map((x) => x.id)).toEqual(['explicit.a', 'explicit.b', 'misc.corrupted'])
    expect(snap!.filters[0].min).toBe(12)
    expect(snap!.filters[1].enabled).toBe(true)
    expect(snap!.filters[2].chipState).toBe('no')
  })

  it('captures a settings-only change', () => {
    const snap = snapshotSession(defaults, { ...settings, statusOption: 'any' }, null, defaults, settings, null)
    expect(snap?.settings.statusOption).toBe('any')
  })

  it('captures a picked unid candidate', () => {
    expect(snapshotSession(defaults, settings, 'Headhunter', defaults, settings, null)?.selectedUnique).toBe(
      'Headhunter',
    )
  })

  it('treats NaN from a cleared/garbled input as null', () => {
    const current = [{ ...defaults[0], min: Number.NaN }, defaults[1], defaults[2]]
    const snap = snapshotSession(current, settings, null, defaults, settings, null)
    expect(snap!.filters[0].min).toBeNull()
  })
})

describe('applyMemory', () => {
  it('overlays enabled/min/max/chipState onto fresh filters', () => {
    const snap = snapshotSession(
      [{ ...defaults[0], min: 12, max: 15 }, { ...defaults[1], enabled: true }, defaults[2]],
      settings,
      null,
      defaults,
      settings,
      null,
    )!
    const out = applyMemory(defaults, snap)!
    expect(out[0]).toMatchObject({ min: 12, max: 15, enabled: true })
    expect(out[1].enabled).toBe(true)
    expect(out[1].text).toBe('test mod')
  })

  it('clears the learned mark only where the restore changed enabled', () => {
    const fresh = [{ ...defaults[0], learned: true }, { ...defaults[1], learned: true }, defaults[2]]
    const snap = snapshotSession(
      [{ ...fresh[0], min: 1 }, { ...fresh[1], enabled: true }, fresh[2]],
      settings,
      null,
      fresh,
      settings,
      null,
    )!
    const out = applyMemory(fresh, snap)!
    expect(out[0].learned).toBe(true)
    expect(out[1].learned).toBe(false)
  })

  it('refuses when the filter id sequence no longer matches', () => {
    const snap = snapshotSession(
      [{ ...defaults[0], min: 1 }, defaults[1], defaults[2]],
      settings,
      null,
      defaults,
      settings,
      null,
    )!
    expect(applyMemory([defaults[0], defaults[2]], snap)).toBeNull()
    expect(applyMemory([defaults[1], defaults[0], defaults[2]], snap)).toBeNull()
  })
})

describe('memory store', () => {
  let storage: MapStorage
  beforeEach(() => {
    storage = new MapStorage()
  })

  const snap = (min: number) =>
    snapshotSession([{ ...defaults[0], min }, defaults[1], defaults[2]], settings, null, defaults, settings, null)!

  it('recalls what it remembered, per game', () => {
    rememberSession(storage, 1, 'k1', snap(5))
    expect(recallItem(storage, 1, 'k1')?.filters[0].min).toBe(5)
    expect(recallItem(storage, 2, 'k1')).toBeNull()
  })

  it('keeps only the most recent items, refreshing order on re-save', () => {
    for (let i = 0; i < FILTER_MEMORY_LIMIT; i++) rememberSession(storage, 1, `k${i}`, snap(i))
    rememberSession(storage, 1, 'k0', snap(100))
    rememberSession(storage, 1, 'new', snap(7))
    expect(recallItem(storage, 1, 'k0')?.filters[0].min).toBe(100)
    expect(recallItem(storage, 1, 'k1')).toBeNull()
    expect(recallItem(storage, 1, 'new')).not.toBeNull()
  })

  it('forgets an item', () => {
    rememberSession(storage, 1, 'k1', snap(5))
    forgetItem(storage, 1, 'k1')
    expect(recallItem(storage, 1, 'k1')).toBeNull()
  })

  it('survives corrupt storage', () => {
    storage.setItem('scalpel-pc-memory-poe1', '{not json')
    expect(recallItem(storage, 1, 'k1')).toBeNull()
    rememberSession(storage, 1, 'k1', snap(5))
    expect(recallItem(storage, 1, 'k1')).not.toBeNull()
  })
})

describe('category currency memory', () => {
  let storage: MapStorage
  beforeEach(() => {
    storage = new MapStorage()
  })

  it('remembers currency for Waystones and Tablet separately and per game', () => {
    rememberCategoryCurrency(storage, 2, 'Waystones', 'exalted')
    rememberCategoryCurrency(storage, 2, 'Tablet', 'divine')
    expect(recallCategoryCurrency(storage, 2, 'Waystones')).toBe('exalted')
    expect(recallCategoryCurrency(storage, 2, 'Tablet')).toBe('divine')
    expect(recallCategoryCurrency(storage, 1, 'Waystones')).toBeNull()
  })

  it('ignores non-waystone/non-tablet item classes', () => {
    rememberCategoryCurrency(storage, 2, 'Rings', 'exalted')
    rememberCategoryCurrency(storage, 2, 'Foci', 'divine')
    expect(recallCategoryCurrency(storage, 2, 'Rings')).toBeNull()
    expect(recallCategoryCurrency(storage, 2, 'Foci')).toBeNull()
    expect(storage.getItem('scalpel-pc-currency-poe2')).toBeNull()
  })

  it('clears a category override when set to null', () => {
    rememberCategoryCurrency(storage, 2, 'Waystones', 'exalted')
    rememberCategoryCurrency(storage, 2, 'Waystones', null)
    expect(recallCategoryCurrency(storage, 2, 'Waystones')).toBeNull()
  })

  it('ignores invalid or cross-game currency values and corrupt storage', () => {
    storage.setItem(
      'scalpel-pc-currency-poe2',
      JSON.stringify({ Waystones: 'chrome', Tablet: 'chaos', Rings: 'divine' }),
    )
    expect(recallCategoryCurrency(storage, 2, 'Waystones')).toBeNull()
    expect(recallCategoryCurrency(storage, 2, 'Tablet')).toBe('chaos')
    expect(recallCategoryCurrency(storage, 2, 'Rings')).toBeNull()

    storage.setItem('scalpel-pc-currency-poe2', '{bad json')
    expect(recallCategoryCurrency(storage, 2, 'Tablet')).toBeNull()
  })

  it('ignores Object.prototype keys', () => {
    expect(recallCategoryCurrency(storage, 2, 'toString')).toBeNull()
    expect(recallCategoryCurrency(storage, 2, 'constructor')).toBeNull()
    rememberCategoryCurrency(storage, 2, 'toString', null)
    expect(storage.getItem('scalpel-pc-currency-poe2')).toBeNull()
  })
})
