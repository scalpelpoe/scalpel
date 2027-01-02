// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StatTiersRequest } from '../background/mod-tiers'
import type { ItemRef } from '../mod-pools/resolve'
import type { StatTiersReply, Tier, TierGroup } from '../mod-tiers/resolve'
import { STAT_FIELD_EVENT } from '../page/messages'
import { startStatField } from '../page/stat-field'
import { mountSite } from '../page/test-helpers'
import type { Game } from '../site/location'
import { tick } from './test-helpers'
import { startTierEntry } from './tier-entry'
import { createTierList, type TierList } from './tier-list'

/** The content script on the site's own page. The page script is made by hand, except at the end. */

const tier = (n: number, min: number, max: number): Tier => ({ tier: n, name: `N${n}`, ilvl: 1, min, max, text: '' })
const group = (label: string | null, ...tiers: Tier[]): TierGroup => ({
  label,
  sections: [{ affix: 'prefix', with: null, source: null, tiers }],
})
const tiers = (...groups: TierGroup[]): StatTiersReply => ({ status: 'tiers', groups })

const FIRE = 'explicit.stat_fire'
const BLEED = 'explicit.stat_bleed'
const LIFE = 'explicit.stat_life'
const OTHER = 'explicit.stat_other'
const REPLIES: Record<string, unknown> = {
  [FIRE]: tiers(group(null, tier(1, 32, 38.5), tier(2, 26.5, 30), tier(3, 20, 25))),
  // Lower is better.
  [BLEED]: tiers(group(null, tier(1, -55, -51), tier(2, -50, -46))),
  [LIFE]: tiers(
    group('Ring', tier(1, 120, 139), tier(2, 100, 119)),
    group('Body Armour', tier(1, 225, 250), tier(2, 200, 224)),
  ),
  [OTHER]: tiers(group(null, tier(1, 5, 6))),
}

const ring: ItemRef = { name: null, type: 'Ruby Ring', category: null, rarity: null }
const amulet: ItemRef = { ...ring, type: 'Jade Amulet' }

let on: boolean
let game: Game | null
let request: ReturnType<typeof vi.fn<(m: StatTiersRequest) => Promise<unknown>>>
let site: ReturnType<typeof mountSite>
let list: TierList
let entry: ReturnType<typeof startTierEntry>
/** Every key event that got past us. */
let pageSaw: string[]
/** Every `input` and `change` of a box. */
let changes: string[]

const rows = () => site.groups[0].rows
const host = () => document.getElementById('st-tier-list')
const inList = (selector: string) => [...(host()?.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? [])]
const note = () => inList('.st-note')[0]?.textContent
const typed = () => inList('.st-typed')[0]?.textContent
const selected = () => inList('[aria-selected="true"]')[0]?.querySelector('span')?.textContent
const options = () => inList('[role="option"]').length

const at = (box: Element) => [...document.querySelectorAll('input.minmax')].indexOf(box)
const send = (detail: unknown) => document.dispatchEvent(new CustomEvent(STAT_FIELD_EVENT, { detail }))
/** What the page script says of each box when it gets a `focusin`. */
let says: Map<EventTarget | null, Record<string, unknown>>
/** Every `focusin` that the page got. */
let focusins: EventTarget[]
const onFocusIn = (e: Event) => {
  focusins.push(e.target as EventTarget)
  const said = says.get(e.target)
  if (said) send(JSON.stringify({ at: at(e.target as Element), item: ring, ...said }))
}
/** The box gets the focus, and its row has this stat. */
const focus = async (box: HTMLInputElement, statId = FIRE, item = ring) => {
  says.set(box, { statId, item })
  if (document.activeElement === box) box.dispatchEvent(new FocusEvent('focusin'))
  else box.focus()
  await tick()
}

/** One press of a key where the focus is, as the browser sends it. Returns whether the browser's default was left alone. */
const press = (key: string, init: KeyboardEventInit = {}) => {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key
  const all = { key, code, bubbles: true, cancelable: true, ...init }
  const el = document.activeElement as Element
  const left = el.dispatchEvent(new KeyboardEvent('keydown', all))
  el.dispatchEvent(new KeyboardEvent('keyup', all))
  return left
}
const type = (...keys: string[]) => {
  for (const key of keys) press(key)
}
/** Tab picks, then the browser moves the focus. */
const tab = async (to: HTMLInputElement, statId: string, item = ring) => {
  expect(press('Tab')).toBe(true)
  await focus(to, statId, item)
}

