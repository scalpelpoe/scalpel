import { describe, it, expect } from 'vitest'
import type { ItemOverrides, OverrideScope, PriceCheckOverride } from '@shared/price-check-overrides'
import { applyOverrides, learnableChips, scopeLabel, targetKey } from './overrides'
import type { StatFilter } from './types'

const RINGS: OverrideScope = { kind: 'class', value: 'Rings' }
const ALL: OverrideScope = { kind: 'all', value: '' }

function f(over: Partial<StatFilter>): StatFilter {
  return {
    id: 'explicit.stat_x',
    text: 'test mod',
    value: 10,
    min: 10,
    max: null,
    enabled: false,
    type: 'explicit',
    ...over,
  }
}

const chip = (id: string, over: Partial<StatFilter> = {}): StatFilter =>
  f({ id, text: id, value: null, min: null, type: 'misc', ...over })

const entry = (id: string, enabled: boolean, over: Partial<PriceCheckOverride> = {}): PriceCheckOverride => ({
  scope: 'all',
  value: '',
  id,
  enabled,
  ...over,
})

const saved = (...entries: PriceCheckOverride[]): ItemOverrides => ({ scopes: [RINGS, ALL], entries })

/** Apply to a freshly opened list. */
const open = (filters: StatFilter[], o: ItemOverrides): StatFilter[] => applyOverrides(filters, o, filters)

describe('applyOverrides rows', () => {
  it('ticks and unticks literally, marks the scope and drops learned', () => {
    const filters = [f({ id: 'a', learned: true }), f({ id: 'b', enabled: true }), chip('misc.identified')]
    const out = open(filters, saved(entry('a', true), entry('b', false), entry('misc.identified', true)))

    expect(out.map((r) => r.enabled)).toEqual([true, false, true])
    expect(out[0]).toMatchObject({ override: ALL, learned: false })
  })

  it('does not mutate its input', () => {
    const filters = [f({ id: 'a' }), chip('misc.ilvl', { value: 84 })]
    const copy = structuredClone(filters)
    open(filters, saved(entry('a', true), entry('misc.ilvl', true)))

    expect(filters).toEqual(copy)
  })

  it('takes the narrower scope', () => {
    const out = open([f({ id: 'a' })], saved(entry('a', false), entry('a', true, { scope: 'class', value: 'Rings' })))

    expect(out[0]).toMatchObject({ enabled: true, override: RINGS })
  })

  it('leaves rows that cannot be overridden alone', () => {
    const filters = [f({ id: 'a', type: 'timeless' }), f({ id: 'b', randomSupport: true })]

    expect(open(filters, saved(entry('a', true), entry('b', true)))).toEqual(filters)
  })

  it('tells rows apart by option', () => {
    const filters = [f({ id: 'a', option: 1 }), f({ id: 'a', option: 2 })]

    expect(open(filters, saved(entry('a', true, { option: 2 }))).map((r) => r.enabled)).toEqual([false, true])
  })

  it('treats an item level row apart from the item level chip', () => {
    const row = f({ id: 'misc.ilvl', text: 'Item Level', type: 'gem', enabled: true })

    expect(open([row], saved(entry('misc.ilvl', false)))[0].enabled).toBe(true)
    expect(open([row], saved(entry('misc.synthetic_ilvl', false)))[0].enabled).toBe(false)
  })
})

describe('applyOverrides yes/no chips', () => {
  const run = (filters: StatFilter[], id: string, enabled: boolean): StatFilter =>
    open(filters, saved(entry(id, enabled))).find((r) => r.id === id) as StatFilter

  it('Off is Any', () => {
    const out = run([chip('misc.corrupted', { chipState: 'no' })], 'misc.corrupted', false)

    expect(out.chipState).toBeUndefined()
    expect(out.override).toEqual(ALL)
  })

  it('On matches the opening state and leaves enabled alone', () => {
    const opening = [chip('misc.corrupted', { chipState: 'no' })]
    const current = [chip('misc.corrupted', { chipState: 'yes' })]
    const out = applyOverrides(current, saved(entry('misc.corrupted', true)), opening)

    expect(out[0]).toMatchObject({ chipState: 'no', enabled: false })
  })

  it('gives Sanctified with no state a No', () => {
    expect(run([chip('misc.sanctified')], 'misc.sanctified', true).chipState).toBe('no')
  })

  it('gives Fractured Yes with a fractured row, else No', () => {
    const withRow = [f({ type: 'fractured' }), chip('misc.fractured')]

    expect(run(withRow, 'misc.fractured', true).chipState).toBe('yes')
    expect(run([chip('misc.fractured')], 'misc.fractured', true).chipState).toBe('no')
  })

  it('leaves Foulborn on an unidentified unique at Any', () => {
    const out = run([chip('misc.foulborn')], 'misc.foulborn', true)

    expect(out.chipState).toBeUndefined()
    expect(out.override).toEqual(ALL)
  })
})

