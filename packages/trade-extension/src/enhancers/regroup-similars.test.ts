// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fixtureRows, listing, makeCtx, row } from '../content/test-helpers'
import type { Listing } from '../listings/types'
import { createRegroupSimilars, revealSimilar } from './regroup-similars'

const L = (id: string, account: string, name: string, amount = 5): Listing => ({
  ...listing(id),
  seller: { account, character: null },
  price: { amount, currency: 'chaos' },
  item: { ...listing(id).item, name, typeLine: 'Vaal Regalia' },
})
const hidden = (r: HTMLElement) => r.style.display === 'none'
const toggle = (r: HTMLElement) => r.querySelector<HTMLElement>('[data-st-regroup]')
const btn = (r: HTMLElement) => toggle(r)?.shadowRoot?.querySelector('button') as HTMLButtonElement

afterEach(() => {
  document.body.innerHTML = ''
})

describe('regroupSimilars', () => {
  it('collapses three identical consecutive rows into one plus toggle, and a fourth different row is untouched', () => {
    const { rows } = fixtureRows('poe1', 4)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    const ls = [L('a', 'x', 'Doom'), L('b', 'x', 'Doom'), L('c', 'x', 'Doom'), L('d', 'x', 'Other')]
    rows.forEach((r, i) => e.apply(r, ls[i], ctx))
    expect(hidden(rows[0])).toBe(false)
    expect(hidden(rows[1])).toBe(true)
    expect(hidden(rows[2])).toBe(true)
    expect(hidden(rows[3])).toBe(false)
    expect(btn(rows[0]).textContent).toBe('+2 similar')
    expect(toggle(rows[3])).toBeNull()
    expect(toggle(rows[1])).toBeNull()
  })

  it('the toggle expands and re-collapses the group', () => {
    const { rows } = fixtureRows('poe1', 3)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.forEach((r, i) => e.apply(r, L(`k${i}`, 'x', 'Doom'), ctx))
    btn(rows[0]).click()
    expect(rows.map(hidden)).toEqual([false, false, false])
    expect(btn(rows[0]).textContent).toBe('Hide similar')
    btn(rows[0]).click()
    expect(rows.map(hidden)).toEqual([false, true, true])
  })

  it('strips Superior, and splits on seller or price', () => {
    const { rows } = fixtureRows('poe1', 4)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    const ls = [L('a', 'x', 'Superior Doom'), L('b', 'x', 'Doom'), L('c', 'y', 'Doom'), L('d', 'y', 'Doom', 6)]
    rows.forEach((r, i) => e.apply(r, ls[i], ctx))
    expect(rows.map(hidden)).toEqual([false, true, false, false])
  })

  it('groups regardless of the order rows are applied in', () => {
    const { rows } = fixtureRows('poe1', 3)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    for (const i of [2, 0, 1]) e.apply(rows[i], L(`o${i}`, 'x', 'Doom'), ctx)
    expect(rows.map(hidden)).toEqual([false, true, true])
    expect(btn(rows[0]).textContent).toBe('+2 similar')
    expect(rows.filter((r) => toggle(r)).length).toBe(1)
  })

  it('survives the leader row being re-applied after a Vue swap', () => {
    const { rows } = fixtureRows('poe1', 3)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.forEach((r, i) => e.apply(r, L(`s${i}`, 'x', 'Doom'), ctx))
    e.cleanup?.(rows[0])
    // The rest is still one identical run, now led by row 1.
    expect(rows.map(hidden)).toEqual([false, false, true])
    e.apply(rows[0], L('s0b', 'x', 'Doom'), ctx)
    expect(rows.map(hidden)).toEqual([false, true, true])
    expect(btn(rows[0]).textContent).toBe('+2 similar')
  })

  it('cleaning up a member shrinks the group', () => {
    const { rows } = fixtureRows('poe1', 3)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.forEach((r, i) => e.apply(r, L(`m${i}`, 'x', 'Doom'), ctx))
    e.cleanup?.(rows[2])
    expect(hidden(rows[2])).toBe(false)
    expect(btn(rows[0]).textContent).toBe('+1 similar')
  })

  it('cleanup restores every row style and removes the toggle', () => {
    const { rows } = fixtureRows('poe1', 3)
    rows[1].setAttribute('style', 'color: red')
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.forEach((r, i) => e.apply(r, L(`c${i}`, 'x', 'Doom'), ctx))
    for (const r of rows) e.cleanup?.(r)
    expect(document.querySelectorAll('[data-st-regroup]')).toHaveLength(0)
    expect(rows[1].getAttribute('style')).toBe('color: red')
    expect(rows[2].hasAttribute('style')).toBe(false)
  })

  it('a middle row re-applied with a different key splits the group; nothing stays hidden', () => {
    const { rows } = fixtureRows('poe1', 4)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.forEach((r, i) => e.apply(r, L(`x${i}`, 'x', 'Doom'), ctx))
    expect(rows.map(hidden)).toEqual([false, true, true, true])
    e.cleanup?.(rows[1])
    e.apply(rows[1], L('x1b', 'x', 'Different'), ctx)
    expect(rows.map(hidden)).toEqual([false, false, false, true])
    expect(btn(rows[0])).toBeUndefined()
    expect(btn(rows[2]).textContent).toBe('+1 similar')
  })

  it('a live-inserted different row inside a group splits it', () => {
    const { rows, set } = fixtureRows('poe1', 4)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.slice(0, 3).forEach((r, i) => e.apply(r, L(`y${i}`, 'x', 'Doom'), ctx))
    const extra = rows[3]
    set.insertBefore(extra, rows[2])
    e.apply(extra, L('yz', 'x', 'Other'), ctx)
    expect([rows[0], rows[1], extra, rows[2]].map(hidden)).toEqual([false, true, false, false])
    expect(btn(rows[0]).textContent).toBe('+1 similar')
    expect(toggle(rows[2])).toBeNull()
  })

  it('rebuilds a toggle whose host was detached', () => {
    const { rows } = fixtureRows('poe1', 3)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.slice(0, 2).forEach((r, i) => e.apply(r, L(`d${i}`, 'x', 'Doom'), ctx))
    toggle(rows[0])?.remove()
    e.apply(rows[2], L('d2', 'x', 'Doom'), ctx)
    expect(document.querySelectorAll('[data-st-regroup]')).toHaveLength(1)
    expect(btn(rows[0]).isConnected).toBe(true)
    expect(btn(rows[0]).textContent).toBe('+2 similar')
  })

  it('does not group different items of one seller at the same price', () => {
    const { rows } = fixtureRows('poe1', 3)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    const a = L('a', 'x', 'Doom')
    const b = L('b', 'x', 'Doom')
    b.item.ilvl = 70
    const c = L('c', 'x', 'Doom')
    c.item.mods = [{ text: '+1 to Life', kind: 'explicit', statIds: [], affixName: null, tier: null }]
    ;[a, b, c].forEach((l, i) => e.apply(rows[i], l, ctx))
    expect(rows.map(hidden)).toEqual([false, false, false])
  })
})