const onPageKey = (e: Event) => pageSaw.push(`${e.type} ${(e as KeyboardEvent).key}`)
const onChange = (e: Event) => changes.push(`${e.type} ${(e.target as HTMLInputElement).value}`)

beforeEach(() => {
  on = true
  game = 'poe2'
  pageSaw = []
  changes = []
  says = new Map()
  focusins = []
  document.addEventListener('focusin', onFocusIn, true)
  request = vi.fn(async (m) => REPLIES[m.statId])
  site = mountSite(
    {},
    {
      stats: [
        { type: 'and', ids: [FIRE, BLEED, LIFE] },
        { type: 'weight', ids: [FIRE] },
      ],
    },
  )
  for (const event of ['keydown', 'keyup']) site.root.addEventListener(event, onPageKey)
  for (const event of ['input', 'change']) site.root.addEventListener(event, onChange)
  list = createTierList(document, { onPick: (row) => entry.pick(row) })
  entry = startTierEntry(window, { on: () => on, game: () => game, request, list })
})
afterEach(() => {
  entry.stop()
  document.removeEventListener('focusin', onFocusIn, true)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('a pick', () => {
  it('says which numbers the boxes have from a tier', async () => {
    const onPick = vi.fn()
    entry.stop()
    entry = startTierEntry(window, { on: () => on, game: () => game, request, onPick, list })
    const { min, max } = rows()[0]
    await focus(min)
    type('t', '2', 'Enter')
    expect(onPick).toHaveBeenLastCalledWith('poe2', FIRE, { min: 26.5, max: undefined })
    await focus(max)
    type('t', '2', 'Enter')
    expect(onPick).toHaveBeenLastCalledWith('poe2', FIRE, { min: 26.5, max: 30 })
  })

  it('writes the low end in min and the high end in max, and keeps the keys from the page', async () => {
    const { min, max } = rows()[0]
    await focus(min)
    expect(request).toHaveBeenCalledExactlyOnceWith({ type: 'statTiers', game: 'poe2', statId: FIRE, item: ring })
    type('t', '2')
    expect(typed()).toBe('t2')
    expect(min.value).toBe('')
    expect(changes).toEqual([])
    type('Enter')
    expect(min.value).toBe('26.5')
    expect(changes).toEqual(['input 26.5', 'change 26.5'])
    expect(document.activeElement).toBe(min)
    expect(host()).toBeNull()

    await focus(max)
    type('T', '2', 'Enter')
    expect(max.value).toBe('30')
    expect(changes).toEqual(['input 26.5', 'change 26.5', 'input 30', 'change 30'])
    expect(pageSaw).toEqual([])
  })

  it('leaves the next Enter to the page, but not the repeats of a held one', async () => {
    await focus(rows()[0].min)
    type('t')
    const enter = (event: string, repeat = false) =>
      rows()[0].min.dispatchEvent(
        new KeyboardEvent(event, { key: 'Enter', code: 'Enter', repeat, bubbles: true, cancelable: true }),
      )
    expect(enter('keydown')).toBe(false)
    expect(enter('keydown', true)).toBe(false)
    enter('keyup')
    expect(pageSaw).toEqual([])
    expect(press('Enter')).toBe(true)
    expect(pageSaw).toEqual(['keydown Enter', 'keyup Enter'])
  })

  it('goes with a click, and leaves the focus in the box', async () => {
    await focus(rows()[0].max)
    type('t')
    inList('[role="option"]')[2].click()
    expect(rows()[0].max.value).toBe('25')
    expect(document.activeElement).toBe(rows()[0].max)
    expect(host()).toBeNull()
  })

  it('goes by the order of the boxes, as the site is translated', async () => {
    const { min, max } = rows()[0]
    min.placeholder = 'мин'
    max.placeholder = 'макс'
    await focus(max)
    type('t', '3', 'Enter')
    expect(max.value).toBe('25')
    await focus(min)
    type('t', '3', 'Enter')
    expect(min.value).toBe('20')
  })

  it('writes 0', async () => {
    request.mockResolvedValue(tiers(group(null, tier(1, 0, 6))))
    await focus(rows()[0].min, OTHER)
    type('t', 'Enter')
    expect(rows()[0].min.value).toBe('0')
  })

  it('goes with Tab, which moves on as always', async () => {
    const { min } = rows()[0]
    await focus(min)
    type('t', '3')
    expect(press('Tab')).toBe(true)
    expect(min.value).toBe('20')
    expect(host()).toBeNull()
  })

  it('moves with the arrows, and starts on the tier of the number in the box', async () => {
    const { min } = rows()[0]
    min.value = '27'
    await focus(min)
    type('t')
    expect(selected()).toBe('T2')
    expect(press('ArrowDown')).toBe(false)
    expect(selected()).toBe('T3')
    expect(press('ArrowUp')).toBe(false)
    type('ArrowUp', 'Enter')
    expect(min.value).toBe('32')
  })
})

describe('the pair', () => {
  const setBoth = async () => {
    const { min, max } = rows()[1]
    await focus(min, BLEED)
    type('t', '2')
    await tab(max, BLEED)
    expect(min.value).toBe('-50')
    type('t', '1')
    return { min, max }
  }

  it('covers both tiers when lower is better', async () => {
    const { min, max } = await setBoth()
    type('Enter')
    expect([min.value, max.value]).toEqual(['-55', '-46'])
    // The numbers that the pair was given still count as picked.
    await focus(min, BLEED)
    type('t', '2', 'Enter')
    expect([min.value, max.value]).toEqual(['-55', '-46'])
    type('t', '1', 'Enter')
    expect([min.value, max.value]).toEqual(['-55', '-51'])
  })

  it('leaves a first box alone that the player has changed by hand', async () => {
    const { min, max } = await setBoth()
    min.value = '-60'
    type('Enter')
    expect([min.value, max.value]).toEqual(['-60', '-51'])
  })

  it('leaves a box alone that no tier was picked for', async () => {
    const { min, max } = rows()[1]
    min.value = '-50'
    await focus(max, BLEED)
    type('t', '2', 'Enter')
    expect([min.value, max.value]).toEqual(['-50', '-46'])
  })
})

describe('the tiers next to a number in the other box', () => {
  const shown = () => inList('.st-number').map((el) => el.textContent)

  it('are those that reach min, in max', async () => {
    const { min, max } = rows()[0]
    min.value = '26.5'
    await focus(max)
    type('t')
    expect(shown()).toEqual(['T1', 'T2'])
    type('3')
    expect(note()).toBe('No T3 here')
    type('Escape')
    // A number inside a tier keeps that tier.
    min.value = '25'
    type('t')
    expect(shown()).toEqual(['T1', 'T2', 'T3'])
  })

  it('are those that start at max or lower, in min', async () => {
    const { min, max } = rows()[0]
    max.value = '30'
    await focus(min)
    type('t')
    expect(shown()).toEqual(['T2', 'T3'])
    expect(selected()).toBe('T2')
  })

  it('leave out item types without any', async () => {
    const { min, max } = rows()[2]
    min.value = '140'
    await focus(max, LIFE)
    type('t')
    expect(inList('.st-group').map((el) => el.textContent)).toEqual(['Body Armour'])
  })

  it('can be none', async () => {
    const { min, max } = rows()[0]
    min.value = '50'
    await focus(max)
    type('t')
    expect(note()).toBe('No tiers fit the other number')
  })

  it('are all of them when lower is better and the other number is of a tier: both get covered', async () => {
    const { min, max } = rows()[1]
    await focus(min, BLEED)
    type('t', '2', 'Enter')
    await focus(max, BLEED)
    type('t')
    expect(shown()).toEqual(['T1', 'T2'])
    type('Escape')
    min.value = '-49'
    type('t')
    expect(shown()).toEqual(['T2'])
  })
})

describe('straight on to the other box', () => {
  const mouse = (event: string, target: EventTarget) =>
    target.dispatchEvent(new MouseEvent(event, { bubbles: true, cancelable: true }))
  const picked = async () => {
    const { min, max } = rows()[0]
    await focus(min)
    type('t', '2', 'Enter')
    expect(host()).toBeNull()
    return { min, max }
  }

  it('keeps the list up, for both ways and for a click on a tier', async () => {
    const { min, max } = await picked()
    await focus(max)
    expect(options()).toBe(2)
    expect(selected()).toBeUndefined()
    expect(inList('.st-typed')[0].hidden).toBe(true)
    inList('[role="option"]')[0].click()
    expect(max.value).toBe('38.5')
    expect(host()).toBeNull()
    await focus(min)
    expect(options()).toBe(3)
  })

  it('does so after Tab, also from a list without a pick', async () => {
    const { min, max } = rows()[2]
    await focus(min, LIFE)
    type('t')
    await tab(max, LIFE)
    expect(options()).toBe(4)
    await tab(min, LIFE)
    expect(options()).toBe(4)
    expect(changes).toEqual([])
  })

  it('leaves the keyboard to the page until t or an arrow', async () => {
    const { min, max } = await picked()
    for (const key of ['3', 'Enter', 'Backspace']) {
      await focus(max)
      expect(host()).not.toBeNull()
      pageSaw = []
      expect(press(key)).toBe(true)
      expect(pageSaw).toEqual([`keydown ${key}`, `keyup ${key}`])
      expect(host()).toBeNull()
      expect(max.value).toBe('')
      await focus(min)
      type('t', '2', 'Enter')
    }
    await focus(max)
    expect(press('Escape')).toBe(false)
    expect(host()).toBeNull()

    pageSaw = []
    await focus(min)
    type('t', '2', 'Enter')
    await focus(max)
    type('t', '1')
    expect(typed()).toBe('t1')
    type('Enter')
    expect(max.value).toBe('38.5')
    expect(pageSaw).toEqual([])
  })

  it('starts on the highlighted tier with an arrow', async () => {
    const { max } = await picked()
    await focus(max)
    expect(press('ArrowDown')).toBe(false)
    expect(selected()).toBe('T1')
    type('ArrowDown', 'Enter')
    expect(max.value).toBe('30')
  })

  it('works when a press takes the focus away before the box gets it, as with drag to change', async () => {
    const { min, max } = await picked()
    mouse('mousedown', max)
    min.blur()
    mouse('mouseup', max)
    await focus(max)
    expect(host()).not.toBeNull()
  })

  it('opens nothing after a detour, a number typed by hand, or in another row', async () => {
    const { min, max } = await picked()
    mouse('mousedown', document.body)
    min.blur()
    mouse('mouseup', document.body)
    await focus(max)
    expect(host()).toBeNull()

    await focus(min)
    type('t', '2', 'Enter')
    min.value = '27'
    min.dispatchEvent(new Event('input', { bubbles: true }))
    await focus(max)
    expect(host()).toBeNull()

    await focus(min)
    type('t', '2', 'Enter')
    await focus(rows()[1].max, BLEED)
    expect(host()).toBeNull()
  })

  it('opens nothing when the row has another stat or nothing fits', async () => {
    const { min, max } = await picked()
    await focus(max, OTHER)
    expect(host()).toBeNull()
    await focus(min)
    type('t', '1', 'Enter')
    min.value = '50'
    await focus(max)
    expect(host()).toBeNull()
  })
})

describe('closing without a pick', () => {
  it.each(['Escape', 'Backspace'])('%s closes it and changes nothing', async (key) => {
    rows()[0].min.value = '7'
    await focus(rows()[0].min)
    type('t')
    expect(press(key)).toBe(false)
    expect(host()).toBeNull()
    expect(rows()[0].min.value).toBe('7')
    expect(changes).toEqual([])
    expect(pageSaw).toEqual([])
    expect(press(key)).toBe(true)
  })

  it('Backspace takes a digit away first, and its repeats stop at the end', async () => {
    await focus(rows()[0].min)
    type('t', '2')
    const hold = (repeat: boolean) =>
      rows()[0].min.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', repeat, bubbles: true, cancelable: true }),
      )
    hold(false)
    expect(typed()).toBe('t')
    expect(options()).toBe(3)
    hold(true)
    expect(host()).toBeNull()
    // It would go on in the number of the box.
    expect(hold(true)).toBe(false)
    expect(pageSaw).toEqual([])
  })

  it('leaving the box closes it', async () => {
    await focus(rows()[0].min)
    type('t', '2')
    rows()[0].min.blur()
    expect(host()).toBeNull()
    expect(changes).toEqual([])
  })

  it.each(['e', '-', '.', 't'])('%s closes it and goes to the page', async (key) => {
    await focus(rows()[0].min)
    type('t')
    expect(press(key)).toBe(true)
    expect(host()).toBeNull()
    expect(pageSaw).toEqual([`keydown ${key}`, `keyup ${key}`])
  })

  it('a shortcut closes it and works, and a modifier alone does nothing', async () => {
    await focus(rows()[0].min)
    type('t')
    press('Shift', { shiftKey: true })
    // A French keyboard has its digits on Shift.
    press('2', { shiftKey: true })
    expect(typed()).toBe('t2')
    press('Control', { ctrlKey: true })
    expect(host()).not.toBeNull()
    expect(press('a', { ctrlKey: true })).toBe(true)
    expect(host()).toBeNull()
  })

  it('closes when the number changes under it, or its box goes away', async () => {
    const { min } = rows()[0]
    await focus(min)
    type('t')
    min.value = '3'
    min.dispatchEvent(new Event('input', { bubbles: true }))
    expect(host()).toBeNull()

    type('t')
    expect(host()).not.toBeNull()
    min.remove()
    await tick()
    expect(host()).toBeNull()
  })

  it('closes on a new route and when the setting is turned off, but not for another setting or a scroll', async () => {
    await focus(rows()[0].min)
    type('t')
    entry.settingsChanged()
    document.dispatchEvent(new Event('scroll'))
    expect(host()).not.toBeNull()
    entry.routeChanged()
    expect(host()).toBeNull()
    // Same box, same search: a search has a route too.
    type('t')
    expect(host()).not.toBeNull()
    on = false
    entry.settingsChanged()
    expect(host()).toBeNull()
  })

  it('knows nothing of a box after the route went to the other game', async () => {
    await focus(rows()[0].min)
    game = 'poe1'
    entry.routeChanged()
    type('t')
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ game: 'poe1' }))
  })
})