describe('applyOverrides item level chip', () => {
  const ilvl = (over: Partial<StatFilter> = {}): StatFilter => chip('misc.ilvl', { value: 84, min: 84, ...over })
  const on = saved(entry('misc.ilvl', true))

  it('Off clears it', () => {
    const [out] = open([ilvl({ enabled: true, chipState: 'min' })], saved(entry('misc.ilvl', false)))

    expect(out.enabled).toBe(false)
    expect(out.chipState).toBeUndefined()
  })

  it('On is Min', () => {
    expect(open([ilvl()], on)[0]).toMatchObject({ enabled: true, chipState: 'min', min: 84, max: null })
  })

  it('On is Max where the producer opens on Max', () => {
    const tome = ilvl({ enabled: true, chipState: 'max', min: null, max: 84 })
    const cleared = [{ ...tome, enabled: false, chipState: undefined }]

    expect(applyOverrides(cleared, on, [tome])[0]).toMatchObject({
      enabled: true,
      chipState: 'max',
      min: null,
      max: 84,
    })
  })
})

describe('applyOverrides side effects', () => {
  const SKILL = 'mercenary.skill_1'
  const skill = f({ id: SKILL, type: 'mercenary', enabled: true })
  const support = f({ id: 'mercenary.support_1', type: 'mercenary', enabled: true, mercenarySkillId: SKILL })

  it('takes supports down with a skill set Off, even ones set On', () => {
    const out = open([skill, support], saved(entry(SKILL, false), entry(support.id, true)))

    expect(out.map((r) => r.enabled)).toEqual([false, false])
  })

  it('brings back a support set On when its skill goes back to On', () => {
    const now = saved(entry(SKILL, true), entry(support.id, true))
    const off = [skill, support].map((r) => ({ ...r, enabled: false }))
    expect(applyOverrides(off, now, off, { id: SKILL }).map((r) => r.enabled)).toEqual([true, true])
  })

  it('leaves a support ticked by hand when another filter changes', () => {
    const now = saved(entry(SKILL, false), entry('explicit.life', true))
    const rows = [{ ...skill, enabled: false }, support, f({ id: 'explicit.life' })]
    expect(applyOverrides(rows, now, rows, { id: 'explicit.life' }).map((r) => r.enabled)).toEqual([false, true, true])
  })

  it('leaves supports while the player has ticked the skill again', () => {
    const current = [skill, support]
    const out = applyOverrides(current, saved(entry(SKILL, false)), current, { id: support.id })

    expect(out.map((r) => r.enabled)).toEqual([true, true])
  })

  it('moves the Fractured chip to Yes for a fractured row set On', () => {
    const filters = [f({ id: 'fractured.a', type: 'fractured' }), chip('misc.fractured')]

    expect(open(filters, saved(entry('fractured.a', true)))[1].chipState).toBe('yes')
  })

  it('leaves a Fractured chip that has its own override', () => {
    const filters = [f({ id: 'fractured.a', type: 'fractured' }), chip('misc.fractured')]
    const out = open(filters, saved(entry('fractured.a', true), entry('misc.fractured', false)))

    expect(out[1].chipState).toBeUndefined()
  })

  it('with `only`, moves the chip only for that fractured row', () => {
    const filters = [f({ id: 'fractured.a', type: 'fractured' }), f({ id: 'b' }), chip('misc.fractured')]
    const o = saved(entry('fractured.a', true), entry('b', true))

    expect(applyOverrides(filters, o, filters, { id: 'b' })[2].chipState).toBeUndefined()
    expect(applyOverrides(filters, o, filters, { id: 'fractured.a' })[2].chipState).toBe('yes')
  })
})

