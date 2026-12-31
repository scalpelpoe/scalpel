import { describe, expect, it } from 'vitest'
import {
  BASE_CHOICE,
  CRAFTING_READY_CHOICE,
  EXACT_CHOICE,
  FRACTURED_MODS_CHOICE,
  type ItemOverrides,
} from '@shared/price-check-overrides'
import { applyChoice, onByDefault, type OpeningOptions, openingPreset, openingState } from './opening-state'
import type { StatFilter } from './types'

const f = (id: string, over: Partial<StatFilter> = {}): StatFilter => ({
  id,
  text: id,
  value: 40,
  min: 36,
  max: null,
  enabled: false,
  type: 'explicit',
  ...over,
})

const ROWS: StatFilter[] = [
  f('misc.fractured', { type: 'misc', value: null, min: null, chipState: 'yes' }),
  f('fractured.life', { type: 'fractured', enabled: true }),
  f('explicit.life', { unfracturedDefault: true }),
  f('fractured.stun', { type: 'fractured', enabled: true }),
  f('explicit.stun', { unfracturedDefault: false }),
  f('explicit.mana', { enabled: true }),
]

const saved = (choices: Record<string, boolean>): ItemOverrides => ({
  scopes: [{ kind: 'all', value: '' }],
  entries: Object.entries(choices).map(([id, enabled]) => ({ scope: 'all', value: '', id, enabled })),
})

const options = (over: Partial<OpeningOptions> = {}): OpeningOptions => ({
  rarity: 'Rare',
  corrupted: false,
  mode: 'default',
  craftingReadyEligible: false,
  craftingReadySetting: true,
  isClassDefault: false,
  opening: ROWS,
  ...over,
})

const on = (rows: StatFilter[]): string[] => rows.filter((r) => r.enabled).map((r) => r.id)
const chip = (rows: StatFilter[]) => rows.find((r) => r.id === 'misc.fractured')?.chipState
const OFF = saved({ [FRACTURED_MODS_CHOICE]: false })

describe('openingState with fractured mods', () => {
  it('ticks every fractured mod unless the player says otherwise', () => {
    const { filters } = openingState(ROWS, saved({}), options())
    expect(on(filters)).toEqual(['fractured.life', 'fractured.stun', 'explicit.mana'])
    expect(chip(filters)).toBe('yes')
  })

  it('treats them as ordinary mods once they are not prioritized', () => {
    const { filters } = openingState(ROWS, OFF, options())
    expect(on(filters)).toEqual(['explicit.life', 'explicit.mana'])
    expect(chip(filters)).toBeUndefined()
  })

  it('holds against a learned decision and the All preset', () => {
    const learned = { 'fractured.life': true }
    expect(on(openingState(ROWS, OFF, options({ learned })).filters)).not.toContain('fractured.life')
    expect(on(openingState(ROWS, OFF, options({ mode: 'all' })).filters)).not.toContain('fractured.life')
  })

  it("lets one fractured mod's own override win, and searches it as fractured", () => {
    const { filters } = openingState(ROWS, saved({ [FRACTURED_MODS_CHOICE]: false, 'fractured.stun': true }), options())
    expect(on(filters)).toContain('fractured.stun')
    expect(on(filters)).not.toContain('fractured.life')
    expect(chip(filters)).toBe('yes')
  })

  it('leaves the plain rows to Base', () => {
    expect(on(openingState(ROWS, OFF, options({ mode: 'base' })).filters)).toEqual([])
  })
})

