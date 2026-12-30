// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import poe1 from '../../test/fixtures/poe1/fetch-response.json'
import poe2 from '../../test/fixtures/poe2/fetch-response.json'
import { featureHealth } from '../content/health'
import { fixtureRows, makeCtx } from '../content/test-helpers'
import { normalizeListing, type RawListing } from '../listings/normalize'
import { startSearchForm } from '../page/search-form'
import { mountForm, type SiteGroup } from '../page/test-helpers'
import { createAddMods } from './add-mods'

const LIFE = 'explicit.stat_3299347043'
const STR = 'explicit.stat_4080418644'
const MANA = 'explicit.stat_1050105434'
const KNOWN = {
  [LIFE]: { text: '+# to maximum Life' },
  [STR]: { text: '+# to Strength' },
  [MANA]: { text: '# to maximum Mana' },
}

const listings = { poe1: poe1.result, poe2: poe2.result } as unknown as Record<'poe1' | 'poe2', RawListing[]>
const line = (row: Element, statId: string) =>
  row.querySelector(`[data-field="stat.${statId}"]`)?.closest('.item-mod') as HTMLElement
const buttonsOf = (el: Element) => [
  ...(el.querySelector('[data-st-add-mod]')?.shadowRoot?.querySelectorAll('button') ?? []),
]
const labels = (el: Element) => buttonsOf(el).map((button) => button.textContent)
const buttonOf = (el: Element, label?: string) =>
  buttonsOf(el).find((button) => !label || button.textContent === label) as HTMLButtonElement
/** + or −, from the picture: only the + has an upright line. */
const signOf = (el: Element) => {
  const path = buttonOf(el)?.querySelector('path')?.getAttribute('d')
  return path ? (path.includes('v') ? '+' : '−') : ''
}
const look = (row: Element) => [...row.querySelectorAll('.item-mod')].map((el) => signOf(el)).join('|')
const point = (el: Element) => el.dispatchEvent(new Event('pointerover', { bubbles: true }))

let stop: () => void
const deps = { changed: vi.fn(), check: vi.fn() }

beforeEach(() => {
  stop = startSearchForm(window)
  vi.clearAllMocks()
})
afterEach(() => {
  stop()
  document.body.innerHTML = ''
  featureHealth.getState().clear('addMods')
})

/** Rows of saved listings, as the row observer decorates them. */
function decorate(stats: SiteGroup[], { game = 'poe1' as 'poe1' | 'poe2', count = 1 } = {}) {
  const form = mountForm(stats, KNOWN)
  const { rows } = fixtureRows(game, count)
  const enhancer = createAddMods(deps)
  const ctx = makeCtx()()
  const apply = () => {
    void enhancer.prepare?.(ctx)
    for (const [i, row] of rows.entries()) {
      const id = row.getAttribute('data-id')
      const raw = listings[game].find((r) => r.id === id) ?? listings[game][i]
      enhancer.apply(row, normalizeListing(raw), ctx)
    }
  }
  apply()
  return { ...form, rows, enhancer, ctx, apply }
}
const and = (...ids: string[]): SiteGroup => ({ type: 'and', filters: ids.map((id) => ({ id })) })

