// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemModsView } from './item-mods'
import { createItemModsChip } from './item-mods-chip'

const onShowAll = vi.fn()
/** What the site's own handlers around our hosts get to see. */
const siteSaw = vi.fn()
let chip: ReturnType<typeof createItemModsChip>

const boxes = () => [...document.querySelectorAll<HTMLElement>('.multiselect')]
const wrapper = (i = 0) => boxes()[i].querySelector('.multiselect__content-wrapper') as HTMLElement
const input = () => boxes()[0].querySelector('input') as HTMLInputElement
const chipHost = () => document.getElementById('st-item-mods-chip')
const allHost = () => document.getElementById('st-item-mods-all')
const pill = () => chipHost()?.shadowRoot?.querySelector<HTMLElement>('.st-chip')
const text = () => pill()?.querySelector('span')?.textContent
const closeButton = () => pill()?.querySelector('button')
const allButton = () => allHost()?.shadowRoot?.querySelector('button')
const marked = () => boxes().map((box) => box.hasAttribute('data-st-item-mods'))

const show = (view: Partial<ItemModsView> = {}) =>
  chip.render({ open: boxes()[0], state: 'filtered', label: 'Jewel', rarity: null, asked: false, ...view })

/** Dispatches a mouse event and returns whether its default was prevented. */
const mouse = (el: Element | null | undefined, type: string, button = 0) =>
  !el?.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, cancelable: true, button }))

beforeEach(() => {
  onShowAll.mockClear()
  siteSaw.mockClear()
  const box = `<div class="multiselect filter-select-mutate" style="width: 100%;"><div class="multiselect__select"></div>
    <div class="multiselect__tags"><input class="multiselect__input"></div>
    <div class="multiselect__content-wrapper"><ul><li>life</li></ul></div></div>`
  document.body.innerHTML = box + box
  for (const el of boxes()) for (const type of ['mousedown', 'click']) el.addEventListener(type, siteSaw)
  chip = createItemModsChip(document, { onShowAll })
  input().focus()
})
afterEach(() => chip.remove())

describe('the text', () => {
  it.each<[ItemModsView['state'], string]>([
    ['no-item', 'Pick an item first'],
    ['unavailable', 'No mod data right now'],
  ])('%s says so, only when asked, with nothing to click', (state, expected) => {
    show({ state })
    expect(chipHost()).toBeNull()
    show({ state, asked: true })
    expect(text()).toBe(expected)
    expect(closeButton()).toBeNull()
    expect(allHost()).toBeNull()
    expect(marked()).toEqual([true, false])
  })

  it.each<[ItemModsView['state'], boolean, string]>([
    ['no-data', false, 'No mod data for Jewel'],
    ['no-data', true, 'No mod data for Jewel'],
    ['behind', false, 'Mod data is behind the new patch'],
    ['behind', true, 'Mod data is behind the new patch'],
  ])('%s always says so, with nothing to click (asked: %s)', (state, asked, expected) => {
    show({ state, asked })
    expect(text()).toBe(expected)
    expect(closeButton()).toBeNull()
    expect(allHost()).toBeNull()
    expect(marked()).toEqual([true, false])
  })

  it.each([false, true])('filtered always shows, with both ways out (asked: %s)', (asked) => {
    show({ asked })
    expect(text()).toBe('Jewel mods only')
    expect(pill()?.title).toBe('Jewel mods only')
    expect(closeButton()?.getAttribute('aria-label')).toBe('Show all mods')
    expect(allButton()?.textContent).toBe('Show all mods')
  })

  it.each([
    ['normal', 'Normal Jewel mods only'],
    ['magic', 'Magic Jewel mods only'],
    ['rare', 'Rare Jewel mods only'],
    ['nonunique', 'Non-unique Jewel mods only'],
    ['unique', 'Unique Jewel mods only'],
    ['uniquefoil', 'Unique Jewel mods only'],
    // From the page, so it can be anything
    ['constructor', 'Jewel mods only'],
    ['', 'Jewel mods only'],
  ])('filtered names the rarity %j when it knows it', (rarity, expected) => {
    show({ rarity })
    expect(text()).toBe(expected)
    expect(pill()?.title).toBe(expected)
  })

  it('off shows nothing, asked or not', () => {
    show({ state: 'off', label: '', asked: true })
    expect(chipHost()).toBeNull()
    expect(allHost()).toBeNull()
    expect(marked()).toEqual([false, false])
  })

  it('a label is text, never HTML', () => {
    show({ label: '<b>Jewel</b>' })
    expect(text()).toBe('<b>Jewel</b> mods only')
    expect(pill()?.querySelector('b')).toBeNull()
  })
})

