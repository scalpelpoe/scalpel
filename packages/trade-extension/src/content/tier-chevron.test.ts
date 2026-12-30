// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startStatField } from '../page/stat-field'
import { mountSite } from '../page/test-helpers'
import { startNumberFields } from './number-fields'
import { startTierChevrons, type TierChevrons } from './tier-chevron'

/** With the real page script, on the site's own page. */

const LIFE = 'explicit.stat_life'
const FIRE = 'explicit.stat_fire'
const NONE = 'pseudo.none'

let on: boolean
let tiered: Set<string>
let has: ReturnType<typeof vi.fn<(statId: string) => Promise<boolean>>>
let press: ReturnType<typeof vi.fn<(box: HTMLInputElement) => void>>
let site: ReturnType<typeof mountSite>
let chevrons: TierChevrons
let stopPage: () => void

const settle = () => vi.advanceTimersByTimeAsync(60)
const rows = () => site.groups[0].rows
const marked = () => [...document.querySelectorAll('[data-st-tiers]')]
const mouse = (type: string, box: Element, clientX: number, init: MouseEventInit = {}) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, ...init })
  box.dispatchEvent(event)
  return event
}

beforeEach(async () => {
  vi.useFakeTimers()
  on = true
  tiered = new Set([LIFE, FIRE])
  has = vi.fn(async (statId) => tiered.has(statId))
  press = vi.fn()
  stopPage = startStatField(window)
  site = mountSite(
    {},
    {
      stats: [
        { type: 'and', ids: [LIFE, NONE] },
        { type: 'weight', ids: [FIRE] },
      ],
    },
  )
  chevrons = startTierChevrons(window, { on: () => on, has, press })
  await settle()
})
afterEach(() => {
  chevrons.stop()
  stopPage()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the chevron', () => {
  it('is in min and max of the stats with tiers, and in no other box', () => {
    const [life] = site.groups[0].rows
    const [fire] = site.groups[1].rows
    expect(marked()).toEqual([life.min, life.max, fire.min, fire.max])
  })

  it('comes and goes with the item', async () => {
    tiered = new Set([NONE])
    site.change((p) => {
      p.type = 'Ruby Ring'
    })
    await settle()
    expect(marked()).toEqual([rows()[1].min, rows()[1].max])
    expect(has).toHaveBeenLastCalledWith(FIRE, { name: null, type: 'Ruby Ring', category: null, rarity: null })
  })

  it('comes to a row that the site adds or draws again', async () => {
    const { el, min, max } = rows()[0]
    const body = el.parentElement as Element
    el.remove()
    for (const box of [min, max]) box.removeAttribute('data-st-tiers')
    await settle()
    body.prepend(el)
    await settle()
    expect(marked()).toContain(min)
    expect(marked()).toContain(max)
  })

  it('stays while the form is looked at again, and a late reply for an earlier item changes nothing', async () => {
    let late: (has: boolean) => void = () => {}
    has.mockImplementation(() => new Promise((resolve) => (late = resolve)))
    site.change(() => {})
    await settle()
    expect(marked()).toHaveLength(4)
    const first = late
    has.mockImplementation(async () => true)
    site.change(() => {})
    await settle()
    expect(marked()).toHaveLength(6)
    first(false)
    await settle()
    expect(marked()).toHaveLength(6)
  })

  it('goes when the setting is turned off, and comes back with it', async () => {
    on = false
    chevrons.sync()
    expect(marked()).toEqual([])
    site.change(() => {})
    await settle()
    expect(marked()).toEqual([])
    on = true
    chevrons.sync()
    await settle()
    expect(marked()).toHaveLength(4)
  })

  it('goes for good on stop()', async () => {
    chevrons.stop()
    expect(marked()).toEqual([])
    site.change(() => {})
    await settle()
    expect(marked()).toEqual([])
  })

  it('goes when the page script gives no answer', async () => {
    stopPage()
    chevrons.sync()
    await settle()
    expect(marked()).toEqual([])
  })

  it('comes when the form is only there later', async () => {
    chevrons.stop()
    const page = site.root.parentElement as Element
    page.remove()
    chevrons = startTierChevrons(window, { on: () => on, has, press })
    await settle()
    document.body.append(page)
    await settle()
    expect(marked()).toHaveLength(4)
  })
})

describe('the mouse', () => {
  it('opens the list with a press on the chevron, and leaves the rest of the box alone', () => {
    const { min } = rows()[0]
    const siteSaw = vi.fn()
    site.root.addEventListener('mousedown', siteSaw)
    expect(mouse('mousedown', min, 5).defaultPrevented).toBe(true)
    expect(press).toHaveBeenCalledExactlyOnceWith(min)
    expect(siteSaw).not.toHaveBeenCalled()

    expect(mouse('mousedown', min, 30).defaultPrevented).toBe(false)
    mouse('mousedown', min, 5, { button: 2 })
    mouse('mousedown', rows()[1].min, 5)
    min.disabled = true
    mouse('mousedown', min, 5)
    expect(press).toHaveBeenCalledTimes(1)
    expect(siteSaw).toHaveBeenCalledTimes(4)
  })

  it('starts no drag to change the number', () => {
    const { min } = rows()[0]
    const numbers = startNumberFields(document, { wheel: () => false, scrub: () => true })
    mouse('mousedown', min, 5)
    mouse('mousemove', min, 60, { buttons: 1 })
    expect(min.value).toBe('')
    mouse('mouseup', min, 60)
    mouse('mousedown', min, 30)
    mouse('mousemove', min, 60, { buttons: 1 })
    expect(min.value).not.toBe('')
    numbers.stop()
  })

  it('lights the chevron up only while it is over it', () => {
    const { min } = rows()[0]
    const look = () => min.getAttribute('data-st-tiers')
    mouse('mouseover', min, 5)
    mouse('mousemove', min, 5)
    expect(look()).toBe('over')
    mouse('mousemove', min, 30)
    expect(look()).toBe('')
    mouse('mousemove', min, 5)
    mouse('mouseout', min, -5)
    expect(look()).toBe('')
  })
})
