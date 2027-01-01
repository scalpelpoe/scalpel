// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STAT_FIELDS_ASK_EVENT } from '../page/messages'
import { startStatField } from '../page/stat-field'
import { mountSite } from '../page/test-helpers'
import { type RollSliders, startRollSliders } from './roll-slider'

/** With the real page script, on the site's own page. Every track is 100px wide, so a pixel is a percent. */

const LIFE = 'explicit.stat_life'
const MANA = 'implicit.stat_mana'
const FIXED = 'explicit.stat_fixed'
const ROLLS = {
  // 70 at the left end, 122 at the right one
  [LIFE]: { min: 90, max: 100, decimals: 0 },
  [MANA]: { min: 10, max: 20, decimals: 0 },
}

let on: boolean
let request: ReturnType<typeof vi.fn<(m: unknown) => Promise<unknown>>>
let site: ReturnType<typeof mountSite>
let sliders: RollSliders
let stopPage: () => void

const settle = (ms = 60) => vi.advanceTimersByTimeAsync(ms)
const hosts = () => [...document.querySelectorAll('[data-st-roll-slider]')]
const rows = () => site.groups[0].rows
const part = (row: number, selector: string) =>
  rows()[row].el.querySelector('[data-st-roll-slider]')?.shadowRoot?.querySelector(selector) as HTMLElement