describe('without a base', () => {
  it('picks nothing until an arrow is pressed, then the other box starts in the same list', async () => {
    const { min, max } = rows()[2]
    await focus(min, LIFE)
    type('t', '2')
    expect(selected()).toBeUndefined()
    expect(press('Enter')).toBe(false)
    expect(host()).not.toBeNull()
    expect(changes).toEqual([])
    type('ArrowDown', 'ArrowDown', 'Enter')
    expect(min.value).toBe('200')
    await focus(max, LIFE)
    type('t', '1', 'Enter')
    expect(max.value).toBe('250')
    expect(pageSaw).toEqual([])
  })

  it('Tab without a row picks nothing and goes to the page', async () => {
    await focus(rows()[2].min, LIFE)
    type('t', '2')
    expect(press('Tab')).toBe(true)
    rows()[2].min.blur()
    expect(host()).toBeNull()
    expect(changes).toEqual([])
    expect(pageSaw).toEqual(['keydown Tab', 'keyup Tab'])
  })

  it('a new item forgets the list and the picks', async () => {
    const { min, max } = rows()[2]
    await focus(min, LIFE)
    type('t', 'ArrowDown', 'Enter')
    expect(min.value).toBe('120')
    await focus(max, LIFE, amulet)
    type('t', '2')
    expect(selected()).toBeUndefined()

    const low = rows()[1]
    await focus(low.min, BLEED)
    type('t', '2', 'Enter')
    await focus(low.max, BLEED, amulet)
    type('t', '2', 'Enter')
    await focus(low.min, BLEED, amulet)
    type('t', '1', 'Enter')
    expect([low.min.value, low.max.value]).toEqual(['-55', '-46'])
  })
})

