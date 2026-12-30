// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startSearchBar } from './search-bar'

const host = () => document.getElementById('st-search-bar')
const text = () => host()?.shadowRoot?.querySelector('[role=status]')?.textContent
let pressed: number

beforeEach(() => {
  pressed = 0
  document.body.innerHTML =
    '<button class="search-btn"></button><div class="results"><div class="resultset"></div></div>'
  document.querySelector('.search-btn')?.addEventListener('click', () => pressed++)
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the Search bar', () => {
  it('counts what was added and removed', () => {
    const bar = startSearchBar(document)
    expect(host()).toBeNull()
    bar.changed('a', 'out', 'in')
    expect(text()).toBe('1 mod added')
    bar.changed('b', 'out', 'in')
    bar.changed('c', 'in', 'out')
    expect(text()).toBe('2 mods added, 1 mod removed')
    expect(document.querySelectorAll('#st-search-bar')).toHaveLength(1)
  })

  it('goes away when the search is as it was', () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'out', 'in')
    bar.changed('a', 'in', 'out')
    expect(host()).toBeNull()
  })

  it('counts what is left out, from what the last search did', () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'in', 'not')
    bar.changed('b', 'in', 'not')
    bar.changed('c', 'out', 'in')
    expect(text()).toBe('1 mod added, 2 mods excluded')
    bar.changed('c', 'in', 'not')
    bar.changed('b', 'not', 'out')
    expect(text()).toBe('2 mods excluded, 1 mod removed')
    bar.changed('c', 'not', 'out')
    bar.searched({ on: ['b'], not: ['a'] })
    expect(text()).toBe('1 mod removed')
    bar.changed('b', 'out', 'in')
    expect(host()).toBeNull()
  })

  it('stops counting a change that was undone in the form', () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'out', 'in')
    bar.changed('b', 'in', 'out')
    bar.check({ on: ['a'], not: [] })
    expect(text()).toBe('1 mod added, 1 mod removed')
    bar.check({ on: ['b'], not: [] })
    expect(host()).toBeNull()
  })

  it("presses the site's Search button once, and goes away", () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'out', 'in')
    host()?.shadowRoot?.querySelector('button')?.click()
    expect(pressed).toBe(1)
    expect(host()).toBeNull()
  })

  it('keeps what was clicked while a search ran', () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'out', 'in')
    host()?.shadowRoot?.querySelector('button')?.click()
    bar.check({ on: ['a'], not: [] })
    expect(host()).toBeNull()
    bar.changed('b', 'out', 'in')
    expect(text()).toBe('2 mods added')
    bar.searched({ on: ['a'], not: [] })
    expect(text()).toBe('1 mod added')
    bar.searched(null)
    expect(host()).toBeNull()
  })

  it("hides while the site's Search button is in view", () => {
    let report: (entries: Array<{ isIntersecting: boolean }>) => void = () => {}
    const seen: Element[] = []
    const disconnect = vi.fn()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof report) {
          report = cb
        }
        observe(el: Element) {
          seen.push(el)
        }
        disconnect = disconnect
      },
    )
    const bar = startSearchBar(document)
    bar.changed('a', 'out', 'in')
    report([{ isIntersecting: true }])
    expect(host()?.hidden).toBe(true)
    report([{ isIntersecting: false }])
    expect(host()?.hidden).toBe(false)
    // The site can draw its button anew.
    document
      .querySelector('.search-btn')
      ?.replaceWith(Object.assign(document.createElement('button'), { className: 'search-btn' }))
    bar.changed('b', 'out', 'in')
    bar.changed('c', 'out', 'in')
    expect(seen).toHaveLength(2)
    expect(seen[1]).toBe(document.querySelector('.search-btn'))
    bar.clear()
    expect(disconnect).toHaveBeenCalled()
  })

  it("comes back when the site redraws its results, and doesn't show without a Search button", () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'out', 'in')
    host()?.remove()
    bar.changed('b', 'out', 'in')
    expect(text()).toBe('2 mods added')
    document.querySelector('.search-btn')?.remove()
    bar.changed('c', 'out', 'in')
    expect(host()).toBeNull()
  })

  it('removes the bar of a copy that an update ended', () => {
    startSearchBar(document).changed('a', 'out', 'in')
    startSearchBar(document)
    expect(host()).toBeNull()
  })
})
