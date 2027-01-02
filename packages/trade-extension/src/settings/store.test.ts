import { describe, expect, it } from 'vitest'
import { defaultSettings, normalizeSettings } from './store'

describe('retired sidebarCollapsed (R32)', () => {
  it('reads settings that still carry it, and drops it on the next write', async () => {
    const { createMemoryStorage } = await import('../storage/memory-kv')
    const { createSettingsStore } = await import('./store')
    const mem = createMemoryStorage()
    await mem.kv.set('settings', {
      rev: 1,
      writer: 'older-build',
      data: { ...defaultSettings(), sidebarCollapsed: false, sidebarSide: 'left' },
    })
    const store = createSettingsStore({ kv: mem.kv, hub: mem.hub })
    await store.hydrate()
    expect(store.getState().settings.sidebarSide).toBe('left')
    expect('sidebarCollapsed' in store.getState().settings).toBe(false)
    store.getState().update({ sidebarWidth: 400 })
    await new Promise((r) => setTimeout(r, 10))
    const saved = JSON.stringify(mem.data.get('settings'))
    expect(saved).not.toContain('sidebarCollapsed')
    expect(saved).toContain('"sidebarWidth":400')
    store.dispose()
  })
})

describe('itemMods', () => {
  it('is on by default, and stays off for settings that were saved with it off', () => {
    const { itemMods: _, ...older } = defaultSettings()
    expect(defaultSettings().itemMods).toBe(true)
    expect(normalizeSettings(older).itemMods).toBe(true)
    expect(normalizeSettings({ ...older, itemMods: 'no' }).itemMods).toBe(true)
    expect(normalizeSettings({ ...older, itemMods: false }).itemMods).toBe(false)
  })
})

describe('rollSliders', () => {
  it('is on for new and older settings, until it is turned off', () => {
    const { rollSliders: _, ...older } = defaultSettings()
    expect(defaultSettings().rollSliders).toBe(true)
    expect(normalizeSettings(older).rollSliders).toBe(true)
    expect(normalizeSettings({ ...older, rollSliders: 'no' }).rollSliders).toBe(true)
    expect(normalizeSettings({ ...older, rollSliders: false }).rollSliders).toBe(false)
  })
})

describe('tierEntry', () => {
  it('is on by default, also for settings saved before it existed or with another type', () => {
    const { tierEntry: _, ...older } = defaultSettings()
    expect(defaultSettings().tierEntry).toBe(true)
    expect(normalizeSettings(older).tierEntry).toBe(true)
    expect(normalizeSettings({ ...older, tierEntry: 'no' }).tierEntry).toBe(true)
    expect(normalizeSettings({ ...older, tierEntry: false }).tierEntry).toBe(false)
  })
})

describe('fontScale', () => {
  it('defaults to 1, clamps positive numbers, rounds to 2 decimals, and falls back for invalid values', () => {
    const { fontScale: _, ...older } = defaultSettings()
    expect(defaultSettings().fontScale).toBe(1)
    expect(normalizeSettings(older).fontScale).toBe(1)
    expect(normalizeSettings({ ...older, fontScale: 'large' }).fontScale).toBe(1)
    expect(normalizeSettings({ ...older, fontScale: 0 }).fontScale).toBe(1)
    expect(normalizeSettings({ ...older, fontScale: -1 }).fontScale).toBe(1)
    expect(normalizeSettings({ ...older, fontScale: Number.NaN }).fontScale).toBe(1)
    expect(normalizeSettings({ ...older, fontScale: 0.5 }).fontScale).toBe(0.75)
    expect(normalizeSettings({ ...older, fontScale: 3 }).fontScale).toBe(2)
    expect(normalizeSettings({ ...older, fontScale: 1.35 }).fontScale).toBe(1.35)
    expect(normalizeSettings({ ...older, fontScale: 1.356 }).fontScale).toBe(1.36)
  })
})

describe('liveMuted', () => {
  it('starts empty, also for settings saved before it existed', () => {
    const { liveMuted: _, ...older } = defaultSettings()
    expect(defaultSettings().liveMuted).toEqual([])
    expect(normalizeSettings(older).liveMuted).toEqual([])
    expect(normalizeSettings({ ...older, liveMuted: 'abc' }).liveMuted).toEqual([])
  })

  it('keeps strings only, once each, at their newest place', () => {
    expect(normalizeSettings({ liveMuted: ['a', 1, 'b', null, 'a', 'c'] }).liveMuted).toEqual(['b', 'a', 'c'])
  })

  it('keeps the newest 200', () => {
    const slugs = Array.from({ length: 205 }, (_, i) => `s${i}`)
    expect(normalizeSettings({ liveMuted: slugs }).liveMuted).toEqual(slugs.slice(5))
  })

  it('a complete valid Settings passes through unchanged, key order too', () => {
    const s = { ...defaultSettings(), sidebarWidth: 400, liveMuted: ['a', 'b'] }
    expect(JSON.stringify(normalizeSettings(s))).toBe(JSON.stringify(s))
  })
})

describe('affixChips', () => {
  it('is on for new and older settings, until it is turned off', () => {
    const { affixChips: _, ...older } = defaultSettings()
    expect(defaultSettings().affixChips).toBe(true)
    expect(normalizeSettings(older).affixChips).toBe(true)
    expect(normalizeSettings({ ...older, affixChips: false }).affixChips).toBe(false)
  })
})