describe('applyOverrides with `only`', () => {
  it('touches just that target', () => {
    const filters = [f({ id: 'a' }), f({ id: 'b' })]
    const out = applyOverrides(filters, saved(entry('a', true), entry('b', true)), filters, { id: 'a' })

    expect(out.map((r) => r.enabled)).toEqual([true, false])
    expect(out[1]).toBe(filters[1])
  })

  it('takes the wider override left after a clear', () => {
    const filters = [f({ id: 'a', enabled: true, override: RINGS })]
    const [out] = applyOverrides(filters, saved(entry('a', false)), filters, { id: 'a' })

    expect(out).toMatchObject({ enabled: false, override: ALL })
  })

  it('keeps the row as it is when nothing is left', () => {
    const filters = [f({ id: 'a', enabled: true, override: RINGS })]
    const [out] = applyOverrides(filters, saved(), filters, { id: 'a' })

    expect(out.enabled).toBe(true)
    expect(out).not.toHaveProperty('override')
  })

  it('drops the marker from other options when the pin that covered them all is cleared', () => {
    const filters = [
      f({ id: 'a', option: 1, enabled: true, override: RINGS }),
      f({ id: 'a', option: 2, enabled: true, override: RINGS }),
      f({ id: 'b', enabled: true, override: RINGS }),
    ]
    const out = applyOverrides(filters, saved(), filters, { id: 'a', option: 1 })

    expect(out[1]).not.toHaveProperty('override')
    expect(out[1].enabled).toBe(true)
    expect(out[2]).toBe(filters[2])
  })

  it('leaves another option alone, even ticked by hand, while its override still applies', () => {
    const filters = [f({ id: 'a', option: 1 }), f({ id: 'a', option: 2, enabled: true, override: ALL })]
    const o = saved(entry('a', false), entry('a', true, { option: 1 }))

    expect(applyOverrides(filters, o, filters, { id: 'a', option: 1 })[1]).toBe(filters[1])
  })
})

describe('scopeLabel', () => {
  it('names each scope', () => {
    expect(scopeLabel(RINGS)).toBe('all Rings')
    expect(scopeLabel({ kind: 'unique', value: 'Headhunter' })).toBe('Headhunter')
    expect(scopeLabel({ kind: 'base', value: 'Two-Stone Ring' })).toBe('Two-Stone Ring')
    expect(scopeLabel(ALL)).toBe('all items')
  })
})

describe('targetKey', () => {
  it('separates options', () => {
    expect(targetKey({ id: 'a', option: 1 })).not.toBe(targetKey({ id: 'a', option: 2 }))
    expect(targetKey({ id: 'a' })).not.toBe(targetKey({ id: 'a', option: 1 }))
  })
})

describe('learnableChips', () => {
  const SKILL = 'mercenary.skill_1'
  const skill = f({ id: SKILL, type: 'mercenary', enabled: true })
  const support = f({ id: 'mercenary.support_1', type: 'mercenary', mercenarySkillId: SKILL })
  const ids = (filters: StatFilter[], touched: string[] = []): string[] =>
    learnableChips(filters, new Set(touched)).map((c) => c.id)

  it('returns id, type and enabled', () => {
    expect(learnableChips([f({ id: 'a', enabled: true })], new Set())).toEqual([
      { id: 'a', type: 'explicit', enabled: true },
    ])
  })

  it('adds the state without learning, lined up with the full list', () => {
    const rows = [f({ id: 'a', override: ALL }), f({ id: 'b', enabled: true, learned: true })]
    const plain = [f({ id: 'a', enabled: true }), f({ id: 'b' })]
    expect(learnableChips(rows, new Set(), plain)).toEqual([{ id: 'b', type: 'explicit', enabled: true, base: false }])
  })

  it('drops overridden rows', () => {
    expect(ids([f({ id: 'a', override: ALL }), f({ id: 'b' })])).toEqual(['b'])
  })

  it('drops touched rows, by their override target', () => {
    const rows = [f({ id: 'a', option: 1 }), f({ id: 'a', option: 2 })]
    const out = learnableChips(rows, new Set([targetKey({ id: 'a', option: 1 })]))

    expect(out).toHaveLength(1)
    expect(
      ids([f({ id: 'misc.ilvl', text: 'Item Level', type: 'gem' })], [targetKey({ id: 'misc.synthetic_ilvl' })]),
    ).toEqual([])
  })

  it('drops the supports of an overridden or touched skill', () => {
    expect(ids([{ ...skill, override: ALL }, support])).toEqual([])
    expect(ids([skill, support], [targetKey({ id: SKILL })])).toEqual([])
    expect(ids([skill, support])).toEqual([SKILL, support.id])
  })
})