describe('openingPreset', () => {
  const preset = (choices: Record<string, boolean>, over: Partial<OpeningOptions> = {}) =>
    openingPreset(saved(choices), options(over)).preset

  it('follows the settings without a choice', () => {
    expect(preset({})).toBe('none')
    expect(preset({}, { rarity: 'Unique' })).toBe('base')
    expect(preset({}, { craftingReadyEligible: true })).toBe('crafting-ready')
  })

  it('takes the choice for Base over the settings', () => {
    expect(preset({ [BASE_CHOICE]: true })).toBe('base')
    expect(preset({ [BASE_CHOICE]: false }, { rarity: 'Unique' })).toBe('none')
    expect(preset({ [BASE_CHOICE]: false }, { mode: 'all' })).toBe('all')
    expect(preset({ [BASE_CHOICE]: true }, { craftingReadyEligible: true })).toBe('base')
  })

  it('takes the choice for Crafting Ready, on items that have the chip', () => {
    const eligible = { craftingReadyEligible: true }
    expect(preset({ [CRAFTING_READY_CHOICE]: false }, eligible)).toBe('none')
    expect(preset({ [CRAFTING_READY_CHOICE]: true }, { ...eligible, craftingReadySetting: false })).toBe(
      'crafting-ready',
    )
    expect(preset({ [CRAFTING_READY_CHOICE]: true, [BASE_CHOICE]: true }, eligible)).toBe('crafting-ready')
    expect(preset({ [CRAFTING_READY_CHOICE]: true })).toBe('none')
  })
})

describe('openingState with Exact', () => {
  it('opens on the rolls', () => {
    const { filters } = openingState(ROWS, saved({ [EXACT_CHOICE]: true }), options())
    expect(filters.find((r) => r.id === 'explicit.mana')?.min).toBe(40)
  })
})

describe('onByDefault', () => {
  const row = (index: number, now = saved({}), over: Partial<OpeningOptions> = {}) =>
    onByDefault({ id: ROWS[index].id }, index, now, options(over))
  const preset = (id: string, now = saved({}), over: Partial<OpeningOptions> = {}) =>
    onByDefault({ id }, undefined, now, options(over))

  it("ignores the filter's own override, and follows learning and the fractured choice", () => {
    expect(row(5)).toBe(true)
    expect(row(5, saved({ 'explicit.mana': false }))).toBe(true)
    expect(row(5, saved({}), { learned: { 'explicit.mana': false } })).toBe(false)
    expect(row(1, OFF)).toBe(false)
    expect(row(2, OFF)).toBe(true)
  })

  it('counts a chip on Yes or No as on', () => {
    expect(row(0)).toBe(true)
    expect(row(0, OFF)).toBe(false)
  })

  it('reads the presets', () => {
    expect(preset(BASE_CHOICE)).toBe(false)
    expect(preset(BASE_CHOICE, saved({ [BASE_CHOICE]: false }), { rarity: 'Unique' })).toBe(true)
    expect(preset(CRAFTING_READY_CHOICE, saved({}), { craftingReadyEligible: true })).toBe(true)
    expect(preset(EXACT_CHOICE, saved({ [EXACT_CHOICE]: true }))).toBe(false)
  })
})

describe('applyChoice', () => {
  const change = (rows: StatFilter[], id: string, now: ItemOverrides) =>
    applyChoice(rows, id, now, openingState(ROWS, now, options()).filters)

  it('moves only the fractured mods and their chip, and keeps typed bounds', () => {
    const rows = ROWS.map((r) => {
      if (r.id === 'explicit.mana') return { ...r, enabled: false }
      return r.id === 'explicit.life' ? { ...r, min: 5 } : r
    })
    const out = change(rows, FRACTURED_MODS_CHOICE, OFF)
    expect(on(out)).toEqual(['explicit.life'])
    expect(out.find((r) => r.id === 'explicit.life')?.min).toBe(5)
    expect(chip(out)).toBeUndefined()
  })

  it('brings the fractured mods back', () => {
    const off = openingState(ROWS, OFF, options()).filters
    expect(change(off, FRACTURED_MODS_CHOICE, saved({}))).toEqual(openingState(ROWS, saved({}), options()).filters)
  })

  it('leaves a cleared preset as it is until the next check', () => {
    const base = openingState(ROWS, saved({ [BASE_CHOICE]: true }), options()).filters
    expect(change(base, BASE_CHOICE, saved({}))).toBe(base)
  })

  it('Exact Off puts the usual bounds back and leaves ticks alone', () => {
    const exact = openingState(ROWS, saved({ [EXACT_CHOICE]: true }), options()).filters
    const unticked = exact.map((r) => ({ ...r, enabled: false }))
    const out = change(unticked, EXACT_CHOICE, saved({ [EXACT_CHOICE]: false }))
    expect(out.find((r) => r.id === 'explicit.mana')).toMatchObject({ min: 36, enabled: false })
  })
})
