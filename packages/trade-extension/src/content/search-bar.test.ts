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
    bar.changed('a', 'added')
    expect(text()).toBe('1 mod added')
    bar.changed('b', 'added')
    bar.changed('c', 'removed')
    expect(text()).toBe('2 mods added, 1 mod removed')
    expect(document.querySelectorAll('#st-search-bar')).toHaveLength(1)
  })

  it('goes away when the search is as it was', () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'added')
    bar.changed('a', 'removed')
    expect(host()).toBeNull()
  })

  it('stops counting a change that was undone in the form', () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'added')
    bar.changed('b', 'removed')
    bar.check(new Set(['a']))
    expect(text()).toBe('1 mod added, 1 mod removed')
    bar.check(new Set(['b']))
    expect(host()).toBeNull()
  })

  it("presses the site's Search button once, and goes away", () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'added')
    host()?.shadowRoot?.querySelector('button')?.click()
    expect(pressed).toBe(1)
    expect(host()).toBeNull()
  })

  it('keeps what was clicked while a search ran', () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'added')
    host()?.shadowRoot?.querySelector('button')?.click()
    bar.check(new Set(['a']))
    expect(host()).toBeNull()
    bar.changed('b', 'added')
    expect(text()).toBe('2 mods added')
    bar.searched(new Set(['a']))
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
    bar.changed('a', 'added')
    report([{ isIntersecting: true }])
    expect(host()?.hidden).toBe(true)
    report([{ isIntersecting: false }])
    expect(host()?.hidden).toBe(false)
    // The site can draw its button anew.
    document
      .querySelector('.search-btn')
      ?.replaceWith(Object.assign(document.createElement('button'), { className: 'search-btn' }))
    bar.changed('b', 'added')
    bar.changed('c', 'added')
    expect(seen).toHaveLength(2)
    expect(seen[1]).toBe(document.querySelector('.search-btn'))
    bar.clear()
    expect(disconnect).toHaveBeenCalled()
  })

  it("comes back when the site redraws its results, and doesn't show without a Search button", () => {
    const bar = startSearchBar(document)
    bar.changed('a', 'added')
    host()?.remove()
    bar.changed('b', 'added')
    expect(text()).toBe('2 mods added')
    document.querySelector('.search-btn')?.remove()
    bar.changed('c', 'added')
    expect(host()).toBeNull()
  })

  it('removes the bar of a copy that an update ended', () => {
    startSearchBar(document).changed('a', 'added')
    startSearchBar(document)
    expect(host()).toBeNull()
  })
})
