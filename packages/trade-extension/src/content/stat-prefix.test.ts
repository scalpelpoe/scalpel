// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startStatPrefix } from './stat-prefix'

let on = true
let trade = true
let stop: () => void
/** The box each `onBacktick` call got. */
let ticks: HTMLInputElement[]
let onBacktick: (el: HTMLInputElement) => void
/** What the site's own handler reads. */
let seen: string[]

/** An edit as the browser does it: beforeinput, the new value (the caret at its end, or at `caret`), then input. */
function edit(el: HTMLInputElement, value: string, init: InputEventInit = {}, caret = value.length) {
  el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, ...init }))
  el.value = value
  el.setSelectionRange(caret, caret)
  el.dispatchEvent(new InputEvent('input', { bubbles: true, ...init }))
}

const composition = (el: HTMLInputElement, type: 'compositionstart' | 'compositionend') =>
  el.dispatchEvent(new CompositionEvent(type, { bubbles: true }))

/**
 * A whole composition that commits `value`. Chrome's last `input` comes before `compositionend`;
 * Firefox sends one more after it.
 */
function compose(el: HTMLInputElement, value: string, browser: 'chrome' | 'firefox') {
  composition(el, 'compositionstart')
  edit(el, value.slice(0, 1), { isComposing: true })
  if (value.length > 1) edit(el, value, { isComposing: true })
  composition(el, 'compositionend')
  if (browser === 'firefox') el.dispatchEvent(new InputEvent('input', { bubbles: true }))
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
  trade = true
  seen = []
  ticks = []
  onBacktick = (el) => ticks.push(el)
  stop = startStatPrefix(document, {
    fuzzy: () => on,
    backtick: () => trade,
    onBacktick: (el) => onBacktick(el),
  })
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

describe.each(['poe1', 'poe2', 'poe2-legacy'])('leading backtick on %s', (game) => {
  it('is removed before the site reads the text', () => {
    on = false
    const { stat } = load(game)
    edit(stat, '`')
    edit(stat, 'life')
    expect(seen).toEqual(['', 'life'])
    expect(ticks).toEqual([stat])
  })

  it('stays in the other search boxes', () => {
    const { items, group } = load(game)
    for (const el of [items, group]) {
      edit(el, '`')
      expect(el.value).toBe('`')
      el.value = ''
      compose(el, '`', 'chrome')
      expect(el.value).toBe('`')
    }
    expect(ticks).toEqual([])
  })
})

describe('leading backtick', () => {
  it.each([
    ['typed after a ~', ['~', '~`', '~life'], ['~', '~', '~life'], 1],
    ['pasted before ~life', ['`~life'], ['~life'], 1],
    ['typed twice', ['`', '`'], ['', ''], 2],
    ['pasted twice', ['``life'], ['life'], 1],
    ['typed after other text', ['li', 'li`'], ['li', 'li`'], 0],
  ])('%s', (_, edits, sees, calls) => {
    on = false
    const { stat } = load('poe1')
    for (const value of edits) edit(stat, value)
    expect(seen).toEqual(sees)
    expect(ticks).toHaveLength(calls)
  })

  it('leaves an empty box for the fuzzy ~', () => {
    const { stat } = load('poe1')
    edit(stat, '`')
    edit(stat, 'l')
    expect(seen).toEqual(['', '~l'])
    expect(ticks).toHaveLength(1)
  })

  it('goes before the ~ is added when pasted with text', () => {
    const { stat } = load('poe1')
    edit(stat, '`life')
    expect(seen).toEqual(['~life'])
    expect(stat.selectionStart).toBe(5)
  })

  it('keeps the caret in its place in the text', () => {
    const { stat } = load('poe1')
    stat.value = 'life'
    stat.setSelectionRange(0, 0)
    edit(stat, '`life', {}, 1)
    expect(stat.value).toBe('life')
    expect([stat.selectionStart, stat.selectionEnd]).toEqual([0, 0])
    stat.value = '~life'
    edit(stat, '~`life', {}, 4)
    expect(stat.value).toBe('~life')
    expect([stat.selectionStart, stat.selectionEnd]).toEqual([3, 3])
  })

  it('does not touch a box it has nothing to change in', () => {
    const { stat } = load('poe1')
    stat.value = 'li'
    const select = vi.spyOn(stat, 'setSelectionRange')
    edit(stat, 'li`', {}, 1)
    expect(select.mock.calls).toEqual([[1, 1]])
    expect(stat.selectionStart).toBe(1)
  })

  it('stays when the page is not a trade page, or after stop', () => {
    on = false
    trade = false
    const { stat } = load('poe1')
    edit(stat, '`')
    trade = true
    stop()
    stat.value = ''
    edit(stat, '`')
    compose(stat, '`', 'chrome')
    expect(seen).toEqual(['`', '`', '`'])
    expect(ticks).toEqual([])
  })

  it.each(['chrome', 'firefox'] as const)('waits for a composition to end (%s)', (browser) => {
    const { stat } = load('poe1')
    const bubbled: string[] = []
    const record = () => bubbled.push(stat.value)
    document.addEventListener('input', record)
    stat.addEventListener('input', (e) => {
      if ((e as InputEvent).isComposing) expect(stat.value).toBe('`')
    })
    compose(stat, '`', browser)
    document.removeEventListener('input', record)
    expect(seen.at(-1)).toBe('')
    expect(bubbled.at(-1)).toBe('')
    expect(ticks).toEqual([stat])
  })

  it.each(['chrome', 'firefox'] as const)('adds the ~ to text composed with it (%s)', (browser) => {
    const { stat } = load('poe1')
    compose(stat, '`l', browser)
    expect(seen.at(-1)).toBe('~l')
    expect(ticks).toHaveLength(1)
  })

  it.each(['chrome', 'firefox'] as const)('adds nothing to other composed text (%s)', (browser) => {
    const { stat } = load('poe1')
    compose(stat, 'ab', browser)
    expect(stat.value).toBe('ab')
  })

  it('gives the site its text when onBacktick throws', () => {
    onBacktick = () => {
      throw new Error('broken')
    }
    const { stat } = load('poe1')
    edit(stat, '`life')
    stat.value = ''
    compose(stat, '`', 'chrome')
    expect(seen).toEqual(['~life', '`', ''])
  })
})
