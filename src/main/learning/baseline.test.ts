import { describe, expect, it } from 'vitest'
import { needsBaselineReset, rebaseline } from './baseline'

describe('needsBaselineReset', () => {
  it('wipes when the stored stamp is missing and the baseline is past 0', () => {
    expect(needsBaselineReset(undefined, 1)).toBe(true)
  })

  it('wipes when the stored stamp predates the baseline', () => {
    expect(needsBaselineReset(1, 2)).toBe(true)
  })

  it('does not wipe when the stored stamp matches the baseline', () => {
    expect(needsBaselineReset(2, 2)).toBe(false)
  })

  it('does not wipe when the stored stamp is ahead of the baseline (downgrade)', () => {
    expect(needsBaselineReset(3, 2)).toBe(false)
  })

  it('never wipes at baseline 0, even with no stored stamp', () => {
    expect(needsBaselineReset(undefined, 0)).toBe(false)
  })
})

describe('rebaseline', () => {
  const record = { enabledWeight: 3, shownWeight: 3, lastTs: 1 }
  const learned = () => ({
    g: { 'pseudo.pseudo_total_strength': record, 'explicit.life': record },
    'Rare|Rings': { 'pseudo.pseudo_total_attributes': record },
  })

  it('forgets everything learned before the first baseline', () => {
    expect(rebaseline(learned(), undefined, 2)).toEqual({})
  })

  it('forgets only the attribute totals at baseline 2, in every context', () => {
    expect(rebaseline(learned(), 1, 2)).toEqual({ g: { 'explicit.life': record } })
  })

  it('forgets everything at a baseline that names no chips', () => {
    expect(rebaseline(learned(), 2, 3)).toEqual({})
  })
})
