// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tier, TierGroup, TierSection } from '../mod-tiers/resolve'
import { mountSite } from '../page/test-helpers'
import { createTierList, type TierList } from './tier-list'
import { createTierPicker, type TierPicker } from './tier-picker'

const tier = (n: number, over: Partial<Tier> = {}): Tier => ({
  tier: n,
  name: `Name ${n}`,
  ilvl: 60 + n,
  min: n,
  max: n,
  text: `${n}–${n + 9}`,
  ...over,
})
const section = (over: Partial<TierSection> = {}): TierSection => ({
  affix: 'prefix',
  with: null,
  source: null,
  tiers: [tier(1), tier(2)],
  ...over,
})

const onPick = vi.fn()
/** What the site's own handlers around the list get to see. */
const siteSaw = vi.fn()
let list: TierList
let row: HTMLElement
let min: HTMLInputElement
let max: HTMLInputElement

const host = () => document.getElementById('st-tier-list')
const all = (selector: string) => [...(host()?.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? [])]
const texts = (selector: string) => all(selector).map((el) => el.textContent)
const options = () => all('[role="option"]')
const selected = () => options().findIndex((el) => el.getAttribute('aria-selected') === 'true')

const show = (groups: TierGroup[], type: (p: TierPicker) => void = () => {}, box = min) => {
  const picker = createTierPicker(groups, { last: null, value: null })
  type(picker)
  list.render(box, { groups, view: picker.view() })
  return picker
}

