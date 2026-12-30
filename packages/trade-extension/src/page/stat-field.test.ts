// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemRef } from '../mod-pools/resolve'
import { STAT_FIELD_EVENT, STAT_FIELDS_ASK_EVENT, STAT_FIELDS_CHANGED_EVENT, STAT_FIELDS_EVENT } from './messages'
import { FIELD_STOP_KEY, startStatField } from './stat-field'
import { mountSite, type StatGroup } from './test-helpers'

const ring: ItemRef = { name: null, type: null, category: 'accessory.ring', rarity: null }
const filters = { type_filters: { filters: { category: { option: 'accessory.ring' } } } }
const STATS: StatGroup[] = [
  { type: 'and', ids: ['explicit.stat_1', 'explicit.stat_2'] },
  { type: 'weight', ids: ['pseudo.pseudo_total_life', 'explicit.stat_1', 'explicit.stat_3|4'] },
]

let posted: unknown[]
let errors: unknown[]
let stop: () => void

const onError = (event: ErrorEvent) => {
  event.preventDefault()
  errors.push(event.error)
}

const onAnswer = (event: Event) => {
  const { detail } = event as CustomEvent<unknown>
  // Nothing else gets from one world to the other in Chrome and in Firefox.
  expect(detail).toBeTypeOf('string')
  posted.push(JSON.parse(detail as string))
}

const mount = (options: Parameters<typeof mountSite>[1] = {}) => mountSite({ filters }, { stats: STATS, ...options })
const at = (box: Element) => [...document.querySelectorAll('input.minmax')].indexOf(box)
const message = (box: Element, statId: string, item = ring) => ({
  at: at(box),
  statId,
  item,
})
const focus = (box: HTMLInputElement) => {
  box.blur()
  box.focus()
  expect(document.activeElement).toBe(box)
}

beforeEach(() => {
  posted = []
  errors = []
  window.addEventListener('error', onError)
  document.addEventListener(STAT_FIELD_EVENT, onAnswer)
  stop = startStatField(window)
})

afterEach(() => {
  stop()
  window.removeEventListener('error', onError)
  document.removeEventListener(STAT_FIELD_EVENT, onAnswer)
  document.body.innerHTML = ''
})

describe('a min or max box of a stat filter', () => {
  it('posts the stat of its own row, in any group', () => {
    const [first, second] = mount().groups
    const boxes = [first.rows[0].min, first.rows[1].max, second.rows[0].min]
    for (const box of boxes) focus(box)
    expect(posted).toEqual([
      message(boxes[0], 'explicit.stat_1'),
      message(boxes[1], 'explicit.stat_2'),
      message(boxes[2], 'pseudo.pseudo_total_life'),
    ])
    expect(at(boxes[1])).toBe(at(boxes[0]) + 3)
  })

  it('tells the same stat apart by its box, and passes an option suffix on', () => {
    const [first, second] = mount().groups
    focus(second.rows[1].min)
    focus(first.rows[0].min)
    focus(second.rows[2].max)
    expect(posted).toEqual([
      message(second.rows[1].min, 'explicit.stat_1'),
      message(first.rows[0].min, 'explicit.stat_1'),
      message(second.rows[2].max, 'explicit.stat_3|4'),
    ])
    expect(at(second.rows[1].min)).not.toBe(at(first.rows[0].min))
  })

  it('posts again on every focus, with what the page has then', () => {
    const site = mount()
    const [row] = site.groups[0].rows
    focus(row.min)
    row.component.props.filter = { id: 'explicit.stat_9', mutable: true }
    site.change((p) => {
      p.filters = {}
    })
    expect(posted).toHaveLength(1)
    focus(row.min)
    expect(posted[1]).toEqual(message(row.min, 'explicit.stat_9', { ...ring, category: null }))
    expect(site.watchers.size).toBe(0)
  })

  it('answers a focusin that does not bubble, before it returns', () => {
    const [row] = mount().groups[0].rows
    focus(row.min)
    row.component.props.filter = { id: 'explicit.stat_9', mutable: true }
    row.min.dispatchEvent(new FocusEvent('focusin'))
    expect(posted.at(-1)).toEqual(message(row.min, 'explicit.stat_9'))
  })

  it('leaves the box, its value and the focus alone', () => {
    const [row] = mount().groups[0].rows
    row.min.value = '12'
    const before = document.body.innerHTML
    focus(row.min)
    expect(posted).toHaveLength(1)
    expect(document.body.innerHTML).toBe(before)
    expect(row.min.value).toBe('12')
    expect(document.activeElement).toBe(row.min)
  })
})