describe('a row that now has another stat', () => {
  it('has no list or picks from before', async () => {
    const { min, max } = rows()[2]
    await focus(min, LIFE)
    type('t', 'ArrowDown', 'Enter')
    // Else no tier of this stat fits the 120.
    min.value = ''
    await focus(max, BLEED)
    type('t', 'Enter')
    expect([min.value, max.value]).toEqual(['', '-51'])
    await focus(min, LIFE)
    type('t')
    expect(selected()).toBeUndefined()
  })

  it('closes its open list, and the next one has the tiers of the new stat', async () => {
    const { min } = rows()[0]
    await focus(min)
    type('t', '1')
    // Said again for the same stat, it stays.
    await focus(min)
    expect(typed()).toBe('t1')
    await focus(min, BLEED)
    expect(host()).toBeNull()
    type('t', '1', 'Enter')
    expect(min.value).toBe('-55')
  })
})

describe('the stat of the box', () => {
  it('is known at once: not one key gets to the page', async () => {
    const { min } = rows()[0]
    says.set(min, { statId: FIRE })
    min.focus()
    type('t', '1', 'Enter')
    expect(pageSaw).toEqual([])
    await tick()
    expect(typed()).toBe('t1')
    type('Enter')
    expect(min.value).toBe('32')
  })

  it('is asked for again on t, as the row can have got another one without a new focus', async () => {
    const { min } = rows()[0]
    await focus(min)
    type('t', '2', 'Enter')
    says.set(min, { statId: BLEED })
    entry.routeChanged()
    type('t', '1')
    await tick()
    type('Enter')
    expect(min.value).toBe('-55')
    expect(pageSaw).toEqual([])
  })

  it('is gone when the page script no longer answers: t is left alone', async () => {
    const { min } = rows()[0]
    await focus(min)
    says.clear()
    expect(press('t')).toBe(true)
    expect(host()).toBeNull()
  })

  it('is asked for only on a t, in a box that can be ours, with the setting on', async () => {
    const { min } = rows()[0]
    await focus(min)
    focusins = []
    type('5', 'a', 'Enter')
    press('t', { ctrlKey: true })
    expect(focusins).toEqual([])
    on = false
    type('t')
    expect(focusins).toEqual([])
    on = true
    type('t')
    expect(focusins).toEqual([min])
  })
})