describe('add mods', () => {
  it('has nothing on a listing without the pointer', () => {
    const { rows } = decorate([and(LIFE)])
    expect(look(rows[0]).replaceAll('|', '')).toBe('')
  })

  it('has a - on a mod that the search has, right after its text', () => {
    const { rows } = decorate([and(LIFE)])
    point(line(rows[0], LIFE))
    expect(signOf(line(rows[0], LIFE))).toBe('−')
    expect(labels(line(rows[0], LIFE))).toEqual(['Remove'])
    expect(line(rows[0], LIFE).querySelector('[data-field]')?.nextElementSibling?.hasAttribute('data-st-add-mod')).toBe(
      true,
    )
  })

  it('shows the + on the line under the pointer only', () => {
    const { rows } = decorate([and()])
    point(line(rows[0], LIFE).querySelector('.s') as Element)
    expect(signOf(line(rows[0], LIFE))).toBe('+')
    point(line(rows[0], STR))
    expect(buttonOf(line(rows[0], LIFE))).toBeUndefined()
    expect(signOf(line(rows[0], STR))).toBe('+')
    expect(labels(line(rows[0], STR))).toEqual(['Add', 'Not'])
    rows[0].dispatchEvent(new Event('pointerleave'))
    expect(look(rows[0]).replaceAll('|', '')).toBe('')
  })

  it('has no + on a stat that the site does not know, or on a line without one', () => {
    const { rows } = decorate([and()])
    const unknown = line(rows[0], 'explicit.stat_2891184298')
    point(unknown)
    expect(buttonOf(unknown)).toBeUndefined()
    const bare = line(rows[0], LIFE)
    bare.querySelector('[data-field]')?.removeAttribute('data-field')
    point(bare)
    expect(buttonOf(bare)).toBeUndefined()
  })

  it('adds the mod with its min and turns into a -', () => {
    const { rows, stats } = decorate([and()])
    point(line(rows[0], LIFE))
    buttonOf(line(rows[0], LIFE)).click()
    expect(stats[0].filters).toEqual([{ id: LIFE, value: { min: 40 }, disabled: false }])
    expect(deps.changed.mock.calls).toEqual([[LIFE, 'out', 'in']])
    expect(signOf(line(rows[0], LIFE))).toBe('−')
  })

  it('adds up two mods of one line', () => {
    const { rows, stats } = decorate([and()], { game: 'poe2', count: 4 })
    const row = rows.find((r) => line(r, MANA)) as HTMLElement
    point(line(row, MANA))
    buttonOf(line(row, MANA)).click()
    expect(stats[0].filters[0].value).toEqual({ min: 56 })
  })

  it('keeps the button under the pointer when the row is made anew', () => {
    const { rows, apply, enhancer } = decorate([and()])
    point(line(rows[0], LIFE))
    buttonOf(line(rows[0], LIFE)).click()
    const hover = vi.spyOn(rows[0], 'matches').mockReturnValue(true)
    // The row observer cleans every row before it does the first one again.
    enhancer.cleanup?.(rows[0])
    apply()
    expect(look(rows[0]).replaceAll('|', '')).toBe('−')
    // The pointer left in between.
    enhancer.cleanup?.(rows[0])
    hover.mockReturnValue(false)
    apply()
    expect(look(rows[0]).replaceAll('|', '')).toBe('')
    point(line(rows[0], LIFE))
    rows[0].dispatchEvent(new Event('pointerleave'))
    apply()
    expect(look(rows[0]).replaceAll('|', '')).toBe('')
  })

  it('finds the mod when the site breaks its line', () => {
    const { rows, stats } = decorate([and()])
    const el = line(rows[0], LIFE)
    const field = el.querySelector('[data-field]') as HTMLElement
    field.innerHTML = field.innerHTML.replace(' to maximum', ' to<br>maximum')
    expect(field.textContent).toContain('tomaximum')
    point(el)
    buttonOf(el).click()
    expect(stats[0].filters[0].value).toEqual({ min: 40 })
  })

  it('takes the mod out again', () => {
    const { rows, stats } = decorate([and(LIFE, STR)])
    point(line(rows[0], LIFE))
    buttonOf(line(rows[0], LIFE)).click()
    expect(stats[0].filters.map((f) => f.id)).toEqual([STR])
    expect(deps.changed.mock.calls).toEqual([[LIFE, 'in', 'out']])
    expect(signOf(line(rows[0], LIFE))).toBe('+')
  })

  it('puts the mod in a Not group, and takes it out again', () => {
    const { rows, stats } = decorate([and(STR)])
    const el = line(rows[0], LIFE)
    point(el)
    buttonOf(el, 'Not').click()
    expect(stats[1]).toEqual({ type: 'not', filters: [{ id: LIFE, value: {}, disabled: false }] })
    expect(labels(el)).toEqual(['Remove'])
    buttonOf(el, 'Remove').click()
    expect(stats).toEqual([and(STR)])
    expect(labels(el)).toEqual(['Add', 'Not'])
    expect(deps.changed.mock.calls).toEqual([
      [LIFE, 'out', 'not'],
      [LIFE, 'not', 'out'],
    ])
  })

  it('takes a mod out of a Not group', () => {
    const { rows, stats } = decorate([and(), { type: 'not', filters: [{ id: LIFE }, { id: STR }] }])
    const el = line(rows[0], LIFE)
    point(el)
    buttonOf(el, 'Remove').click()
    expect(stats[1].filters.map((f) => f.id)).toEqual([STR])
    expect(labels(el)).toEqual(['Add', 'Not'])
  })

  it('keeps the click and the mousedown from the site', () => {
    const { rows } = decorate([and(LIFE)])
    point(line(rows[0], LIFE))
    const seen = vi.fn()
    for (const type of ['click', 'mousedown']) rows[0].addEventListener(type, seen)
    const host = line(rows[0], LIFE).querySelector('[data-st-add-mod]') as HTMLElement
    buttonOf(line(rows[0], LIFE)).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }))
    host.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    buttonOf(line(rows[0], LIFE)).click()
    expect(seen).not.toHaveBeenCalled()
  })

  it('follows the form, and tells the bar what it has', () => {
    const { rows, stats, apply } = decorate([and()])
    stats[0].filters.push({ id: STR })
    apply()
    point(line(rows[0], STR))
    expect(signOf(line(rows[0], STR))).toBe('−')
    expect(deps.check).toHaveBeenLastCalledWith({ on: [STR], not: [], known: false })
  })

  it('does nothing on a page that is not as expected', () => {
    const { rows, root, apply } = decorate([and(LIFE)])
    root.remove()
    apply()
    point(line(rows[0], STR))
    expect(look(rows[0]).replaceAll('|', '')).toBe('')
  })

  it('reports a change that the site did not take', () => {
    const { rows, site } = decorate([and(LIFE)])
    point(line(rows[0], LIFE))
    site.save = () => {
      throw new Error('site')
    }
    buttonOf(line(rows[0], LIFE)).click()
    expect(featureHealth.getState().failures).toHaveProperty('addMods')
    expect(deps.changed).not.toHaveBeenCalled()
  })

  describe('the affix name', () => {
    /** Points at a line that is 700px wide, with 100px of buttons. `text` is where its text ends. */
    const place = ({ text, name, tier = [0, 80] }: { text: number; name: number; tier?: [number, number] }) => {
      const { rows, enhancer } = decorate([and()])
      const el = line(rows[0], LIFE)
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this === el) return new DOMRect(0, 0, 700, 17)
        if (this.matches('[data-st-add-mod]')) return new DOMRect(600, 0, 100, 17)
        if (this.matches('.lc.r')) return new DOMRect(0, 0, name, 17)
        if (this.matches('.lc.l')) return new DOMRect(tier[0], 0, tier[1], 17)
        return new DOMRect(0, 0, text, 17)
      })
      point(el)
      const css = (prop: string) => el.style.getPropertyValue(`--st-mod-${prop}`)
      return { el, css, enhancer, row: rows[0], where: el.getAttribute('data-st-mod-name') }
    }
    afterEach(() => {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    })

    it('goes left of the buttons', () => {
      const { where, css } = place({ text: 450, name: 120 })
      expect([where, css('buttons'), css('name-right')]).toEqual(['beside', '100px', '100px'])
    })

    it('goes left of the tier when that is at the right', () => {
      const { where, css } = place({ text: 300, name: 120, tier: [510, 90] })
      expect([where, css('name-right')]).toEqual(['beside', '190px'])
    })

    it('scrolls when it is too long, and ends clear of the fade', () => {
      const { where, css } = place({ text: 450, name: 200 })
      expect([where, css('name-room'), css('name-scroll')]).toEqual(['scroll', '142px', '-78px'])
    })

    it('goes under the buttons when there is no room, or for a user who wants no motion', () => {
      expect(place({ text: 580, name: 120 }).where).toBe('under')
      vi.restoreAllMocks()
      vi.stubGlobal('matchMedia', () => ({ matches: true }))
      expect(place({ text: 450, name: 200 }).where).toBe('under')
    })

    it('is as the site had it after the pointer leaves, and after a cleanup', () => {
      const left = place({ text: 450, name: 200 })
      left.row.dispatchEvent(new Event('pointerleave'))
      vi.restoreAllMocks()
      const cleaned = place({ text: 450, name: 200 })
      cleaned.enhancer.cleanup?.(cleaned.row)
      for (const { el } of [left, cleaned]) {
        expect(el.hasAttribute('data-st-mod-name')).toBe(false)
        expect(el.hasAttribute('style')).toBe(false)
      }
    })
  })

  it('leaves nothing behind', () => {
    const { rows, enhancer } = decorate([and(LIFE)])
    point(line(rows[0], STR))
    enhancer.cleanup?.(rows[0])
    point(line(rows[0], STR))
    expect(rows[0].querySelector('[data-st-add-mod]')).toBeNull()
  })
})
