// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startFuzzyStats } from './fuzzy-stats'

let on = true
let stop: () => void
/** What the site's own handler reads. */
let seen: string[]

/** An edit as the browser does it: beforeinput, the new value, then input. */
function edit(el: HTMLInputElement, value: string, init: InputEventInit = {}) {
  el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, ...init }))
  el.value = value
  el.dispatchEvent(new InputEvent('input', { bubbles: true, ...init }))
}

function load(game: string) {
  const html = readFileSync(join(process.cwd(), `packages/trade-extension/test/fixtures/${game}/results.html`), 'utf8')
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
  const input = (placeholder: string) =>
    document.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement
  const stat = input('+ Add Stat Filter')
  stat.addEventListener('input', () => seen.push(stat.value))
  return { stat, items: input('Search Items...'), group: input('+ Add Stat Group') }
}

beforeEach(() => {
  on = true
  seen = []
  stop = startFuzzyStats(document, () => on)
})
afterEach(() => {
  stop()
  document.body.innerHTML = ''
})

describe.each(['poe1', 'poe2', 'poe2-legacy'])('fuzzy stat search on %s', (game) => {
  it('adds the ~ before the site reads the text, once', () => {
    const { stat } = load(game)
    edit(stat, 'l')
    edit(stat, '~li')
    expect(seen).toEqual(['~l', '~li'])
    expect(stat.selectionStart).toBe(2 + 1)
  })

  it('leaves the other search boxes alone', () => {
    const { items, group } = load(game)
    for (const el of [items, group]) {
      edit(el, 'l')
      expect(el.value).toBe('l')
    }
  })
})

describe('fuzzy stat search', () => {
  it('does not double a typed ~', () => {
    const { stat } = load('poe1')
    edit(stat, '~')
    edit(stat, '~l')
    expect(seen).toEqual(['~', '~l'])
  })

  it('lets the user delete the ~ and clear the box', () => {
    const { stat } = load('poe1')
    edit(stat, 'life')
    stat.setSelectionRange(1, 1)
    edit(stat, 'life')
    edit(stat, 'lif')
    stat.setSelectionRange(0, 3)
    edit(stat, '')
    expect(seen).toEqual(['~life', 'life', 'lif', ''])
  })

  it('adds the ~ again when all of the text is replaced', () => {
    const { stat } = load('poe1')
    edit(stat, 'life')
    stat.setSelectionRange(0, stat.value.length)
    edit(stat, 'mana')
    expect(stat.value).toBe('~mana')
  })

  it('does nothing while off, while composing, or after stop', () => {
    const { stat } = load('poe1')
    on = false
    edit(stat, 'l')
    expect(stat.value).toBe('l')
    on = true
    stat.value = ''
    edit(stat, 'l', { isComposing: true })
    expect(stat.value).toBe('l')
    stat.value = ''
    stop()
    edit(stat, 'l')
    expect(stat.value).toBe('l')
  })
})