describe('one item type with several lists', () => {
  it('t 2 Tab fills in the tier of the plain list', async () => {
    const [plain] = group('Body Armour', tier(1, 225, 250), tier(2, 200, 224)).sections
    const hybrid = { ...plain, with: '#% increased Armour', tiers: [tier(1, 30, 39), tier(2, 20, 29)] }
    request.mockResolvedValue(tiers({ label: 'Body Armour', sections: [plain, hybrid] }))
    const { min, max } = rows()[2]
    await focus(min, LIFE)
    type('t', '2')
    await tab(max, LIFE)
    type('t', '1', 'Enter')
    expect([min.value, max.value]).toEqual(['200', '250'])
  })
})

describe('before the reply', () => {
  let answer: (reply: unknown) => void
  beforeEach(() => {
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve
        }),
    )
  })

  it('says that it is loading and keeps what is typed, and opens when the reply comes', async () => {
    await focus(rows()[0].min)
    type('t')
    expect(note()).toBe('Loading tiers')
    type('3', '2', 'Backspace')
    expect(press('Enter')).toBe(false)
    expect(press('ArrowUp')).toBe(false)
    expect(note()).toBe('Loading tiers')
    const render = vi.spyOn(list, 'render')
    answer(REPLIES[FIRE])
    await tick()
    // All of it first, as that decides on which side of the row it opens.
    expect(render.mock.calls.map(([, content]) => content && 'view' in content && content.view.typed)).toEqual([
      't',
      't3',
    ])
    expect(note()).toBeUndefined()
    expect(typed()).toBe('t3')
    expect(selected()).toBe('T3')
    expect(pageSaw).toEqual([])
    expect(rows()[0].min.value).toBe('')
  })

  it.each(['Escape', 'Backspace'])('%s closes it for good', async (key) => {
    await focus(rows()[0].min)
    type('t', key)
    expect(host()).toBeNull()
    answer(REPLIES[FIRE])
    await tick()
    expect(host()).toBeNull()
    type('t')
    expect(options()).toBe(3)
  })

  it('opens nothing when the box lost the focus meanwhile, and asks once', async () => {
    const { min, max } = rows()[0]
    await focus(min)
    type('t')
    await focus(max)
    expect(host()).toBeNull()
    answer(REPLIES[FIRE])
    await tick()
    expect(host()).toBeNull()
    expect(request).toHaveBeenCalledOnce()
  })

  it('does nothing after stop()', async () => {
    await focus(rows()[0].min)
    type('t')
    entry.stop()
    expect(host()).toBeNull()
    answer(REPLIES[FIRE])
    await tick()
    expect(host()).toBeNull()
    expect(press('t')).toBe(true)
  })
})