const handle = (row: number, bound: 'min' | 'max') => part(row, `.st-handle:nth-of-type(${bound === 'min' ? 3 : 4})`)
const at = (row = 0) => (['min', 'max'] as const).map((bound) => Number.parseFloat(handle(row, bound).style.left))
const values = (row = 0) => [rows()[row].min.value, rows()[row].max.value]
const mouse = (type: string, el: EventTarget, clientX: number, init: MouseEventInit = {}) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX, buttons: 1, ...init })
  el.dispatchEvent(event)
  return event
}
const drag = (el: HTMLElement, from: number, ...to: number[]) => {
  const down = mouse('mousedown', el, from)
  for (const x of to) mouse('mousemove', window, x)
  mouse('mouseup', window, to.at(-1) ?? from, { buttons: 0 })
  return down
}
const type = (box: HTMLInputElement, value: string) => {
  box.value = value
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 10))
  on = true
  request = vi.fn(async () => ({ status: 'rolls', rolls: ROLLS }))
  stopPage = startStatField(window)
  site = mountSite({ name: 'Headhunter', type: 'Leather Belt' }, { stats: [{ type: 'and', ids: [LIFE, MANA, FIXED] }] })
  sliders = startRollSliders(window, { on: () => on, game: () => 'poe1', request })
  await settle()
})
afterEach(() => {
  sliders.stop()
  stopPage()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('where it is', () => {
  it('is under each mod that rolls, and under no other', () => {
    expect(request).toHaveBeenCalledExactlyOnceWith({ type: 'uniqueRolls', game: 'poe1', name: 'Headhunter' })
    expect(rows().map(({ el }) => el.querySelectorAll('[data-st-roll-slider]').length)).toEqual([1, 1, 0])
    expect(rows().map(({ el }) => el.hasAttribute('data-st-rolls'))).toEqual([true, true, false])
  })

  it('is never the last part of a row, which the site draws in another way', () => {
    for (const host of hosts()) expect(host.nextElementSibling).not.toBeNull()
  })

  it('has orange ends on an explicit mod only, and says what they are', () => {
    const ends = (row: number) =>
      ['--under', '--over'].map((name) => part(row, '.st-track').style.getPropertyValue(name))
    expect([ends(0), ends(1)]).toEqual([
      ['20%', '80%'],
      ['0%', '100%'],
    ])
    expect(hosts().map((host) => (host as HTMLElement).title)).toEqual([
      'Rolls 90 to 100\nCorrupted: 70 to 122',
      'Rolls 10 to 20',
    ])
  })

  it('goes when the item is no unique, and is right for the next one', async () => {
    site.change((p) => {
      p.name = undefined
    })
    await settle()
    expect(hosts()).toEqual([])
    expect(document.querySelectorAll('[data-st-rolls]')).toHaveLength(0)
    request.mockImplementation(async () => ({ status: 'rolls', rolls: { [FIXED]: { min: -3, max: -1, decimals: 0 } } }))
    site.change((p) => {
      p.name = 'Mageblood'
    })
    await settle()
    expect(hosts()).toHaveLength(1)
    expect((hosts()[0] as HTMLElement).title).toMatch(/^Rolls -3 to -1/)
  })

  it('stays the same, and asks nothing again, while the form is looked at again', async () => {
    const before = hosts()
    rows()[0].el.parentElement?.append(document.createElement('div'))
    await settle()
    expect(hosts()).toEqual(before)
    expect(request).toHaveBeenCalledOnce()
    // Its own changes don't wake it up
    const ask = vi.fn()
    document.addEventListener(STAT_FIELDS_ASK_EVENT, ask)
    await settle(1000)
    expect(ask).not.toHaveBeenCalled()
  })

  it('follows a row that the site gives another stat', async () => {
    rows()[0].component.props.filter = { id: FIXED, mutable: true }
    rows()[2].component.props.filter = { id: LIFE, mutable: true }
    site.change(() => {})
    await settle()
    expect(rows().map(({ el }) => el.querySelectorAll('[data-st-roll-slider]').length)).toEqual([0, 1, 1])
    expect((hosts()[1] as HTMLElement).title).toMatch(/^Rolls 90 to 100/)
  })

  it('has none without a good answer, and asks again at the next change', async () => {
    for (const answer of [{ status: 'unavailable' }, null, { status: 'rolls', rolls: { [LIFE]: { min: 'a' } } }]) {
      request.mockImplementation(async () => answer)
      site.change((p) => {
        p.name = `Other ${JSON.stringify(answer)}`
      })
      await settle()
      expect(hosts()).toEqual([])
    }
    request.mockRejectedValue(new Error('no background'))
    site.change((p) => {
      p.name = 'Mageblood'
    })
    await settle()
    expect(hosts()).toEqual([])
    request.mockResolvedValue({ status: 'rolls', rolls: ROLLS })
    site.change(() => {})
    await settle()
    expect(hosts()).toHaveLength(2)
  })

  it('takes no late answer for an earlier unique', async () => {
    let late: (reply: unknown) => void = () => {}
    request.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    site.change((p) => {
      p.name = 'Slow'
    })
    await settle()
    site.change((p) => {
      p.name = undefined
    })
    await settle()
    late({ status: 'rolls', rolls: ROLLS })
    await settle()
    expect(hosts()).toEqual([])
  })

  it('goes with the setting and comes back with it, and goes for good on stop()', async () => {
    on = false
    sliders.sync()
    expect(hosts()).toEqual([])
    on = true
    sliders.sync()
    await settle()
    expect(hosts()).toHaveLength(2)
    sliders.stop()
    expect(hosts()).toEqual([])
    site.change(() => {})
    await settle()
    expect(hosts()).toEqual([])
  })
})

describe('the handles', () => {
  it('are at the ends while the boxes are empty', () => expect(at()).toEqual([0, 100]))

  it('follow what is typed', () => {
    type(rows()[0].min, '90')
    type(rows()[0].max, '95')
    expect(at()).toEqual([20, 50])
    type(rows()[0].min, '5')
    expect(at()).toEqual([0, 50])
  })

  it('have the color of the end that they are on', () => {
    const corrupted = () => (['min', 'max'] as const).map((bound) => handle(0, bound).hasAttribute('data-corrupted'))
    expect(corrupted()).toEqual([true, true])
    type(rows()[0].min, '90')
    type(rows()[0].max, '100')
    expect(corrupted()).toEqual([false, false])
    type(rows()[0].min, '89')
    type(rows()[0].max, '101')
    expect(corrupted()).toEqual([true, true])
    // An implicit has no such end
    expect(handle(1, 'min').hasAttribute('data-corrupted')).toBe(false)
  })

  it('follow a click that changes the boxes without typing', async () => {
    rows()[0].min.value = '95'
    document.body.click()
    await settle(150)
    expect(at()).toEqual([50, 100])
  })
})

/** The site's own way: a click on an option of its box, and then a new row. */
describe('picking a mod', () => {
  const select = () => document.querySelector('.multiselect.filter-select-mutate') as HTMLElement
  /** The site adds the row after the event. */
  const add = (id: string, numbers = ['', '']) => {
    const row = rows()[0]
    const el = row.el.cloneNode(true) as HTMLElement
    el.querySelector('[data-st-roll-slider]')?.remove()
    el.removeAttribute('data-st-rolls')
    const [min, max] = el.querySelectorAll<HTMLInputElement>('input.minmax')
    ;[min.value, max.value] = numbers
    const component = { props: { filter: { id, mutable: true }, index: 0 }, subTree: { el, children: [] } }
    row.el.after(el)
    rows().push({ el, component, min, max, weight: null })
    const tree = (
      site.root as unknown as { _vnode: { component: { subTree: { children: [null, { children: unknown[] }] } } } }
    )._vnode.component.subTree.children[1].children
    tree.push({ el, component })
    return { min, max }
  }
  const numbers = ({ min, max }: { min: HTMLInputElement; max: HTMLInputElement }) => [min.value, max.value]

  it('fills in the lowest roll and the highest over-roll', async () => {
    select().click()
    const row = add(LIFE)
    await settle()
    expect(numbers(row)).toEqual(['90', '122'])
    expect(at(3)).toEqual([20, 100])
    // Nothing else changes
    expect(values()).toEqual(['', ''])
  })

  it('does so after Enter too, and an implicit has no over-roll', async () => {
    select()
      .querySelector('input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    const row = add(MANA)
    await settle()
    expect(numbers(row)).toEqual(['10', '20'])
  })

  it('does it once: a box that is emptied later stays empty', async () => {
    select().click()
    const row = add(LIFE)
    await settle()
    type(row.min, '')
    type(row.max, '')
    site.change(() => {})
    await settle()
    expect(numbers(row)).toEqual(['', ''])
  })

  it('waits for the answer about the unique', async () => {
    let answer: (reply: unknown) => void = () => {}
    request.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    site.change((p) => {
      p.name = 'Mageblood'
    })
    await settle()
    select().click()
    const row = add(LIFE)
    await settle()
    expect(numbers(row)).toEqual(['', ''])
    answer({ status: 'rolls', rolls: ROLLS })
    await settle()
    expect(numbers(row)).toEqual(['90', '122'])
  })

  it('leaves a row that the user did not pick, one with a number, and one without a unique', async () => {
    const loaded = add(LIFE)
    await settle()
    expect(numbers(loaded)).toEqual(['', ''])
    select().click()
    const own = add(LIFE, ['95', ''])
    await settle()
    expect(numbers(own)).toEqual(['95', ''])
    site.change((p) => {
      p.name = undefined
    })
    await settle()
    select().click()
    const other = add(LIFE)
    await settle()
    site.change((p) => {
      p.name = 'Headhunter'
    })
    await settle()
    expect(numbers(other)).toEqual(['', ''])
  })
})

describe('dragging', () => {
  it('fills in a box as if it was typed', () => {
    const typed = vi.fn()
    rows()[0].min.addEventListener('input', typed)
    drag(handle(0, 'min'), 0, 20)
    expect(values()).toEqual(['90', ''])
    expect(typed).toHaveBeenCalledOnce()
    drag(handle(0, 'max'), 100, 60, 50)
    expect(values()).toEqual(['90', '95'])
    expect(at()).toEqual([20, 50])
  })

  it('goes to the lowest under-roll and the highest over-roll', () => {
    type(rows()[0].min, '95')
    drag(handle(0, 'min'), 50, -20)
    drag(handle(0, 'max'), 100, 50, 130)
    expect(values()).toEqual(['70', '122'])
  })

  it('goes by the way of the mouse when both are on one value', () => {
    for (const box of [rows()[0].min, rows()[0].max]) type(box, '95')
    drag(handle(0, 'max'), 50, 20)
    expect(values()).toEqual(['90', '95'])
    type(rows()[0].min, '95')
    drag(handle(0, 'max'), 50, 80)
    expect(values()).toEqual(['95', '100'])
  })

  it('stops at the other handle', () => {
    type(rows()[0].max, '95')
    drag(handle(0, 'min'), 0, 90)
    expect(values()).toEqual(['95', '95'])
  })

  it('keeps the grip: a press beside the middle of a handle moves nothing', () => {
    type(rows()[0].min, '95')
    drag(handle(0, 'min'), 46)
    expect(values()).toEqual(['95', ''])
    drag(handle(0, 'min'), 46, 76)
    expect(values()).toEqual(['100', ''])
  })

  it('brings the nearer handle to a press on the track', () => {
    drag(part(0, '.st-track'), 20)
    expect(values()).toEqual(['90', ''])
    drag(part(0, '.st-track'), 80)
    expect(values()).toEqual(['90', '100'])
  })

  it('ends when the button came up somewhere else', () => {
    mouse('mousedown', handle(0, 'min'), 0)
    mouse('mousemove', window, 20)
    mouse('mousemove', window, 50, { buttons: 0 })
    mouse('mousemove', window, 50)
    expect(values()).toEqual(['90', ''])
    expect(document.documentElement.hasAttribute('data-st-scrubbing')).toBe(false)
  })

  it('takes the left button only, and leaves the site no press or click', () => {
    const heard = vi.fn()
    for (const event of ['mousedown', 'click']) document.body.addEventListener(event, heard)
    mouse('mousedown', handle(0, 'min'), 0, { button: 2 })
    mouse('mousemove', window, 50)
    expect(values()).toEqual(['', ''])
    expect(drag(handle(0, 'min'), 0, 20).defaultPrevented).toBe(true)
    mouse('click', rows()[0].el, 15)
    expect(heard).not.toHaveBeenCalled()
  })

  it('lets a box that is being typed in finish first', () => {
    const { min, max } = rows()[0]
    max.focus()
    drag(handle(0, 'min'), 0, 20)
    expect(document.activeElement).not.toBe(max)
    expect(min.value).toBe('90')
  })

  it('does nothing on a stat that the site has locked', () => {
    for (const box of [rows()[0].min, rows()[0].max]) box.disabled = true
    drag(handle(0, 'min'), 0, 20)
    expect(values()).toEqual(['', ''])
  })

  it('ends when its row goes', async () => {
    mouse('mousedown', handle(0, 'min'), 0)
    on = false
    sliders.sync()
    mouse('mousemove', window, 50)
    expect(values()).toEqual(['', ''])
    expect(document.documentElement.hasAttribute('data-st-scrubbing')).toBe(false)
  })
})
