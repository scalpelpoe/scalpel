import { describe, expect, it } from 'vitest'
import { groupBySection, reopenActiveSections, statSection, uncheckSection } from './StatSections'
import type { StatFilter } from './types'

const row = (type: string, id: string): { f: StatFilter } => ({
  f: { id, type, text: id, value: null, min: null, max: null, enabled: true },
})

describe('stat sections', () => {
  it('files mod variants with their family and unknown types with explicits', () => {
    expect(['explicit', 'crafted', 'fractured', 'sanctum', 'new-type'].map(statSection)).toEqual(
      Array(5).fill('explicit'),
    )
    expect(statSection('imbued')).toBe('enchant')
    expect(statSection('gem')).toBe('property')
  })

  it('keeps each section together without reordering rows inside it', () => {
    const rows = [row('pseudo', 'a'), row('gem', 'b'), row('fractured', 'c'), row('pseudo', 'd'), row('explicit', 'e')]
    expect(groupBySection(rows).map(({ f }) => f.id)).toEqual(['a', 'd', 'b', 'c', 'e'])
  })

  it('unticks every row of a section and nothing else', () => {
    const filters = [row('explicit', 'a'), row('crafted', 'b'), row('pseudo', 'c'), row('misc', 'chip')].map((r) => r.f)
    expect(uncheckSection(filters, 'explicit').map((f) => f.enabled)).toEqual([false, false, true, true])
  })

  it('reopens a collapsed section only once one of its rows is ticked', () => {
    // An item chip has no section of its own, so a ticked one must not reopen explicits.
    const filters = [row('explicit', 'a'), row('pseudo', 'b'), row('misc', 'chip')].map((r) => r.f)
    const collapsed = new Set(['explicit', 'pseudo'] as const)
    const unticked = uncheckSection(uncheckSection(filters, 'explicit'), 'pseudo')
    expect(reopenActiveSections(collapsed, unticked)).toBe(collapsed)
    expect([...reopenActiveSections(collapsed, uncheckSection(filters, 'explicit'))]).toEqual(['explicit'])
  })
})