describe('which key is t', () => {
  it.each<[string, KeyboardEventInit]>([
    ['Cyrillic', { key: 'е', code: 'KeyT' }],
    ['Hebrew', { key: 'א', code: 'KeyT' }],
    ['Dvorak', { key: 't', code: 'KeyK' }],
    ['caps', { key: 'T', code: 'KeyT', shiftKey: true }],
  ])('%s opens it', async (_, init) => {
    await focus(rows()[0].min)
    expect(press('t', init)).toBe(false)
    expect(options()).toBe(3)
  })

  it.each<[string, KeyboardEventInit]>([
    ['another letter in its place', { key: 'y', code: 'KeyT' }],
    ['a composition', { key: 'Process', code: 'KeyT' }],
    ['a running composition', { isComposing: true }],
    ['Ctrl', { ctrlKey: true }],
    ['Alt', { altKey: true }],
    ['Meta', { metaKey: true }],
  ])('not %s', async (_, init) => {
    await focus(rows()[0].min)
    expect(press('t', init)).toBe(true)
    expect(host()).toBeNull()
    expect(pageSaw).toHaveLength(2)
  })
})

describe('other boxes', () => {
  it('leaves item properties, the price, a group and a weight alone', async () => {
    const property = document.querySelector('.filter-property input.minmax')
    const price = [...document.querySelectorAll('.filter-property')]
      .find((el) => /price/i.test(el.querySelector('.filter-title')?.textContent ?? ''))
      ?.querySelector('input.minmax')
    const [, weighted] = site.groups
    const boxes = [property, price, ...weighted.header, weighted.rows[0].weight] as HTMLInputElement[]
    for (const box of boxes) {
      // Also when the page says that they are for a stat.
      await focus(box)
      expect(document.activeElement).toBe(box)
      expect(press('t')).toBe(true)
      expect(host()).toBeNull()
    }
    // Only the real ones.
    expect(focusins).toEqual(boxes)
    expect(request).not.toHaveBeenCalled()
  })

  it.each<[string, () => void]>([
    ['the setting is off', () => void (on = false)],
    ['the page is no trade page', () => void (game = null)],
  ])('does nothing while %s', async (_, change) => {
    change()
    await focus(rows()[0].min)
    expect(press('t')).toBe(true)
    expect(host()).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })
})

