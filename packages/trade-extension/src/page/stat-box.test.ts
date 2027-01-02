// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemRef } from '../mod-pools/resolve'
import { TAP_SOURCE } from '../tap/messages'
import { startStatBox, STOP_KEY } from './stat-box'
import { entry, mountSite, type Options, type Persistent, statOptions } from './test-helpers'

const noItem: ItemRef = {
  name: null,
  type: null,
  category: null,
  rarity: null,
}
const jewel: ItemRef = { ...noItem, category: 'jewel' }

let posted: Array<{
  source: string
  kind: string
  item?: ItemRef
  reason?: string
  filtered?: boolean
  behind?: boolean
}>
let stop: () => void

function send(data: unknown, source: unknown = window) {
  window.dispatchEvent(new MessageEvent('message', { data, source: source as Window }))
}
const ask = () => send({ source: TAP_SOURCE, kind: 'item?' })
const hide = (item: ItemRef, ids: string[] | null, { keep = [] as string[], spare = 300 } = {}) =>
  send({ source: TAP_SOURCE, kind: 'stat-hide', item, hide: ids, ...(ids && { keep, spare }) })
const items = () => posted.filter((m) => m.kind === 'item').map((m) => m.item)
const errors = () => posted.filter((m) => m.kind === 'stat-box-error')
const lists = () => posted.filter((m) => m.kind === 'stat-list').map((m) => m.filtered)
/** Each `stat-list` as one word. */
const said = () =>
  posted.filter((m) => m.kind === 'stat-list').map((m) => (m.filtered ? 'filtered' : m.behind ? 'behind' : 'full'))
const ids = (options: Options) => options.flatMap((g) => g.entries.map((e) => e.id))
const jewelFilters = () => ({
  type_filters: { filters: { category: { option: 'jewel' } } },
})
const HIDE = ['pseudo.life', 'explicit.mana']

const outside = () => {
  const button = document.createElement('button')
  document.body.append(button)
  return button
}

beforeEach(() => {
  posted = []
  vi.spyOn(window, 'postMessage').mockImplementation((m: unknown) => {
    posted.push(m as (typeof posted)[number])
  })
  stop = startStatBox(window)
})

afterEach(() => {
  stop()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the item', () => {
  it('posts the item when category, rarity, name or type changes', () => {
    const site = mountSite()
    ask()
    expect(items()).toEqual([noItem])
    site.change((p) => {
      p.filters = jewelFilters()
    })
    site.change((p) => {
      p.filters = {
        type_filters: {
          filters: {
            category: { option: 'jewel' },
            rarity: { option: 'unique' },
          },
        },
      }
    })
    site.change((p) => {
      p.name = "Watcher's Eye"
    })
    site.change((p) => {
      p.type = 'Prismatic Jewel'
    })
    site.change(() => {})
    const unique = { ...jewel, rarity: 'unique' }
    expect(items()).toEqual([
      noItem,
      jewel,
      unique,
      { ...unique, name: "Watcher's Eye" },
      { ...unique, name: "Watcher's Eye", type: 'Prismatic Jewel' },
    ])
    expect(posted[0]).toEqual({
      source: TAP_SOURCE,
      kind: 'item',
      item: noItem,
    })
  })

  it('ignores the type filters while their group is switched off', () => {
    const site = mountSite({ filters: jewelFilters() })
    const original = site.options()
    ask()
    site.open()
    hide(jewel, HIDE)
    const tick = (disabled: boolean) =>
      site.change((p) => {
        p.filters = {
          type_filters: { filters: { category: { option: 'jewel' }, rarity: { option: 'unique' } }, disabled },
        }
      })
    tick(true)
    expect(site.options()).toBe(original)
    tick(false)
    expect(items()).toEqual([jewel, noItem, { ...jewel, rarity: 'unique' }])
  })

  it('reads a name or type given with a discriminator', () => {
    mountSite({
      name: { option: 'Vaal Regalia', discriminator: 'a' },
      type: { option: 3, discriminator: 'b' },
    })
    ask()
    expect(items()).toEqual([{ ...noItem, name: 'Vaal Regalia' }])
  })

  it('answers item? every time', () => {
    mountSite()
    ask()
    ask()
    expect(items()).toEqual([noItem, noItem])
  })

  it('posts the item once the app has mounted', () => {
    ask()
    expect(posted).toEqual([])
    const site = mountSite()
    site.open()
    expect(items()).toEqual([noItem])
  })

  it('looks for the app when the DOM is ready', () => {
    stop()
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
    stop = startStatBox(window)
    mountSite()
    document.dispatchEvent(new Event('DOMContentLoaded'))
    expect(items()).toEqual([noItem])
  })

  it('moves to the new store when the app mounts again', () => {
    const old = mountSite()
    ask()
    old.root.remove()
    const site = mountSite({ filters: jewelFilters() })
    site.open()
    expect(old.watchers.size).toBe(0)
    expect(site.watchers.size).toBe(1)
    expect(items()).toEqual([noItem, jewel])
  })

  it('ignores messages that are not from the page', () => {
    mountSite()
    send({ source: TAP_SOURCE, kind: 'item?' }, null)
    send({ source: 'other', kind: 'item?' })
    send(null)
    expect(posted).toEqual([])
  })
})

