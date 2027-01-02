// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STAT_OPTIONS_ASK_EVENT } from '../page/messages'
import { startStatField } from '../page/stat-field'
import { mountSite } from '../page/test-helpers'
import { type AffixChipsDeps, startAffixChips } from './affix-chips'
import type { StatFieldsWatch } from './stat-fields'

const AFFIXES = { life: 'p', speed: 's', rarity: 'ps', odd: 'x' }
const filters = { type_filters: { filters: { category: { option: 'accessory.ring' } } } }

let on: boolean
let request: ReturnType<typeof vi.fn<AffixChipsDeps['request']>>
let chips: StatFieldsWatch
let stopPage: () => void
let site: ReturnType<typeof mountSite>

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const ids = ['explicit.life', 'explicit.speed', 'pseudo.life', 'explicit.rarity', 'explicit.other']

/** What the site draws in front of a stat. */
const chip = (id: string) => {
  const kind = id.slice(0, id.indexOf('.'))
  return `<i class="mutate-type mutate-type-${kind}">${kind}</i>`
}
const attrs = (root: Element) =>
  [...root.querySelectorAll('.mutate-type')].map((el) => el.getAttribute('data-st-affix'))

/** The open list as the site draws it, which uses its rows again. Null is the title of a group. */
function showList(options: Array<string | null>) {
  const [box] = site.els
  let ul = box.querySelector('ul')
  if (!ul) box.append((ul = document.createElement('ul')))
  const rows = options.map((id) => `<li class="multiselect__element">${id ? chip(id) : 'Title'}</li>`)
  if (ul.children.length !== rows.length) ul.innerHTML = rows.join('')
  else
    [...ul.children].forEach((li, i) => {
      const old = li.querySelector('i')
      if (!old || !options[i]) return
      old.className = `mutate-type mutate-type-${(options[i] as string).split('.')[0]}`
      old.textContent = (options[i] as string).split('.')[0]
    })
  Object.assign(site.components[0], {
    proxy: { filteredOptions: options.map((id) => (id ? { id } : { $isLabel: true })) },
  })
}

beforeEach(() => {
  on = true
  request = vi.fn(async () => AFFIXES)
  site = mountSite({ filters }, { stats: [{ type: 'and', ids }] })
  for (const [i, { el }] of site.groups[0].rows.entries())
    el.insertAdjacentHTML('afterbegin', `<div class="filter-title">${chip(ids[i])}</div>`)
  stopPage = startStatField(window)
  chips = startAffixChips(window, { on: () => on, game: () => 'poe1', request })
})
afterEach(() => {
  chips.stop()
  stopPage()
  document.body.innerHTML = ''
})