describe('messages from the page', () => {
  it.each<[string, Record<string, unknown>]>([
    ['of another box', { at: 0 }],
    ['without a place', { at: undefined }],
    ['with a place as text', { at: 'text' }],
    ['without a stat', { statId: undefined }],
    ['with a long stat', { statId: 'x'.repeat(129) }],
    ['without an item', { item: undefined }],
    ['with another item', { item: { ...ring, type: 5 } }],
  ])('drops one %s', async (_, change) => {
    const { min } = rows()[0]
    says.set(min, { statId: FIRE, ...change, ...(change.at === 'text' ? { at: String(at(min)) } : {}) })
    min.focus()
    await tick()
    expect(press('t')).toBe(true)
    expect(request).not.toHaveBeenCalled()
  })

  it.each<[string, unknown]>([
    ['no detail', undefined],
    ['an object', { at: 0, statId: FIRE, item: ring }],
    ['bad JSON', '{"at":'],
    ['null', 'null'],
    ['a number', '5'],
    ['a list', '[1]'],
  ])('drops one with %s, without an error', async (_, detail) => {
    const onError = vi.fn((e: Event) => e.preventDefault())
    window.addEventListener('error', onError)
    rows()[0].min.focus()
    send(detail)
    await tick()
    expect(press('t')).toBe(true)
    expect(request).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    window.removeEventListener('error', onError)
  })

  it('passes on only the known fields of an item', async () => {
    await focus(rows()[0].min, FIRE, { ...ring, extra: 1 } as ItemRef)
    expect(request.mock.calls[0][0].item).toEqual(ring)
  })
})

describe('without tiers', () => {
  const cases: [string, () => Promise<unknown>, string][] = [
    ['none', async () => ({ status: 'none' }), 'No tiers for this mod'],
    ['unique', async () => ({ status: 'unique' }), 'Uniques have no tiers'],
    ['unavailable', async () => ({ status: 'unavailable' }), "Couldn't load the tiers"],
    ['a rejected request', () => Promise.reject(new Error('gone')), "Couldn't load the tiers"],
    [
      'a dead background',
      () => {
        throw new Error('Extension context invalidated.')
      },
      "Couldn't load the tiers",
    ],
    ['no reply', async () => undefined, "Couldn't load the tiers"],
    ['a malformed reply', async () => ({ status: 'tiers', groups: [{ label: null }] }), "Couldn't load the tiers"],
    ['an empty reply', async () => ({ status: 'tiers', groups: [] }), "Couldn't load the tiers"],
    [
      'a reply with a bad number',
      async () => tiers(group(null, { ...tier(1, 1, 2), max: '2' as unknown as number })),
      "Couldn't load the tiers",
    ],
  ]
  it.each(
    cases,
  )('%s shows its note, and the next key closes it and does what it always does', async (_, reply, text) => {
    request.mockImplementation(reply)
    await focus(rows()[0].min)
    expect(press('t')).toBe(false)
    expect(note()).toBe(text)
    expect(pageSaw).toEqual([])
    expect(press('5')).toBe(true)
    expect(host()).toBeNull()
    expect(pageSaw).toEqual(['keydown 5', 'keyup 5'])
  })
})