describe('the stat list', () => {
  let site: ReturnType<typeof mountSite>
  let original: Options
  beforeEach(() => {
    site = mountSite()
    original = site.options()
    ask()
  })

  it('filters the open box and drops empty groups', () => {
    site.open()
    hide(noItem, HIDE)
    expect(ids(site.options())).toEqual(['explicit.armour'])
    expect(site.options()).toEqual([{ label: 'Explicit', icon: 'x', entries: [entry('explicit.armour')] }])
    expect(ids(original)).toEqual(['pseudo.life', 'explicit.mana', 'explicit.armour'])
  })

  it('filters a box that opens after the list came', () => {
    hide(noItem, HIDE)
    expect(site.options()).toBe(original)
    site.open()
    expect(ids(site.options())).toEqual(['explicit.armour'])
  })

  it('swaps again when a new list arrives', () => {
    site.open()
    hide(noItem, HIDE)
    hide(noItem, ['explicit.armour'])
    expect(ids(site.options())).toEqual(['pseudo.life', 'explicit.mana'])
  })

  it('keeps the same entry objects', () => {
    site.open()
    hide(noItem, HIDE)
    expect(site.options()[0].entries[0]).toBe(original[1].entries[1])
  })

  it('puts the original array back when the focus goes elsewhere', () => {
    site.open()
    hide(noItem, HIDE)
    outside().focus()
    expect(site.options()).toBe(original)
  })

  // The site drops the focus while the window loses it, and then the browser sends no `focusout`.
  it('puts it back when the user goes to another window', () => {
    site.open()
    hide(noItem, HIDE)
    expect(site.options()).not.toBe(original)
    site.input().dispatchEvent(new FocusEvent('blur'))
    expect(site.options()).toBe(original)
  })

  // How vue-multiselect closes after a pick: the site has the entry, then the input blurs to nothing.
  it('puts it back when the input blurs', () => {
    site.open()
    hide(noItem, HIDE)
    site.input().blur()
    expect(site.options()).toBe(original)
  })

  it('stays swapped while focus moves inside the box', () => {
    site.open()
    hide(noItem, HIDE)
    const swapped = site.options()
    site.els[0].focus()
    site.input().focus()
    expect(site.options()).toBe(swapped)
    site.els[0].focus()
    outside().focus()
    expect(site.options()).toBe(original)
  })

  it('does not put it back when the site has set its own new options', () => {
    site.open()
    hide(noItem, HIDE)
    const own = statOptions()
    site.components[0].props.options = own
    outside().focus()
    expect(site.options()).toBe(own)
  })

  it('puts everything back on a null list', () => {
    site.open()
    hide(noItem, HIDE)
    hide(noItem, null)
    expect(site.options()).toBe(original)
  })

  it('ignores a hide list for an item that is no longer selected', () => {
    site.open()
    hide(jewel, HIDE)
    expect(site.options()).toBe(original)
  })

  it('drops the list as soon as the item changes, and waits for the new one', () => {
    site.open()
    hide(noItem, HIDE)
    site.change((p) => {
      p.filters = jewelFilters()
    })
    expect(site.options()).toBe(original)
    hide(noItem, HIDE)
    expect(site.options()).toBe(original)
    hide(jewel, HIDE)
    expect(ids(site.options())).toEqual(['explicit.armour'])
  })

  it('forgets the item and the list once the store no longer reads', () => {
    hide(noItem, HIDE)
    site.state.persistent = null as unknown as Persistent
    site.open()
    expect(site.options()).toBe(original)
    expect(errors()).toHaveLength(1)
  })

  it('finds the store and the box past an app without a store', () => {
    document.body.prepend(site.toasts)
    stop()
    stop = startStatBox(window)
    site.open()
    ask()
    hide(noItem, HIDE)
    expect(ids(site.options())).toEqual(['explicit.armour'])
    expect(errors()).toEqual([])
  })

  it('says what went wrong, briefly', () => {
    Object.defineProperty(site.components[0].props, 'options', {
      get: () => original,
      set: () => {
        throw new Error(`read only ${'x'.repeat(200)}`)
      },
    })
    site.open()
    hide(noItem, HIDE)
    expect(errors()[0].reason).toBe(`unexpected error: read only ${'x'.repeat(110)}`)
  })

  it('ignores a malformed hide list', () => {
    site.open()
    send({
      source: TAP_SOURCE,
      kind: 'stat-hide',
      item: noItem,
      hide: 'pseudo.life',
    })
    send({ source: TAP_SOURCE, kind: 'stat-hide', item: noItem, hide: [1] })
    send({ source: TAP_SOURCE, kind: 'stat-hide', hide: HIDE })
    expect(site.options()).toBe(original)
  })

  it.each<[string, Record<string, unknown>]>([
    ['no keep', { spare: 300 }],
    ['a keep that is no array', { keep: 'all', spare: 300 }],
    ['a keep with other things than strings', { keep: [1], spare: 300 }],
    ['no spare', { keep: [] }],
    ['a spare that is no number', { keep: [], spare: '300' }],
    ['a spare that is not a count', { keep: [], spare: Number.NaN }],
    ['a negative spare', { keep: [], spare: -1 }],
  ])('ignores a list with %s', (_, rest) => {
    site.open()
    send({ source: TAP_SOURCE, kind: 'stat-hide', item: noItem, hide: HIDE, ...rest })
    expect(site.options()).toBe(original)
    expect(errors()).toEqual([])
  })

  it('restores and stops watching on stop', () => {
    site.open()
    hide(noItem, HIDE)
    stop()
    expect(site.options()).toBe(original)
    expect(site.watchers.size).toBe(0)
    site.input().blur()
    site.open()
    hide(noItem, HIDE)
    expect(site.options()).toBe(original)
  })
})

