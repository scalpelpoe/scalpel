// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Enhancer } from '../content/enhancers'
import { fixtureRows, listing, makeCtx } from '../content/test-helpers'
import { createOneLine } from './one-line'

let oneLine: Enhancer
let row: HTMLElement
const state = () => row.getAttribute('data-st-one-line')
const hosts = () => row.querySelectorAll<HTMLElement>('[data-st-one-line-toggle]')
const button = () => hosts()[0].shadowRoot?.querySelector('button') as HTMLButtonElement
const click = (sel: string) =>
  row.querySelector(sel)?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))

beforeEach(() => {
  oneLine = createOneLine()
  row = fixtureRows('poe1', 1).rows[0]
  oneLine.apply(row, listing('a'), makeCtx()())
})
afterEach(() => {
  document.body.innerHTML = ''
})

describe('one-line listings', () => {
  it('starts closed, and a click on the line opens it', () => {
    expect(state()).toBe('closed')
    click('.price')
    expect(state()).toBe('open')
    expect(button().getAttribute('aria-expanded')).toBe('true')
  })

  it('an open listing closes from its name, not from its mods', () => {
    click('.price')
    click('.item-mod')
    expect(state()).toBe('open')
    click('.item-popup__header-line')
    expect(state()).toBe('closed')
  })

  it('the arrow toggles once per click', () => {
    button().click()
    expect(state()).toBe('open')
    button().click()
    expect(state()).toBe('closed')
  })

  it("leaves the site's own buttons, links and sort controls alone", () => {
    click('.refresh')
    click('.direct-btn')
    click('.character-name a')
    click('[data-field="price"]')
    click('[data-field="indexed"]')
    expect(state()).toBe('closed')
  })

  it('stays open when the same listing is applied again, closes for another one', () => {
    click('.price')
    oneLine.cleanup?.(row)
    oneLine.apply(row, listing('a'), makeCtx()())
    expect(state()).toBe('open')
    oneLine.apply(row, listing('b'), makeCtx()())
    expect(state()).toBe('closed')
    expect(hosts()).toHaveLength(1)
  })

  it('cleanup leaves the row as it was', () => {
    const before = fixtureRows('poe1', 1).rows[0].outerHTML
    oneLine.cleanup?.(row)
    expect(row.outerHTML).toBe(before)
    click('.price')
    expect(state()).toBeNull()
  })
})