describe('the filters', () => {
  it('say what their explicit mods are', async () => {
    await settle()
    expect(attrs(site.groups[0].el)).toEqual(['p', 's', null, 'ps', null])
    const item = { name: null, type: null, category: 'accessory.ring', rarity: null }
    expect(request).toHaveBeenCalledExactlyOnceWith({ type: 'affixes', game: 'poe1', item })
  })

  it('follow the item and the stat of a row', async () => {
    await settle()
    request.mockResolvedValue({ life: 's' })
    site.groups[0].rows[1].component.props.filter = { id: 'explicit.life', mutable: true }
    site.change((p) => {
      p.filters = {}
    })
    await settle()
    expect(attrs(site.groups[0].el)).toEqual(['s', 's', null, null, null])
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('ask again after a failed request', async () => {
    request.mockRejectedValueOnce(new Error('no background'))
    await settle()
    expect(attrs(site.groups[0].el)).toEqual([null, null, null, null, null])
    chips.sync()
    await settle()
    expect(attrs(site.groups[0].el)).toEqual(['p', 's', null, 'ps', null])
  })

  it('lose it when the setting goes off, and on stop', async () => {
    await settle()
    on = false
    chips.sync()
    expect(document.querySelector('[data-st-affix]')).toBeNull()
    on = true
    chips.sync()
    await settle()
    expect(document.querySelector('[data-st-affix]')).not.toBeNull()
    chips.stop()
    expect(document.querySelector('[data-st-affix]')).toBeNull()
  })
})

describe('the open list', () => {
  it('says it too, and changes with what is typed', async () => {
    showList([null, 'explicit.life', 'pseudo.life', 'explicit.odd'])
    site.open()
    await settle()
    expect(attrs(site.els[0])).toEqual(['p', null, null])
    showList([null, 'explicit.speed', 'explicit.life', 'implicit.life'])
    await tick()
    expect(attrs(site.els[0])).toEqual(['s', 'p', null])
  })

  it('is left alone when its rows are not those that the site says', async () => {
    showList([null, 'explicit.life'])
    site.open()
    await settle()
    site.els[0].querySelector('ul')?.insertAdjacentHTML('beforeend', '<li class="multiselect__element"></li>')
    await tick()
    expect(attrs(site.els[0])).toEqual([null])
  })

  // The site drops the focus while the window loses it, and then the browser sends no `focusout`.
  it('is no longer watched when the user goes to another window', async () => {
    showList(['explicit.life'])
    site.open()
    await settle()
    const asked = vi.fn()
    document.addEventListener(STAT_OPTIONS_ASK_EVENT, asked)
    showList(['explicit.speed'])
    await tick()
    expect(asked).toHaveBeenCalledOnce()
    site.input().dispatchEvent(new FocusEvent('blur'))
    showList(['explicit.life'])
    await tick()
    expect(asked).toHaveBeenCalledOnce()
    document.removeEventListener(STAT_OPTIONS_ASK_EVENT, asked)
  })

  it('has none while the setting is off', async () => {
    on = false
    chips.sync()
    showList(['explicit.life'])
    site.open()
    await settle()
    expect(attrs(site.els[0])).toEqual([null])
    expect(request).not.toHaveBeenCalled()
  })
})

describe('the look', () => {
  // The sites' own rules, of 2027-01-01. The one for the list is stronger than the one for the filters.
  const rulesIn = (root: string) => `
    ${root} .search-bar .filter-select-mutate .multiselect__option i.mutate-type,
    ${root} .search-bar .filter-title i.mutate-type { display: inline-block; padding: 3px; font-size: 0.9em; }
    ${root} .search-bar .filter-select-mutate .multiselect__option i.mutate-type.mutate-type-explicit,
    ${root} .search-bar .filter-title i.mutate-type.mutate-type-explicit { display: none; }`
  const poe1 = ['#trade', '<div id="trade">'] as const
  const poe2 = ['.trade__main', '<main class="trade__main">'] as const
  const list = '<div class="multiselect filter-select-mutate"><span class="multiselect__option">CHIP</span></div>'
  const filter = '<div class="filter-title">CHIP</div>'

  it.each([
    ['the list, PoE1', poe1, list],
    ['the filters, PoE1', poe1, filter],
    ['the list, PoE2', poe2, list],
    ['the filters, PoE2', poe2, filter],
  ])('wins from the rule that hides the chip in %s', (_, [root, tag], place) => {
    const css = readFileSync(join(process.cwd(), 'packages/trade-extension/src/content/affix-chips.css'), 'utf8')
    const chips = `${chip('explicit.a').replace('<i', '<i data-st-affix="p"')}${chip('explicit.b')}`
    document.body.innerHTML = `<style>${css}</style><style>${rulesIn(root)}</style>
      ${tag}<div class="search-bar">${place.replace('CHIP', chips)}</div>`
    const [marked, plain] = [...document.querySelectorAll('.mutate-type')].map((el) => getComputedStyle(el))
    expect([marked.display, marked.padding, marked.fontSize]).toEqual(['inline-block', '0px', '0px'])
    expect(plain.display).toBe('none')
  })
})
