import { FRACTURED_MODS_CHOICE, type ItemOverrides } from '@shared/price-check-overrides'
import { describe, expect, it, vi } from 'vitest'
import type { ContextMenuChoice, ContextMenuEntry, ContextMenuItem } from '../../components/primitives/ContextMenu'
import { overrideMenuEntries } from './override-menu'
import type { StatFilter } from './types'

const row: StatFilter = {
  id: 'explicit.life',
  text: '+80 to maximum Life',
  value: 80,
  min: 80,
  max: null,
  enabled: true,
  type: 'explicit',
}

const rare: ItemOverrides = {
  scopes: [
    { kind: 'base', value: 'Ruby Ring' },
    { kind: 'class', value: 'Rings' },
    { kind: 'all', value: '' },
  ],
  entries: [{ scope: 'class', value: 'Rings', id: 'explicit.life', enabled: true }],
}

const actions = () => ({ set: vi.fn(), clear: vi.fn(), forget: vi.fn(), prioritizeFractured: vi.fn() })

const labels = (entries: ContextMenuEntry[]): string[] =>
  entries.map((e) => ('divider' in e ? '-' : 'heading' in e ? e.heading : e.label))

const choice = (entries: ContextMenuEntry[], label: string): ContextMenuChoice =>
  entries.find((e) => 'onReset' in e && e.label === label) as ContextMenuChoice

describe('overrideMenuEntries', () => {
  it('lists class, base and all for a non-unique, telling saved from default', () => {
    const entries = overrideMenuEntries(row, rare, false, false, actions())
    expect(labels(entries)).toEqual(['Tick by default', 'For all Rings', 'For Ruby Ring', 'For all items'])
    expect(choice(entries, 'For all Rings')).toMatchObject({ value: true, isDefault: false })
    expect(choice(entries, 'For Ruby Ring').isDefault).toBe(true)
  })

  it('lists the name and all for a unique', () => {
    const unique: ItemOverrides = {
      scopes: [
        { kind: 'unique', value: 'Headhunter' },
        { kind: 'all', value: '' },
      ],
      entries: [],
    }
    expect(labels(overrideMenuEntries(row, unique, false, false, actions()))).toEqual([
      'Tick by default',
      'For Headhunter',
      'For all items',
    ])
  })

  it('says what applies on each line that has nothing saved', () => {
    const values = (o: ItemOverrides, byDefault: boolean) => {
      const entries = overrideMenuEntries(row, o, false, byDefault, actions())
      return ['For Ruby Ring', 'For all Rings', 'For all items'].map((l) => choice(entries, l).value)
    }
    // A saved On for Rings is what Ruby Ring gets, whatever the filter does by itself.
    expect(values(rare, false)).toEqual([true, true, false])
    expect(values({ ...rare, entries: [] }, true)).toEqual([true, true, true])
  })

  it('sets on a flip and clears on reset', () => {
    const a = actions()
    const line = choice(overrideMenuEntries(row, rare, false, false, a), 'For all Rings')
    line.onChange(false)
    expect(a.set).toHaveBeenCalledWith('class', false)
    line.onReset()
    expect(a.clear).toHaveBeenCalledWith('class')
  })

  it('offers Forget below a divider for a learned row', () => {
    const entries = overrideMenuEntries({ ...row, learned: true }, rare, false, false, actions())
    expect(labels(entries).slice(-2)).toEqual(['-', 'Forget learned preference'])
  })

  it('offers to stop prioritizing fractured mods, and to start again', () => {
    const fractured: StatFilter = { ...row, id: 'fractured.life', type: 'fractured' }
    const a = actions()
    const last = (o: ItemOverrides, f = fractured) =>
      overrideMenuEntries(f, o, true, false, a).at(-1) as ContextMenuItem

    expect(last(rare).label).toBe("Don't prioritize fractured mods")
    last(rare).onClick()
    expect(a.prioritizeFractured).toHaveBeenCalledWith(false)

    const off: ItemOverrides = {
      ...rare,
      entries: [{ scope: 'all', value: '', id: FRACTURED_MODS_CHOICE, enabled: false }],
    }
    expect(last(off).label).toBe('Prioritize fractured mods')
    last(off).onClick()
    expect(a.prioritizeFractured).toHaveBeenLastCalledWith(true)
    // The plain row beside it takes over the tick, so it has the way back too.
    expect(last(off, { ...row, unfracturedDefault: true }).label).toBe('Prioritize fractured mods')
  })

  it('leaves the fractured option out where nothing is fractured', () => {
    const chip: StatFilter = { ...row, id: 'misc.fractured', type: 'misc' }
    expect(labels(overrideMenuEntries(chip, rare, false, false, actions()))).not.toContain('-')
    expect(labels(overrideMenuEntries(row, rare, true, false, actions()))).not.toContain('-')
  })

  it('is empty without scopes or for a filter that cannot be overridden', () => {
    expect(overrideMenuEntries(row, { scopes: [], entries: [] }, false, false, actions())).toEqual([])
    expect(overrideMenuEntries({ ...row, type: 'timeless' }, rare, false, false, actions())).toEqual([])
    expect(overrideMenuEntries({ ...row, randomSupport: true }, rare, false, false, actions())).toEqual([])
  })
})
