import { describe, expect, it } from 'vitest'
import { applyLearnedDecisions } from './learned-decisions'
import { setFractureConstraint, toggleFilterAt } from './toggle-filter'
import { uncheckSection } from './StatSections'
import { applyMemory, snapshotSession, type SessionSettings } from './filter-memory'
import type { StatFilter } from './types'

const row: StatFilter = {
  id: 'fractured.life',
  text: '+125 to maximum Life (Fractured)',
  type: 'fractured',
  value: 125,
  min: 112,
  max: null,
  enabled: true,
}
const chip: StatFilter = {
  id: 'misc.fractured',
  text: 'Fractured',
  type: 'misc',
  value: null,
  min: null,
  max: null,
  enabled: false,
  autoFracture: true,
  chipState: 'yes',
}
const defaults = [row, chip]

describe('Smart fracture overrides', () => {
  it('follows pin, unpin and section clear without changing manual chips', () => {
    const off = applyLearnedDecisions(defaults, { [row.id]: false })
    expect(off[0].learned).toBe(true)
    expect(off[1].chipState).toBeUndefined()
    const on = applyLearnedDecisions(off, { [row.id]: true })
    expect(on[1].chipState).toBe('yes')
    expect(uncheckSection(on, 'explicit')[1].chipState).toBeUndefined()
    expect(uncheckSection([row, { ...chip, autoFracture: false }], 'explicit')[1].chipState).toBe('yes')
  })
  it('cannot request unfractured gear and a fractured stat in the same search', () => {
    const excluded = setFractureConstraint(defaults, 'no')
    expect(excluded[0]).toEqual({ ...row, enabled: false })
    expect(excluded[1]).toMatchObject({ chipState: 'no', autoFracture: false })
    expect(toggleFilterAt(excluded, 0)[1].chipState).toBe('yes')
  })
  it('remembers an explicit fracture-only choice and restores older entries conservatively', () => {
    const settings: SessionSettings = { priceOption: 'exalted', listedTime: '', statusOption: 'online' }
    const saved = snapshotSession(
      [
        { ...row, enabled: false },
        { ...chip, autoFracture: false },
      ],
      settings,
      defaults,
      settings,
    )!
    expect(applyMemory(defaults, saved)?.[1]).toMatchObject({ chipState: 'yes', autoFracture: false })
    delete saved.filters[1].autoFracture
    expect(applyMemory(defaults, saved)?.[1]).toMatchObject({ chipState: 'yes', autoFracture: false })
  })
})