describe('regroupSimilars painting cost', () => {
  it('100 identical rows applied one by one cost O(n) style and text writes, not O(n^2)', () => {
    const set = document.createElement('div')
    set.className = 'resultset'
    const rows = Array.from({ length: 100 }, (_, i) => set.appendChild(row(`r${i}`)))
    document.body.appendChild(set)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    let writes = 0
    const setProperty = CSSStyleDeclaration.prototype.setProperty
    const setAttribute = Element.prototype.setAttribute
    const removeAttribute = Element.prototype.removeAttribute
    const text = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent') as PropertyDescriptor
    vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty').mockImplementation(function (
      this: CSSStyleDeclaration,
      ...a
    ) {
      writes++
      return setProperty.apply(this, a)
    })
    vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, n, v) {
      if (n === 'style') writes++
      return setAttribute.call(this, n, v)
    })
    vi.spyOn(Element.prototype, 'removeAttribute').mockImplementation(function (this: Element, n) {
      if (n === 'style') writes++
      return removeAttribute.call(this, n)
    })
    Object.defineProperty(Node.prototype, 'textContent', {
      ...text,
      set(v) {
        if (this instanceof HTMLButtonElement) writes++
        text.set?.call(this, v)
      },
    })
    try {
      rows.forEach((r, i) => e.apply(r, L(`r${i}`, 'x', 'Doom'), ctx))
    } finally {
      vi.restoreAllMocks()
      Object.defineProperty(Node.prototype, 'textContent', text)
    }
    expect(rows.slice(1).every(hidden)).toBe(true)
    expect(btn(rows[0]).textContent).toBe('+99 similar')
    expect(writes).toBeLessThanOrEqual(3 * rows.length)
  })
})

describe('revealSimilar', () => {
  const group = () => {
    const { rows } = fixtureRows('poe1', 3)
    const e = createRegroupSimilars()
    const ctx = makeCtx()()
    rows.forEach((r, i) => e.apply(r, L(`v${i}`, 'x', 'Doom'), ctx))
    return { rows, e }
  }

  it('opens the group that hides the row, and its button follows', () => {
    const { rows } = group()
    revealSimilar(rows[2])
    expect(rows.map(hidden)).toEqual([false, false, false])
    expect(btn(rows[0]).textContent).toBe('Hide similar')
    expect(btn(rows[0]).getAttribute('aria-expanded')).toBe('true')
    btn(rows[0]).click()
    expect(rows.map(hidden)).toEqual([false, true, true])
  })

  it('does nothing for a row it did not hide', () => {
    const { rows } = group()
    revealSimilar(rows[0])
    expect(rows.map(hidden)).toEqual([false, true, true])
    const other = row('other')
    other.setAttribute('style', 'display: none')
    revealSimilar(other)
    expect(other.style.display).toBe('none')
  })

  it('does nothing for a row that left its group', () => {
    const { rows, e } = group()
    e.cleanup?.(rows[2])
    revealSimilar(rows[2])
    expect(rows.map(hidden)).toEqual([false, true, false])
    expect(btn(rows[0]).getAttribute('aria-expanded')).toBe('false')
  })
})
