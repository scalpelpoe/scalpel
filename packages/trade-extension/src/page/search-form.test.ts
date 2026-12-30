// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { askForm } from '../content/search-form'
import { FORM_ASK_EVENT } from './messages'
import { FORM_STOP_KEY, startSearchForm } from './search-form'
import { mountForm, type SiteGroup } from './test-helpers'

const LIFE = 'explicit.stat_3299347043'
const STR = 'explicit.stat_4080418644'
const KNOWN = {
  [LIFE]: { text: '+# to maximum Life' },
  [STR]: { text: '+# to Strength' },
  'pseudo.room': { text: 'Has Room: Apex (#)', option: { options: [] } },
}

let stop: () => void
beforeEach(() => {
  stop = startSearchForm(window)
})
afterEach(() => {
  stop()
  document.body.innerHTML = ''
})

const mount = (...stats: SiteGroup[]) => mountForm(stats, KNOWN)
const and = (...filters: SiteGroup['filters']): SiteGroup => ({ type: 'and', filters })
const life = (value: Record<string, unknown> = {}, disabled = false) => ({ id: LIFE, value, disabled })
const add = (statId = LIFE, low = 40) =>
  askForm(document, { kind: 'add', statId, text: '+60 to maximum Life', rolls: [[{ min: low, max: 70 }]] })
const remove = (statId = LIFE) => askForm(document, { kind: 'remove', statId })
const not = (statId = LIFE) => askForm(document, { kind: 'not', statId })
const searched = (on?: string[], not: string[] = []) => askForm(document, { kind: 'searched', ...(on && { on, not }) })

describe('adding a mod to the search form', () => {
  it('adds it with its min, and saves the form once', () => {
    const { stats, saves } = mount(and())
    expect(add()).toEqual({ on: [LIFE], not: [], known: true })
    expect(stats).toEqual([and(life({ min: 40 }))])
    expect(saves).toEqual([stats])
  })

  it('takes the first And group that is on', () => {
    const { stats } = mount({ ...and(), disabled: true }, { type: 'count', filters: [] }, and(), and())
    add()
    expect(stats.map((group) => group.filters.length)).toEqual([0, 0, 1, 0])
  })

  it('makes an And group when there is none', () => {
    const { stats } = mount({ type: 'not', filters: [] })
    add()
    expect(stats).toEqual([{ type: 'not', filters: [] }, and(life({ min: 40 }))])
  })

  it('never adds a stat twice', () => {
    const { stats, saves } = mount({ type: 'count', filters: [life({ min: 90 })] }, and())
    expect(add()).toEqual({ on: [LIFE], not: [], known: true })
    expect(stats[1].filters).toEqual([])
    expect(saves).toEqual([])
  })

  it('switches a switched-off filter on and keeps its numbers', () => {
    const { stats, saves } = mount(and(life({ min: 90, max: 95 }, true)))
    add()
    expect(stats).toEqual([and(life({ min: 90, max: 95 }))])
    expect(saves).toHaveLength(1)
  })

  it('leaves a switched-off filter off when another group has the stat', () => {
    const { stats, saves } = mount(and(life({ min: 90 }, true)), { type: 'count', filters: [life()] })
    add()
    expect(stats[0].filters).toEqual([life({ min: 90 }, true)])
    expect(saves).toEqual([])
  })

  it('moves it out of a Not group', () => {
    const { stats, saves } = mount({ type: 'not', filters: [{ id: STR }, life()] }, and())
    expect(add()).toEqual({ on: [LIFE], not: [STR], known: true })
    expect(stats).toEqual([{ type: 'not', filters: [{ id: STR }] }, and(life({ min: 40 }))])
    expect(saves).toHaveLength(1)
  })

  it('leaves what is off alone: a group, and a filter in a Not group', () => {
    const off = { ...and(life({ min: 1 })), disabled: true }
    const not = { type: 'not', filters: [life({}, true)] }
    const { stats } = mount(structuredClone(off), structuredClone(not), and())
    add()
    expect(stats).toEqual([off, not, and(life({ min: 40 }))])
  })

  it('gives a stat with options no number', () => {
    const { stats } = mount(and())
    askForm(document, { kind: 'add', statId: 'pseudo.room', text: 'Has Room: Apex (1)', rolls: [] })
    expect(stats[0].filters).toEqual([{ id: 'pseudo.room', value: {}, disabled: false }])
  })
})