describe('the place', () => {
  it('goes last in the box and last in its list', () => {
    show()
    expect(boxes()[0].lastElementChild).toBe(chipHost())
    expect(wrapper().lastElementChild).toBe(allHost())
    expect(marked()).toEqual([true, false])
  })

  it('keeps the same hosts when the view changes', () => {
    show()
    const hosts = [chipHost(), allHost()]
    show({ label: 'Ring', asked: true })
    expect([chipHost(), allHost()]).toEqual(hosts)
    expect(text()).toBe('Ring mods only')
    show({ state: 'no-data', asked: true })
    expect(chipHost()).toBe(hosts[0])
    expect(allHost()).toBeNull()
  })

  it('moves to another box', () => {
    show()
    show({ open: boxes()[1] })
    expect(boxes()[0].contains(chipHost())).toBe(false)
    expect(boxes()[1].lastElementChild).toBe(chipHost())
    expect(wrapper(1).lastElementChild).toBe(allHost())
    expect(marked()).toEqual([false, true])
  })

  it('goes back into a list that lost it', () => {
    show()
    const host = allHost()
    wrapper().replaceChildren(document.createElement('ul'))
    show({ asked: true })
    expect(wrapper().lastElementChild).toBe(host)
  })

  // The site positions neither box, so `right` counts from the row around it. Measured on the PoE2 site.
  it.each([
    ['the box that adds a stat: left of its arrow', 1702, '40px'],
    ['the box of a stat in the search: before min and max, which the arrow is behind', 1568, '134px'],
  ])('%s', (_, boxRight, right) => {
    const rect = (left: number, end: number) => () => new DOMRect(left, 341, end - left, 30)
    const [box] = boxes()
    box.getBoundingClientRect = rect(1046, boxRight)
    ;(box.querySelector('.multiselect__select') as HTMLElement).getBoundingClientRect = rect(1662, 1702)
    document.body.getBoundingClientRect = rect(1046, 1702)
    const offsetParent = vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body)
    show()
    expect(chipHost()?.style.right).toBe(right)
    offsetParent.mockRestore()
    Reflect.deleteProperty(document.body, 'getBoundingClientRect')
  })

  it('does without a list that is not there', () => {
    wrapper().remove()
    show()
    expect(text()).toBe('Jewel mods only')
    expect(allHost()).toBeNull()
  })

  it.each([
    ['closing the box', () => show({ open: null })],
    ['remove()', () => chip.remove()],
  ])('%s leaves the box as it was', (_, end) => {
    const before = document.body.innerHTML
    show()
    expect(document.body.innerHTML).not.toBe(before)
    end()
    expect(document.body.innerHTML).toBe(before)
  })
})

describe('the mouse', () => {
  it.each([
    ['the x', closeButton],
    ['"Show all mods"', allButton],
  ])('a click on %s shows all mods and keeps the box open', (_, button) => {
    show()
    expect(mouse(button(), 'mousedown')).toBe(true)
    mouse(button(), 'click')
    expect(onShowAll).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(input())
    expect(siteSaw).not.toHaveBeenCalled()
  })

  it('a click on the text of the chip only keeps the box open', () => {
    show()
    expect(mouse(pill(), 'mousedown')).toBe(true)
    mouse(pill(), 'click')
    expect(onShowAll).not.toHaveBeenCalled()
    expect(siteSaw).not.toHaveBeenCalled()
  })

  it('the right button does nothing', () => {
    show()
    for (const button of [closeButton(), allButton()])
      for (const type of ['mousedown', 'mouseup', 'auxclick', 'click', 'contextmenu']) mouse(button, type, 2)
    expect(onShowAll).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input())
  })

  it('Tab still leaves the box: the buttons are not in its way', () => {
    show()
    expect([closeButton()?.tabIndex, allButton()?.tabIndex]).toEqual([-1, -1])
  })
})