describe('what it says about the list', () => {
  let site: ReturnType<typeof mountSite>
  beforeEach(() => {
    site = mountSite()
    ask()
  })

  it('tells when the list is filtered, and when the full one is back', () => {
    hide(noItem, HIDE)
    expect(lists()).toEqual([])
    site.open()
    expect(posted.at(-1)).toEqual({ source: TAP_SOURCE, kind: 'stat-list', filtered: true, behind: false })
    site.input().blur()
    expect(lists()).toEqual([true, false])
    site.open()
    hide(noItem, null)
    expect(lists()).toEqual([true, false, true, false])
  })

  it('says nothing when a new list takes the place of an earlier one', () => {
    site.open()
    hide(noItem, HIDE)
    hide(noItem, ['explicit.armour'])
    site.els[0].focus()
    site.open()
    expect(lists()).toEqual([true])
  })

  it('tells that the full list is back when the item changes or no longer reads', () => {
    site.open()
    hide(noItem, HIDE)
    site.change((p) => {
      p.filters = jewelFilters()
    })
    expect(lists()).toEqual([true, false])
    hide(jewel, HIDE)
    site.state.persistent = null as unknown as Persistent
    site.change(() => {})
    expect(lists()).toEqual([true, false, true, false])
  })

  it('tells when it finds that the site has put its own options back', () => {
    site.open()
    hide(noItem, HIDE)
    site.components[0].props.options = statOptions()
    site.change(() => {})
    expect(lists()).toEqual([true, false])
  })

  it('tells about both boxes when the open one was taken away and another opens', () => {
    stop()
    document.body.innerHTML = ''
    stop = startStatBox(window)
    site = mountSite({}, { boxes: 2 })
    ask()
    hide(noItem, HIDE)
    site.open(0)
    site.els[0].remove()
    site.open(1)
    expect(lists()).toEqual([true, false, true])
  })

  it('tells again when the box was taken away and came back with its list still filtered', () => {
    const [box] = site.els
    const parent = box.parentElement as HTMLElement
    site.open()
    hide(noItem, HIDE)
    box.remove()
    parent.append(box)
    site.open()
    expect(ids(site.options())).toEqual(['explicit.armour'])
    expect(lists()).toEqual([true, true])
  })

  it('says nothing for a list it could not swap, and nothing on stop', () => {
    site.components[0].props.options = { Explicit: [] }
    site.open()
    hide(noItem, HIDE)
    expect(errors()).toHaveLength(1)
    expect(lists()).toEqual([])
    site.components[0].props.options = statOptions()
    hide(noItem, HIDE)
    expect(lists()).toEqual([true])
    stop()
    expect(lists()).toEqual([true])
  })
})