beforeEach(() => {
  onPick.mockClear()
  siteSaw.mockClear()
  const [made] = mountSite({}, { stats: [{ type: 'and', ids: ['explicit.stat_1'] }] }).groups[0].rows
  ;({ el: row, min, max } = made)
  for (const type of ['mousedown', 'click']) row.addEventListener(type, siteSaw)
  list = createTierList(document, { onPick })
})
afterEach(() => {
  list.remove()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('has a header for each kind of mod of a base', () => {
  show([
    {
      label: null,
      sections: [
        section(),
        section({ with: '+# to maximum Life' }),
        section({ source: 'Shaper' }),
        section({ affix: 'suffix' }),
        section({ affix: 'suffix', source: 'Elder', with: '#% increased Armour' }),
      ],
    },
  ])
  expect(texts('.st-group')).toEqual([])
  expect(texts('.st-section')).toEqual([
    'Prefix',
    'Prefix with +# to maximum Life',
    'Shaper prefix',
    'Suffix',
    'Elder suffix with #% increased Armour',
  ])
  expect(options()).toHaveLength(10)
})

it('names each item type once, above its kinds of mods', () => {
  show([
    { label: 'Ring', sections: [section(), section({ affix: 'suffix' })] },
    { label: 'Boots', sections: [section()] },
  ])
  expect(texts('.st-group, .st-section')).toEqual(['Ring', 'Prefix', 'Suffix', 'Boots', 'Prefix'])
})

it('does not say a name again that is right above', () => {
  const hybrid = section({ with: '#% increased Armour' })
  show([
    { label: 'Ring', sections: [section()] },
    { label: 'Ring', sections: [hybrid] },
    { label: 'Boots', sections: [section()] },
    { label: 'Ring', sections: [section({ source: 'Shaper' })] },
  ])
  expect(texts('.st-group')).toEqual(['Ring', 'Boots', 'Ring'])
  expect(all('[role="group"]')[1].getAttribute('aria-label')).toBe('Ring: Prefix with #% increased Armour')
})

it('leaves out the headers of lists without a match', () => {
  const groups = [
    { label: 'Ring', sections: [section(), section({ affix: 'suffix', tiers: [tier(1)] })] },
    { label: 'Boots', sections: [section({ tiers: [tier(1)] })] },
  ]
  show(groups, (p) => p.digit('2'))
  expect(texts('.st-group, .st-section, [role="option"]')).toEqual(['Ring', 'Prefix', 'T2Name 2ilvl 622–11'])
})

it('cuts a long label off after two lines, with all of it in the tooltip', () => {
  const label = 'Amulet, Belt, Body Armour, Boots, Bow, Claw, Crossbow, Dagger, Flail, Focus, Gloves, Helmet, Mace'
  const other = '#% increased Rarity of Items found in your Maps'
  show([{ label, sections: [section({ with: other })] }])
  expect(all('.st-group')[0].title).toBe(label)
  expect(all('.st-section')[0].title).toBe(`Prefix with ${other}`)
  // vitest stubs ?inline CSS to ''; read the source.
  const css = readFileSync(join(process.cwd(), 'packages/trade-extension/src/content/tier-list.css'), 'utf8')
  expect(css).toMatch(/\.st-group,\s*\.st-section \{[^}]*-webkit-line-clamp: 2;/)
})

it('has a row per tier with its number, name, item level and text', () => {
  show([
    { label: null, sections: [section({ tiers: [tier(2, { name: 'Blasting', ilvl: 65, text: '20–24 · 33–36' })] })] },
  ])
  expect(all('.st-tier > *').map((el) => el.textContent)).toEqual(['T2', 'Blasting', 'ilvl 65', '20–24 · 33–36'])
})

it('is a listbox with the active row selected, and leaves the role of the input alone', () => {
  const groups = [{ label: null, sections: [section()] }]
  const picker = show(groups)
  expect(all('[role="listbox"]')).toHaveLength(1)
  expect(selected()).toBe(0)
  const before = options()
  picker.move(1)
  list.render(min, { groups, view: picker.view() })
  expect(selected()).toBe(1)
  // The same rows, so the list keeps its place.
  expect(options()).toEqual(before)
  expect(min.hasAttribute('role')).toBe(false)
})

it('selects nothing without an active row', () => {
  show([
    { label: 'Ring', sections: [section()] },
    { label: 'Boots', sections: [section()] },
  ])
  expect(selected()).toBe(-1)
})

it('scrolls the active row into view, and only the list', () => {
  // Rows of 26 px in a list that shows 100.
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return options().indexOf(this) * 26
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(26)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100)
  const groups = [{ label: null, sections: [section({ tiers: Array.from({ length: 12 }, (_, i) => tier(i + 1)) })] }]
  const picker = show(groups)
  const box = all('[role="listbox"]')[0]
  const move = (by: 1 | -1, times: number) => {
    for (let i = 0; i < times; i++) picker.move(by)
    list.render(min, { groups, view: picker.view() })
  }
  move(1, 9)
  expect(box.scrollTop).toBe(10 * 26 - 100)
  move(-1, 1)
  expect(box.scrollTop).toBe(10 * 26 - 100)
  move(-1, 6)
  expect(box.scrollTop).toBe(2 * 26)
})

it('shows what was typed over the box, which keeps its number', () => {
  min.value = '12'
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 100, 400, 30))
  vi.spyOn(max, 'getBoundingClientRect').mockReturnValue(new DOMRect(350, 104, 50, 22))
  show([{ label: null, sections: [section()] }], (p) => p.digit('2'), max)
  const [typed] = all('.st-typed')
  expect(typed.textContent).toBe('t2')
  expect(typed.style).toMatchObject({ left: '250px', top: '-26px', width: '50px', height: '22px' })
  expect(min.value).toBe('12')
})

it('is narrow, and ends where the boxes end', () => {
  const by = vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 100, 400, 30))
  vi.spyOn(min, 'getBoundingClientRect').mockReturnValue(new DOMRect(295, 104, 50, 22))
  vi.spyOn(max, 'getBoundingClientRect').mockReturnValue(new DOMRect(350, 104, 50, 22))
  show([{ label: null, sections: [section()] }])
  expect(host()?.style).toMatchObject({ left: '100px', top: '130px', width: '300px' })
  // A narrow window: not wider than the row, and not out of it.
  by.mockReturnValue(new DOMRect(200, 100, 220, 30))
  show([{ label: null, sections: [section()] }])
  expect(host()?.style).toMatchObject({ left: '200px', width: '220px' })
})