describe('other boxes', () => {
  /** A property row as the fixture has them, with the component the site would draw it with. */
  const property = (site: ReturnType<typeof mount>, row: Element, filter: Record<string, unknown>) => {
    const root = (site.root as unknown as { _vnode: { component: { subTree: { children: unknown[] } } } })._vnode
    root.component.subTree.children.push({ component: { props: { filter }, subTree: { el: row, children: [] } } })
  }

  it.each<[string, Record<string, unknown>]>([
    ['an item property', { id: 'ilvl', mutable: true }],
    ['the price', { id: 'price', minMax: true }],
    ['an id with a dot that the user cannot change', { id: 'explicit.stat_1' }],
  ])('posts nothing for the min of %s', (_, filter) => {
    const site = mount()
    const min = site.root.querySelector<HTMLInputElement>('.search-advanced-pane.blue input.minmax')!
    const row = min.closest('.filter')!
    expect(min.closest('.filter-group-body')).not.toBeNull()
    // The fixture's groups are closed; jsdom focuses in them all the same.
    property(site, row, filter)
    focus(min)
    expect(posted).toEqual([])
  })

  it("posts nothing for a group's own min and max, or a weight box", () => {
    const site = mount()
    const group = site.groups[1]
    // Even with a component that would pass.
    property(site, group.header[0].closest('.filter')!, { id: 'explicit.stat_1', mutable: true })
    for (const box of [...group.header, group.rows[0].weight!]) focus(box)
    expect(group.header).toHaveLength(2)
    expect(posted).toEqual([])
  })
})

describe('a page that is not as expected', () => {
  it.each<[string, (site: ReturnType<typeof mount>) => void]>([
    ['a row without such a component', (site) => delete site.groups[0].rows[0].component.props.filter],
    [
      'a filter that throws',
      (site) =>
        Object.defineProperty(site.groups[0].rows[0].component.props, 'filter', {
          get() {
            throw new Error('page')
          },
        }),
    ],
    ['an item that does not read', (site) => Object.assign(site.state, { persistent: null })],
    [
      'a store that throws',
      (site) =>
        Object.defineProperty(site.state, 'persistent', {
          get() {
            throw new Error('page')
          },
        }),
    ],
    ['no app around the box', (site) => site.root.removeAttribute('data-v-app')],
  ])('posts nothing and throws nothing: %s', (_, break_) => {
    const site = mount()
    break_(site)
    focus(site.groups[0].rows[0].min)
    expect(posted).toEqual([])
    expect(errors).toEqual([])
  })

  it('posts nothing and throws nothing: no store', () => {
    const site = mount({ store: false })
    focus(site.groups[0].rows[0].min)
    expect(posted).toEqual([])
    expect(errors).toEqual([])
  })
})

describe('all boxes at once', () => {
  const ask = () => {
    let answer: { stats: Array<string | null>; item: ItemRef } | null = null
    const onFields = (event: Event) => {
      answer = JSON.parse((event as CustomEvent<string>).detail)
    }
    document.addEventListener(STAT_FIELDS_EVENT, onFields)
    document.dispatchEvent(new CustomEvent(STAT_FIELDS_ASK_EVENT))
    document.removeEventListener(STAT_FIELDS_EVENT, onFields)
    return answer as { stats: Array<string | null>; item: ItemRef } | null
  }

  it('gives the stat of each, and null for properties and the group itself', () => {
    const { groups } = mount()
    const { stats, item } = ask() ?? { stats: [] }
    expect(item).toEqual(ring)
    expect(stats).toHaveLength(document.querySelectorAll('input.minmax').length)
    const [first, second] = groups
    expect(stats[at(first.rows[0].min)]).toBe('explicit.stat_1')
    expect(stats[at(first.rows[1].max)]).toBe('explicit.stat_2')
    expect(stats[at(second.rows[2].min)]).toBe('explicit.stat_3|4')
    expect(second.header.map((box) => stats[at(box)])).toEqual([null, null])
    expect(stats.filter(Boolean)).toHaveLength(10)
  })

  it('says when the answer may be another one, once it was asked, until it is stopped', () => {
    const changed = vi.fn()
    document.addEventListener(STAT_FIELDS_CHANGED_EVENT, changed)
    const site = mount()
    site.change(() => {})
    expect(changed).not.toHaveBeenCalled()
    ask()
    ask()
    expect(site.watchers.size).toBe(1)
    site.change(() => {})
    expect(changed).toHaveBeenCalledTimes(1)
    stop()
    expect(site.watchers.size).toBe(0)
    expect(ask()).toBeNull()
    document.removeEventListener(STAT_FIELDS_CHANGED_EVENT, changed)
  })

  it('gives no answer and throws nothing without a store', () => {
    mount({ store: false })
    expect(ask()).toBeNull()
    expect(errors).toEqual([])
  })
})

/** Firefox runs the script again in the tabs that are open when the extension is updated, or turned off and on. */
describe('a second copy of the script in the page', () => {
  it('is the only one that posts, and an old stop does not remove it', () => {
    const [row] = mount().groups[0].rows
    const second = startStatField(window)
    const kept = (window as unknown as Record<string, unknown>)[FIELD_STOP_KEY]
    focus(row.min)
    expect(posted).toHaveLength(1)
    stop()
    expect((window as unknown as Record<string, unknown>)[FIELD_STOP_KEY]).toBe(kept)
    second()
    expect(FIELD_STOP_KEY in window).toBe(false)
    focus(row.min)
    expect(posted).toHaveLength(1)
  })
})