describe('a list with more unknown stats than the data has spare', () => {
  let site: ReturnType<typeof mountSite>
  let original: Options
  /** Leaves two stats unknown: explicit.mana and explicit.armour. */
  const tooMany = (item = noItem) => hide(item, ['pseudo.life'], { spare: 1 })
  beforeEach(() => {
    site = mountSite()
    original = site.options()
    ask()
  })

  it('swaps with as many as are spare, and the unknown one stays listed', () => {
    site.open()
    hide(noItem, HIDE, { spare: 1 })
    expect(ids(site.options())).toEqual(['explicit.armour'])
    expect(said()).toEqual(['filtered'])
  })

  it('does not count a stat the data keeps', () => {
    site.open()
    hide(noItem, ['pseudo.life'], { keep: ['explicit.mana'], spare: 1 })
    expect(ids(site.options())).toEqual(['explicit.mana', 'explicit.armour'])
  })

  it('counts an id that is in two groups once', () => {
    site.components[0].props.options = [
      { label: 'Explicit', entries: [entry('explicit.new'), entry('explicit.mana')] },
      { label: 'Implicit', entries: [entry('explicit.new')] },
    ]
    site.open()
    hide(noItem, ['explicit.mana'], { spare: 1 })
    expect(ids(site.options())).toEqual(['explicit.new', 'explicit.new'])
  })

  it('leaves the list alone and says so once', () => {
    site.open()
    tooMany()
    tooMany()
    site.els[0].focus()
    site.input().focus()
    expect(site.options()).toBe(original)
    expect(posted.filter((m) => m.kind === 'stat-list')).toEqual([
      { source: TAP_SOURCE, kind: 'stat-list', filtered: false, behind: true },
    ])
    expect(errors()).toEqual([])
  })

  it('puts the full list back when an earlier one was swapped', () => {
    site.open()
    hide(noItem, HIDE)
    tooMany()
    expect(site.options()).toBe(original)
    expect(said()).toEqual(['filtered', 'behind'])
  })

  it('stops saying so when the box closes, and says it again when it opens', () => {
    site.open()
    tooMany()
    site.input().blur()
    expect(said()).toEqual(['behind', 'full'])
    site.open()
    expect(said()).toEqual(['behind', 'full', 'behind'])
  })

  it('stops saying so for a new item', () => {
    site.open()
    tooMany()
    site.change((p) => {
      p.filters = jewelFilters()
    })
    expect(said()).toEqual(['behind', 'full'])
    tooMany(jewel)
    expect(said()).toEqual(['behind', 'full', 'behind'])
  })

  it('stops saying so once the site has set its own new options', () => {
    site.open()
    tooMany()
    site.components[0].props.options = statOptions()
    site.change(() => {})
    expect(said()).toEqual(['behind', 'full'])
  })

  it('counts each box by its own list', () => {
    stop()
    document.body.innerHTML = ''
    stop = startStatBox(window)
    site = mountSite({}, { boxes: 2 })
    ask()
    site.components[1].props.options = [{ label: 'Explicit', entries: [entry('explicit.mana')] }]
    site.open(0)
    tooMany()
    site.open(1)
    expect(said()).toEqual(['behind', 'full', 'filtered'])
    site.open(0)
    expect(said()).toEqual(['behind', 'full', 'filtered', 'full', 'behind'])
  })

  it('tells again when the box was taken away and came back', () => {
    const [box] = site.els
    const parent = box.parentElement as HTMLElement
    site.open()
    tooMany()
    box.remove()
    parent.append(box)
    site.open()
    expect(said()).toEqual(['behind', 'behind'])
  })
})

