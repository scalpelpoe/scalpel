import { describe, expect, it } from 'vitest'
import { editBoundAt, toggleFilterAt } from './toggle-filter'
import type { StatFilter } from './types'

const row = (over: Partial<StatFilter>): StatFilter => ({
  id: 'explicit.stat_life',
  text: '+80 to maximum Life',
  value: 80,
  min: 80,
  max: null,
  enabled: true,
  type: 'explicit',
  ...over,
})

const SKILL = 'mercenary.skill_37202'

describe('toggleFilterAt', () => {
  it('clears an automatic fracture constraint on the last untick and preserves an explicit choice', () => {
    const mods = [row({ id: 'fractured.life', type: 'fractured' }), row({ id: 'fractured.fire', type: 'fractured' })]
    const chip = row({ id: 'misc.fractured', type: 'misc', enabled: false, chipState: 'yes', autoFracture: true })
    const first = toggleFilterAt([...mods, chip], 0)
    expect(first[2].chipState).toBe('yes')
    const last = toggleFilterAt(first, 1)
    expect(last[2].chipState).toBeUndefined()
    expect(toggleFilterAt(last, 0)[2].chipState).toBe('yes')
    expect(toggleFilterAt([mods[0], { ...chip, autoFracture: false }], 0)[1].chipState).toBe('yes')
  })

  it('flips the targeted row', () => {
    const out = toggleFilterAt([row({ enabled: true })], 0)

    expect(out[0].enabled).toBe(false)
  })

  it('leaves ternary chips to their own chipState path', () => {
    const filters = [row({ id: 'misc.corrupted', type: 'misc', enabled: false })]

    expect(toggleFilterAt(filters, 0)).toBe(filters)
  })

  it('toggles an item level shown as a row', () => {
    const out = toggleFilterAt([row({ id: 'misc.ilvl', type: 'gem', enabled: true })], 0)

    expect(out[0].enabled).toBe(false)
  })

  it('takes a mercenary skill’s supports down with it', () => {
    const filters = [
      row({ id: SKILL, text: 'Bladefall', type: 'mercenary', enabled: true }),
      row({ id: 'mercenary.support_8607', type: 'mercenary', enabled: true, mercenarySkillId: SKILL }),
      row({ id: 'mercenary.support_53342', type: 'mercenary', enabled: true, mercenarySkillId: SKILL }),
      // Another skill's support stays put.
      row({
        id: 'mercenary.support_61471',
        type: 'mercenary',
        enabled: true,
        mercenarySkillId: 'mercenary.skill_2792',
      }),
    ]

    const out = toggleFilterAt(filters, 0)

    expect(out.map((f) => f.enabled)).toEqual([false, false, false, true])
  })

  it('does not restore the supports when the skill comes back on', () => {
    // They were switched off with the skill; re-enabling must not resurrect picks
    // the user may have cleared deliberately.
    const filters = [
      row({ id: SKILL, text: 'Bladefall', type: 'mercenary', enabled: false }),
      row({ id: 'mercenary.support_8607', type: 'mercenary', enabled: false, mercenarySkillId: SKILL }),
    ]

    const out = toggleFilterAt(filters, 0)

    expect(out.map((f) => f.enabled)).toEqual([true, false])
  })

  it('leaves the skill alone when one of its supports is toggled', () => {
    const filters = [
      row({ id: SKILL, text: 'Bladefall', type: 'mercenary', enabled: true }),
      row({ id: 'mercenary.support_8607', type: 'mercenary', enabled: true, mercenarySkillId: SKILL }),
    ]

    const out = toggleFilterAt(filters, 1)

    expect(out.map((f) => f.enabled)).toEqual([true, false])
  })

  it('keeps timeless chips mutually exclusive', () => {
    const filters = [
      row({ id: 'timeless-any', type: 'timeless', enabled: true }),
      row({ id: 'timeless-any-seed', type: 'timeless', enabled: false }),
      row({ id: 'explicit.pseudo_timeless_jewel_kaom', type: 'timeless', enabled: false }),
    ]

    const anySeed = toggleFilterAt(filters, 1)
    expect(anySeed.map((f) => f.enabled)).toEqual([false, true, false])
    expect(toggleFilterAt(anySeed, 2).map((f) => f.enabled)).toEqual([false, false, true])
  })

  it('flips the Fractured chip to yes when a fractured row is enabled', () => {
    const filters = [
      row({ type: 'fractured', enabled: false }),
      row({ id: 'misc.fractured', type: 'misc', enabled: false }),
    ]

    const out = toggleFilterAt(filters, 0)

    expect(out[1].chipState).toBe('yes')
  })
})

describe('editBoundAt', () => {
  it('ticks an unticked row when its value changes', () => {
    expect(editBoundAt([row({ enabled: false })], 0, 'min', 70)[0]).toMatchObject({ enabled: true, min: 70 })
    expect(editBoundAt([row({ enabled: false })], 0, 'max', 90)[0]).toMatchObject({ enabled: true, max: 90 })
  })

  it('leaves the row alone when the value is the same', () => {
    const rows = [row({ enabled: false })]
    expect(editBoundAt(rows, 0, 'min', 80)).toBe(rows)
  })

  it('applies the same knock-on rules as ticking the row by hand', () => {
    const rows = [
      row({ enabled: false, type: 'fractured' }),
      row({ id: 'misc.fractured', type: 'misc', enabled: false }),
    ]
    expect(editBoundAt(rows, 0, 'min', 70)[1].chipState).toBe('yes')
  })
})