describe('the replies', () => {
  it('are kept for the last 100 stats, items and games, except a failed one', async () => {
    const { min, max } = rows()[0]
    await focus(min)
    await focus(max)
    expect(request).toHaveBeenCalledTimes(1)
    await focus(min, FIRE, amulet)
    game = 'poe1'
    await focus(max)
    expect(request).toHaveBeenCalledTimes(3)

    // An unknown stat has a malformed reply here.
    for (const box of [min, max]) await focus(box, 'explicit.unknown')
    expect(request).toHaveBeenCalledTimes(5)

    request.mockImplementation(async () => REPLIES[OTHER])
    for (let i = 0; i < 100; i++) await focus(i % 2 ? min : max, `explicit.stat_${i}`)
    expect(request).toHaveBeenCalledTimes(105)
    await focus(min, 'explicit.stat_0')
    expect(request).toHaveBeenCalledTimes(105)
    await focus(max, FIRE)
    expect(request).toHaveBeenCalledTimes(106)
  })
})

describe('a press on the chevron', () => {
  /** The page script answers for the box from here on. */
  const has = (box: HTMLInputElement, statId = FIRE) => says.set(box, { statId, item: ring })
  const chevron = async (box: HTMLInputElement) => {
    entry.press(box)
    await tick()
  }

  it('gives the box the focus and opens its list, and a second press closes it', async () => {
    const { min } = rows()[0]
    has(min)
    await chevron(min)
    expect(document.activeElement).toBe(min)
    expect(options()).toBe(3)
    expect(selected()).toBeUndefined()
    await chevron(min)
    expect(host()).toBeNull()
    await chevron(min)
    expect(options()).toBe(3)
  })

  it('leaves the keyboard to the box, until t or an arrow', async () => {
    const { min } = rows()[0]
    has(min)
    await chevron(min)
    expect(press('5')).toBe(true)
    expect(host()).toBeNull()

    await chevron(min)
    type('ArrowDown', 'Enter')
    expect(min.value).toBe('32')

    await chevron(min)
    type('t', '3', 'Enter')
    expect(min.value).toBe('20')
  })

  it('goes on to the other box after a pick, by its chevron too', async () => {
    const { min, max } = rows()[0]
    has(min)
    has(max)
    await chevron(min)
    inList('[role="option"]')[1].click()
    expect(min.value).toBe('26.5')
    await chevron(max)
    expect(options()).toBe(2)
    inList('[role="option"]')[0].click()
    expect([min.value, max.value]).toEqual(['26.5', '38.5'])
  })

  it('says why when no tier fits the other number', async () => {
    const { min, max } = rows()[0]
    has(max)
    min.value = '99'
    await chevron(max)
    expect(note()).toBe('No tiers fit the other number')
    await chevron(max)
    expect(host()).toBeNull()
  })

  it('does nothing where the page script has no stat', async () => {
    const { min } = rows()[0]
    await chevron(min)
    expect(host()).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })
})

describe('has', () => {
  it('says whether a stat has tiers on the item, and asks once', async () => {
    expect(await entry.has(FIRE, ring)).toBe(true)
    expect(await entry.has(FIRE, { ...ring })).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
    expect(await entry.has('explicit.unknown', ring)).toBe(false)
    game = null
    expect(await entry.has(FIRE, ring)).toBe(false)
  })
})

it('works with the page script, also when the row got another stat under the focus', async () => {
  const stopPage = startStatField(window)
  const [{ min, component }] = rows()
  min.focus()
  await tick()
  type('t', '2', 'Enter')
  expect(min.value).toBe('26.5')

  // The browser's Back, for one: no box gets the focus.
  component.props.filter = { id: BLEED, mutable: true }
  type('t', '2')
  await tick()
  type('Enter')
  expect(min.value).toBe('-50')

  const [, weighted] = site.groups
  for (const box of [document.querySelector('.filter-property input.minmax'), weighted.header[0]]) {
    ;(box as HTMLInputElement).focus()
    expect(press('t')).toBe(true)
  }
  expect(host()).toBeNull()
  expect(pageSaw).toEqual(['keydown t', 'keyup t', 'keydown t', 'keyup t'])
  stopPage()
})