describe('the side it opens on', () => {
  const groups = [{ label: null, sections: [section({ tiers: Array.from({ length: 10 }, (_, i) => tier(i + 1)) })] }]
  /** The row, 30 px high, in a window of 768. A note is as high as a tier: 26. */
  const rowAt = (top: number) => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this === row) return new DOMRect(10, top, 400, 30)
      if (this === min) return new DOMRect(350, top + 4, 50, 22)
      return this === host() ? new DOMRect(0, 0, 400, 26 * (options().length || 1)) : new DOMRect()
    })
  }
  const top = () => Number.parseFloat(host()?.style.top ?? '')
  const typedTop = () => top() + Number.parseFloat(all('.st-typed')[0].style.top)

  it('is under the row where it fits', () => {
    rowAt(768 - 30 - 260)
    show(groups)
    expect(top()).toBe(768 - 260)
  })

  it('is above the row where it does not fit under it, and stays there with fewer tiers', () => {
    rowAt(700)
    const picker = show(groups)
    expect(top()).toBe(700 - 260)
    expect(typedTop()).toBe(704)
    picker.digit('1')
    list.render(min, { groups, view: picker.view() })
    expect(options()).toHaveLength(2)
    expect(top()).toBe(700 - 52)
    expect(typedTop()).toBe(704)
    picker.digit('9')
    list.render(min, { groups, view: picker.view() })
    expect(top()).toBe(700 - 26)
  })

  it('stays under the row where there is even less room above', () => {
    rowAt(200)
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(440)
    show(groups)
    expect(top()).toBe(230)
  })

  it('does not change while it is open, but a list decides anew after a note, and so does the next one', () => {
    rowAt(700)
    list.render(min, { note: 'Loading tiers' })
    expect(top()).toBe(730)
    const picker = show(groups)
    expect(top()).toBe(440)
    rowAt(100)
    list.render(min, { groups, view: picker.view() })
    expect(top()).toBe(100 - 260)
    list.remove()
    show(groups)
    expect(top()).toBe(130)
  })
})

it('says so when there is no such tier', () => {
  show([{ label: null, sections: [section()] }], (p) => p.digit('9'))
  expect(texts('.st-note')).toEqual(['No T9 here'])
  expect(options()).toHaveLength(0)
  expect(texts('.st-typed')).toEqual(['t9'])
})

it('shows a note alone, then a list in its place', () => {
  list.render(min, { note: 'Loading tiers' })
  expect(texts('.st-note')).toEqual(['Loading tiers'])
  expect(all('[role="listbox"], .st-typed')).toEqual([])
  show([{ label: null, sections: [section()] }])
  expect(texts('.st-note')).toEqual([])
  expect(options()).toHaveLength(2)
})

it('a press on it keeps the focus in the box, and the site sees none of it', () => {
  min.focus()
  show([{ label: null, sections: [section()] }])
  const press = (el: Element, type: string, button = 0) =>
    !el.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, cancelable: true, button }))
  for (const el of [options()[1].firstElementChild as Element, all('.st-section')[0], all('[role="listbox"]')[0]]) {
    expect(press(el, 'mousedown')).toBe(true)
  }
  press(all('.st-section')[0], 'click')
  press(options()[1], 'click', 2)
  expect(onPick).not.toHaveBeenCalled()
  press(options()[1].firstElementChild as Element, 'click')
  expect(onPick).toHaveBeenCalledExactlyOnceWith({ group: 0, section: 0, tier: tier(2) })
  expect(siteSaw).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(min)
})

it("leaves the last place in the row to the site's button, which has another width there", () => {
  const button = document.createElement('span')
  row.append(button)
  show([{ label: null, sections: [section()] }])
  expect(host()?.parentElement).toBe(row)
  expect(row.lastElementChild).toBe(button)
  expect(row.firstElementChild).not.toBe(host())
})

it('sits in the row of its box, once, and goes when it has nothing to show', () => {
  const groups = [{ label: null, sections: [section()] }]
  show(groups)
  show(groups, undefined, max)
  expect(document.querySelectorAll('#st-tier-list')).toHaveLength(1)
  expect(host()?.parentElement).toBe(row)
  list.render(max, null)
  expect(host()).toBeNull()
  // The site drew the row again without it.
  show(groups)
  host()?.remove()
  show(groups)
  expect(host()?.parentElement).toBe(row)
  list.remove()
  expect(host()).toBeNull()
})