describe('taking a mod out of the search form', () => {
  it('takes it out of every group but a Not group', () => {
    const { stats, saves } = mount(
      and({ id: STR }, life(), life({}, true)),
      { type: 'not', filters: [life()] },
      { type: 'weight', filters: [life({ min: 1, weight: 2 }), { id: STR }] },
    )
    expect(remove()).toEqual({ on: [STR], not: [LIFE], known: true })
    expect(stats.map((group) => group.filters.map((f) => f.id))).toEqual([[STR], [LIFE], [STR]])
    expect(saves).toHaveLength(1)
  })

  it("puts the player's numbers back after a search, without a weight", () => {
    const { stats } = mount(and(), { type: 'weight', filters: [life({ min: 90, max: 99, weight: 2 })] })
    remove()
    searched()
    add()
    expect(stats[0].filters).toEqual([life({ min: 90, max: 99 })])
    // Also when they are taken out a second time.
    remove()
    add()
    expect(stats[0].filters).toEqual([life({ min: 90, max: 99 })])
  })

  it('puts back numbers that the player changed after a +', () => {
    const { stats } = mount(and())
    add()
    stats[0].filters[0] = life({ min: 55 })
    remove()
    add()
    expect(stats[0].filters).toEqual([life({ min: 55 })])
  })

  it.each([
    ['a Count group', { type: 'count', filters: [life({ min: 90 })] }],
    ['a Weight group', { type: 'weight', filters: [life({ min: 90, weight: 2 })] }],
    ['no numbers', and(life())],
    ['two places', and(life({ min: 1 }), life({ min: 2 }, true))],
  ])('puts a - back as it was: %s', (_name, group: SiteGroup) => {
    const { stats, saves } = mount(and({ id: STR }), structuredClone(group))
    remove()
    add()
    expect(stats).toEqual([and({ id: STR }), group])
    expect(saves).toHaveLength(2)
  })

  it('puts a + back as it was: a switched-off filter', () => {
    const group = and(life({ min: 90 }, true))
    const { stats } = mount(and(), structuredClone(group))
    add()
    expect(remove()?.on).toEqual([])
    expect(stats).toEqual([and(), group])
  })

  it('puts it back at its place in the group', () => {
    const before = [
      and({ id: STR }, life({ min: 1 }), { id: 'pseudo.room' }, life({ min: 2 }), { id: 'explicit.last' }),
    ]
    const { stats } = mount(...structuredClone(before))
    remove()
    add()
    expect(stats).toEqual(before)
    not()
    // The player took one out in between.
    stats[0].filters.splice(0, 2)
    add()
    expect(stats[0].filters.map((f) => f.id)).toEqual(['explicit.last', LIFE, LIFE])
  })

  it('takes the And group when the old group is no longer the same', () => {
    const { stats } = mount(and(), { type: 'count', filters: [life({ min: 90 })] })
    remove()
    stats[1].type = 'not'
    add()
    expect(stats).toEqual([and(life({ min: 90 })), { type: 'not', filters: [] }])
  })

  it('gives a mod without numbers a min, once it was searched without it', () => {
    const { stats } = mount(and(life()))
    for (const low of [40, 50]) {
      remove()
      searched()
      add(LIFE, low)
      searched()
      expect(stats).toEqual([and(life({ min: low }))])
    }
  })

  it('still knows its own numbers after a - that was put back', () => {
    const { stats } = mount(and())
    add(LIFE, 40)
    searched()
    remove()
    add(LIFE, 40)
    remove()
    searched([])
    add(LIFE, 50)
    expect(stats).toEqual([and(life({ min: 50 }))])
  })

  it('can still undo a click that a running search does not have', () => {
    const count = { type: 'count', filters: [life({ min: 90 })] }
    const { stats } = mount(and(), structuredClone(count))
    remove()
    searched([LIFE])
    add()
    expect(stats).toEqual([and(), count])
  })

  it('forgets our own numbers, so another listing gives its own', () => {
    const { stats } = mount(and())
    add(LIFE, 40)
    remove()
    add(LIFE, 50)
    expect(stats[0].filters).toEqual([life({ min: 50 })])
  })

  it('does nothing when it is not there', () => {
    const { commits, saves } = mount(and())
    expect(remove()).toEqual({ on: [], not: [], known: true })
    expect([...commits, ...saves]).toEqual([])
  })
})