/** Firefox runs the script again in the tabs that are open when the extension is updated, or turned off and on. */
describe('a second copy of the script in the page', () => {
  const slot = window as unknown as Record<string, unknown>
  let site: ReturnType<typeof mountSite>
  let original: Options
  let second: () => void
  beforeEach(() => {
    site = mountSite()
    original = site.options()
    ask()
    site.open()
    hide(noItem, HIDE)
    site.input().value = 'arm'
    second = () => {}
  })
  afterEach(() => second())

  it("puts the site's list back in the open box, and leaves the text and the focus", () => {
    expect(ids(site.options())).toEqual(['explicit.armour'])
    second = startStatBox(window)
    expect(site.options()).toBe(original)
    expect(site.input().value).toBe('arm')
    expect(document.activeElement).toBe(site.input())
  })

  it('is the only one that answers and watches the store', () => {
    second = startStatBox(window)
    expect(site.watchers.size).toBe(1)
    posted.length = 0
    ask()
    expect(items()).toEqual([noItem])
  })

  it('filters from the full list, and gives it back when the box closes, for this item and the next', () => {
    second = startStatBox(window)
    site.input().blur()
    site.open()
    hide(noItem, ['explicit.armour'])
    expect(ids(site.options())).toEqual(['pseudo.life', 'explicit.mana'])
    site.change((p) => {
      p.filters = jewelFilters()
    })
    expect(site.options()).toBe(original)
    hide(jewel, HIDE)
    expect(ids(site.options())).toEqual(['explicit.armour'])
    site.input().blur()
    expect(site.options()).toBe(original)
  })

  it('leaves nothing on the window once it has stopped, and an old stop does not remove the new one', () => {
    second = startStatBox(window)
    const kept = slot[STOP_KEY]
    expect(kept).toBeTypeOf('function')
    stop()
    expect(slot[STOP_KEY]).toBe(kept)
    second()
    expect(STOP_KEY in window).toBe(false)
  })

  it.each<[string, PropertyDescriptor]>([
    ['a text', { value: 'x', writable: true }],
    ['an object', { value: { call: 1 }, writable: true }],
    [
      'a function that throws',
      {
        value: () => {
          throw new Error('page')
        },
        writable: true,
      },
    ],
    [
      'a property that throws',
      {
        get() {
          throw new Error('page')
        },
        set() {
          throw new Error('page')
        },
      },
    ],
    ['a read-only value', { value: 1, writable: false }],
  ])('starts and stops when the page has %s under the key', (_, descriptor) => {
    stop()
    Object.defineProperty(window, STOP_KEY, { ...descriptor, configurable: true })
    try {
      posted.length = 0
      second = startStatBox(window)
      ask()
      expect(items().at(-1)).toEqual(noItem)
      expect(second).not.toThrow()
    } finally {
      delete slot[STOP_KEY]
    }
  })
})

it('filters whichever of two stat groups is open', () => {
  const site = mountSite({}, { boxes: 2 })
  const originals = [site.options(0), site.options(1)]
  ask()
  hide(noItem, HIDE)
  site.open(1)
  expect(site.options(0)).toBe(originals[0])
  expect(ids(site.options(1))).toEqual(['explicit.armour'])
  site.open(0)
  expect(ids(site.options(0))).toEqual(['explicit.armour'])
  expect(site.options(1)).toBe(originals[1])
})

it.each([
  'no root',
  'no store',
  'options is an object',
  'entries without ids',
])('leaves the page alone: %s', (shape) => {
  const site = mountSite({}, { store: shape !== 'no store' })
  if (shape === 'no root')
    for (const app of document.querySelectorAll('[data-v-app]')) app.removeAttribute('data-v-app')
  if (shape === 'options is an object') site.components[0].props.options = { Explicit: [] }
  if (shape === 'entries without ids') site.components[0].props.options = [{ label: 'x', entries: [{ text: 'x' }] }]
  const before = site.components[0].props.options
  const snapshot = structuredClone(before)
  ask()
  hide(noItem, HIDE)
  for (let i = 0; i < 2; i++) {
    site.open()
    site.input().blur()
  }
  expect(site.components[0].props.options).toBe(before)
  expect(before).toEqual(snapshot)
  expect(errors()).toEqual([
    {
      source: TAP_SOURCE,
      kind: 'stat-box-error',
      reason: expect.any(String),
    },
  ])
})
