// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type NumberFields, startNumberFields } from './number-fields'

let on = { wheel: true, scrub: true }
let fields: NumberFields
let now = 0

/** Real markup, and `min`/`max` of one property. */
function load(game = 'poe1') {
  const html = readFileSync(join(process.cwd(), `packages/trade-extension/test/fixtures/${game}/results.html`), 'utf8')
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
}

function property(title: string) {
  const filter = [...document.querySelectorAll('.filter-property')].find(
    (f) => f.querySelector('.filter-title')?.textContent?.trim() === title,
  )
  const [min, max] = filter?.querySelectorAll('input.minmax') as unknown as HTMLInputElement[]
  return { min, max }
}

/** The fixtures' stat filters have no property class. */
function stat() {
  const [min, max] = document.querySelectorAll<HTMLInputElement>('.filter:not(.filter-property) input.minmax')
  min.value = max.value = ''
  return { min, max }
}

function wheel(el: Element, deltaY: number, init: WheelEventInit & { after?: number } = {}) {
  now += init.after ?? 1000
  el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ...init })
  Object.defineProperty(e, 'timeStamp', { value: now })
  el.dispatchEvent(e)
  return e.defaultPrevented
}

const mouse = (type: string, clientX: number, buttons = 1) =>
  new MouseEvent(type, { bubbles: true, cancelable: true, clientX, buttons })

function drag(el: Element, ...xs: number[]) {
  el.dispatchEvent(mouse('mousedown', 0))
  for (const x of xs) document.body.dispatchEvent(mouse('mousemove', x))
  document.body.dispatchEvent(mouse('mouseup', xs.at(-1) ?? 0, 0))
}

beforeEach(() => {
  on = { wheel: true, scrub: true }
  now = 0
  fields = startNumberFields(document, { wheel: () => on.wheel, scrub: () => on.scrub })
})
afterEach(() => {
  fields.stop()
  document.body.innerHTML = ''
})

describe('scroll wheel', () => {
  it.each(['poe1', 'poe2', 'poe2-legacy'])('steps a box on %s and tells the site', (game) => {
    load(game)
    const { min } = property('Item Level')
    const seen: string[] = []
    for (const type of ['input', 'change']) min.addEventListener(type, () => seen.push(`${type} ${min.value}`))
    expect(wheel(min, -100)).toBe(true)
    wheel(min, -100)
    wheel(min, 100)
    expect(seen).toEqual(['input 1', 'change 1', 'input 2', 'change 2', 'input 1', 'change 1'])
  })

  it('empties a box at zero, and only stat filters go below it', () => {
    load()
    const { min } = property('Item Level')
    min.value = '1'
    wheel(min, 100)
    expect(min.value).toBe('')
    wheel(min, 100)
    expect(min.value).toBe('')
    const s = stat()
    wheel(s.min, 100)
    expect(s.min.value).toBe('-1')
  })

  it('starts an empty max from its min, but not when it passes zero', () => {
    load()
    const { min, max } = stat()
    min.value = '70'
    wheel(max, -100)
    expect(max.value).toBe('71')
    min.value = '-50'
    max.value = '-1'
    wheel(max, -100)
    wheel(max, -100)
    expect(max.value).toBe('1')
  })

  it('steps decimals by 0.1 and keeps their precision', () => {
    load()
    const aps = property('Attacks per Second')
    aps.min.value = '1.45'
    wheel(aps.min, -100)
    expect(aps.min.value).toBe('1.55')
    wheel(aps.max, -100)
    expect(aps.max.value).toBe('1.65')
  })

  it("keeps to a box's own limits", () => {
    load()
    const red = document.querySelector('input.socket.str') as HTMLInputElement
    red.value = '6'
    wheel(red, -100)
    expect(red.value).toBe('6')
  })

  it('adds up small trackpad moves', () => {
    load()
    const { min } = property('Item Level')
    wheel(min, -10)
    wheel(min, -10, { after: 16 })
    expect(min.value).toBe('')
    wheel(min, -10, { after: 16 })
    expect(min.value).toBe('1')
  })

  it('lets a page scroll pass over a box', () => {
    load()
    const { min } = property('Item Level')
    wheel(document.body, 100)
    expect(wheel(min, 100, { after: 50 })).toBe(false)
    expect(wheel(min, -100, { after: 150 })).toBe(false)
    expect(min.value).toBe('')
    expect(wheel(min, -100, { after: 500 })).toBe(true)
    expect(min.value).toBe('1')
  })

  it('does nothing while off, on ctrl+wheel, on a disabled box, or after stop', () => {
    load()
    const { min } = property('Item Level')
    wheel(min, -100)
    expect(wheel(min, -100, { ctrlKey: true })).toBe(false)
    on.wheel = false
    expect(wheel(min, -100)).toBe(false)
    on.wheel = true
    min.disabled = true
    expect(wheel(min, -100)).toBe(false)
    min.disabled = false
    fields.stop()
    expect(wheel(min, -100)).toBe(false)
    expect(min.value).toBe('1')
  })
})

describe('scrubbing', () => {
  it("moves at ScrubInput's speed", () => {
    load()
    const { min } = property('Item Level')
    min.value = '50'
    drag(min, 30)
    expect(min.value).toBe('60')
    min.value = '200'
    drag(min, -30)
    expect(min.value).toBe('180')
  })

  it('uses 0.01 steps on decimal properties', () => {
    load()
    const { min } = property('Attacks per Second')
    min.value = '1.4'
    drag(min, 15)
    expect(min.value).toBe('1.5')
  })

  it('stops at zero and comes straight back', () => {
    load()
    const { min } = property('Item Level')
    min.value = '10'
    drag(min, -500, -440)
    expect(min.value).toBe('3')
  })

  it('a click types in the box, and a typed-in box keeps the normal mouse', () => {
    load()
    const { min } = property('Item Level')
    min.value = '200'
    drag(min, 2)
    expect(min.value).toBe('200')
    expect(document.activeElement).toBe(min)
    drag(min, 60)
    expect(min.value).toBe('200')
  })

  it('swallows only the click that ends a drag', async () => {
    load()
    const { min } = property('Item Level')
    let clicks = 0
    document.body.addEventListener('click', () => clicks++)
    drag(min, 60)
    document.body.click()
    expect(clicks).toBe(0)
    await new Promise((r) => setTimeout(r, 0))
    document.body.click()
    expect(clicks).toBe(1)
    expect(document.activeElement).not.toBe(min)
  })

  it('ends when the button came up outside the window', () => {
    load()
    const { min } = property('Item Level')
    min.value = '50'
    min.dispatchEvent(mouse('mousedown', 0))
    document.body.dispatchEvent(mouse('mousemove', 30))
    document.body.dispatchEvent(mouse('mousemove', 90, 0))
    document.body.dispatchEvent(mouse('mousemove', 90))
    expect(min.value).toBe('60')
    expect(document.documentElement.hasAttribute('data-st-scrubbing')).toBe(false)
  })

  it('does nothing while off, and marks the page only while on', () => {
    load()
    const { min } = property('Item Level')
    expect(document.documentElement.hasAttribute('data-st-scrub')).toBe(true)
    on.scrub = false
    fields.sync()
    expect(document.documentElement.hasAttribute('data-st-scrub')).toBe(false)
    drag(min, 60)
    expect(min.value).toBe('')
  })
})