describe('leaving out items with a mod', () => {
  const notGroup = (...filters: SiteGroup['filters']): SiteGroup => ({ type: 'not', filters })

  it('moves it from every group to a new Not group, without numbers', () => {
    const { stats, saves } = mount(and(life({ min: 40 }), { id: STR }), { type: 'count', filters: [life({ max: 9 })] })
    expect(not()).toEqual({ on: [STR], not: [LIFE], known: true })
    expect(stats).toEqual([and({ id: STR }), { type: 'count', filters: [] }, notGroup(life())])
    expect(saves).toHaveLength(1)
  })

  it('takes the first Not group that is on', () => {
    const { stats } = mount(and(life()), { ...notGroup(), disabled: true }, notGroup({ id: STR }))
    not()
    expect(stats).toEqual([and(), { ...notGroup(), disabled: true }, notGroup({ id: STR }, life())])
  })

  it('switches a switched-off filter of a Not group on', () => {
    const { stats } = mount(and(life()), notGroup(life({ min: 5 }, true)))
    not()
    expect(stats).toEqual([and(), notGroup(life({ min: 5 }))])
  })

  it('does nothing when the form leaves it out already', () => {
    const { commits } = mount(and(), notGroup(life()))
    expect(not()?.not).toEqual([LIFE])
    expect(commits).toEqual([])
  })

  it('goes to a Not group and out again, and leaves nothing', () => {
    const off = and(life({ min: 90 }, true))
    const { stats } = mount(structuredClone(off))
    not()
    expect(stats).toEqual([off, notGroup(life())])
    expect(remove()).toEqual({ on: [], not: [], known: true })
    expect(stats).toEqual([off])
  })

  it('puts it back as it was with a +, without the new group', () => {
    const count = { type: 'count', filters: [life({ min: 90 })] }
    const { stats } = mount(and(), structuredClone(count))
    not()
    expect(add()).toEqual({ on: [LIFE], not: [], known: true })
    expect(stats).toEqual([and(), count])
  })

  it('puts a + from a Not group back as it was', () => {
    const { stats } = mount(notGroup(life({ min: 5 })))
    add()
    expect(stats).toEqual([notGroup(), and(life({ min: 40 }))])
    not()
    expect(stats).toEqual([notGroup(life({ min: 5 }))])
  })

  it('takes it out of a Not group too, and leaves what is off', () => {
    const off = life({ min: 1 }, true)
    const { stats } = mount(and(), notGroup(life({ min: 5 }), { id: STR }, structuredClone(off)))
    expect(remove()).toEqual({ on: [], not: [STR], known: true })
    expect(stats).toEqual([and(), notGroup({ id: STR }, off)])
  })

  it('leaves no empty group after +, Not and -', () => {
    const { stats } = mount(and())
    add()
    not()
    expect(stats).toEqual([and(), notGroup(life())])
    remove()
    expect(stats).toEqual([and()])
  })

  it('keeps the new group while it has another mod', () => {
    const { stats } = mount(and(life(), { id: STR }))
    not()
    not(STR)
    add()
    expect(stats).toEqual([and(life()), notGroup({ id: STR, value: {}, disabled: false })])
    add(STR)
    expect(stats.map((group) => group.type)).toEqual(['and'])
  })

  it("never removes the player's own empty group", () => {
    const { stats } = mount(and(life()), notGroup())
    not()
    add()
    expect(stats).toEqual([and(life()), notGroup()])
  })

  it("gives the player's numbers back after a search", () => {
    const { stats } = mount(and(life({ min: 90 })))
    not()
    searched([], [LIFE])
    add()
    // The group stays, as Not would put the mod back in it.
    expect(stats).toEqual([and(life({ min: 90 })), notGroup()])
  })

  it('goes by the form when the player changed it after a click', () => {
    const { stats } = mount(and(life({ min: 90 })))
    remove()
    stats.push(notGroup(life({ min: 5 })))
    add()
    not()
    expect(stats).toEqual([and(), notGroup(life({ min: 5 }))])
  })
})

describe('asking about the form', () => {
  it('says what it searches for', () => {
    const { commits } = mount(
      and(life(), { id: 'explicit.off', disabled: true }),
      { type: 'not', filters: [{ id: STR }] },
      { type: 'count', filters: [{ id: STR }, life()] },
      { ...and({ id: 'explicit.other' }), disabled: true },
    )
    expect(askForm(document, { kind: 'state' })).toEqual({ on: [LIFE, STR], not: [STR], known: false })
    expect(askForm(document, { kind: 'state', statId: STR })?.known).toBe(true)
    expect(commits).toEqual([])
  })

  it('does not add a stat that the site does not know', () => {
    const { commits } = mount(and())
    expect(add('explicit.unknown')).toEqual({ on: [], not: [], known: false })
    expect(add('constructor')).toEqual({ on: [], not: [], known: false })
    expect(commits).toEqual([])
  })

  it('has no answer when the site is not as expected', () => {
    expect(add()).toBeNull()
    const { site, stats } = mount(and())
    const { static_, save } = site
    Object.assign(site, { save: undefined })
    expect(add()).toBeNull()
    Object.assign(site, { save, static_: {} })
    expect(add()).toBeNull()
    Object.assign(site, { static_ })
    Object.assign(stats[0], { filters: 'x' })
    expect(add()).toBeNull()
  })

  it('has no answer when the site throws', () => {
    const { site } = mount(and())
    site.save = () => {
      throw new Error('site')
    }
    expect(add()).toBeNull()
  })

  it('ignores what is not a question', () => {
    const { commits } = mount(and())
    for (const detail of [undefined, '{', 'null', JSON.stringify({ kind: 'add', statId: LIFE, text: 'x', rolls: 'x' })])
      document.dispatchEvent(new CustomEvent(FORM_ASK_EVENT, { detail }))
    expect(commits).toEqual([])
  })

  it('has one copy that answers after an update of the extension', () => {
    const { saves } = mount(and())
    const later = startSearchForm(window)
    add()
    expect(saves).toHaveLength(1)
    later()
    expect(add()).toBeNull()
    expect(FORM_STOP_KEY in window).toBe(false)
  })
})
