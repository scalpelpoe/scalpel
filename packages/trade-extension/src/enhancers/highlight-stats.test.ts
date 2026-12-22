// @vitest-environment jsdom
import { PRESETS_BY_ID } from '@shared/theme/presets'
import { defaultSettings } from '../settings/store'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import poe1 from '../../test/fixtures/poe1/fetch-response.json'
import { fixtureRows, makeCtx } from '../content/test-helpers'
import { normalizeListing, type RawListing } from '../listings/normalize'
import { createHighlightStats, normalizeModText } from './highlight-stats'

const listing0 = () => normalizeListing((poe1.result as unknown as RawListing[])[0])
const query = (...ids: string[]) => ({ stats: [{ type: 'and', filters: ids.map((id) => ({ id })) }] })
const marked = (row: Element) => [...row.querySelectorAll('[data-st-highlight]')].map((e) => e.textContent ?? '')
const LIFE = 'explicit.stat_3299347043'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('highlightStats', () => {
  it('marks exactly the mods whose statIds are in the query', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const e = createHighlightStats()
    const ctx = makeCtx({ searchQuery: query(LIFE, 'explicit.stat_2891184298') })()
    await e.prepare?.(ctx)
    e.apply(rows[0], listing0(), ctx)
    const hit = marked(rows[0])
    expect(hit).toHaveLength(2)
    expect(hit.some((t) => t.includes('+41 to maximum Life'))).toBe(true)
    expect(hit.some((t) => t.includes('8% increased Cast Speed'))).toBe(true)
    expect(hit.some((t) => t.includes('Strength'))).toBe(false)
  })

  it('skips disabled filters and tolerates malformed queries', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const e = createHighlightStats()
    const q = { stats: [{ filters: [{ id: LIFE, disabled: true }, { id: 5 }, null] }, 7, { filters: 'x' }] }
    const ctx = makeCtx({ searchQuery: q })()
    await e.prepare?.(ctx)
    e.apply(rows[0], listing0(), ctx)
    expect(marked(rows[0])).toHaveLength(0)
  })

  it('falls back to text matching without a query, using the real filter panel markup', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const html = readFileSync(join(process.cwd(), 'packages/trade-extension/test/fixtures/poe1/results.html'), 'utf8')
    const panel = new DOMParser().parseFromString(html, 'text/html')
    for (const el of panel.querySelectorAll('.filter-title')) document.body.appendChild(document.importNode(el, true))
    // The real title reads "explicit +# to maximum Life"; the badge word must not break the match.
    expect(document.querySelector('.filter-title .mutate-type')).not.toBeNull()
    const e = createHighlightStats()
    const ctx = makeCtx({ searchQuery: null })()
    await e.prepare?.(ctx)
    e.apply(rows[0], listing0(), ctx)
    const hit = marked(rows[0])
    expect(hit.some((t) => t.includes('+41 to maximum Life'))).toBe(true)
  })

  it('matches by the line data-field even when the listing mods disagree (R27)', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const l = listing0()
    l.item.mods = []
    const e = createHighlightStats()
    const ctx = makeCtx({ searchQuery: query(LIFE) })()
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    expect(marked(rows[0])).toHaveLength(1)
  })

  it('ignores filters inside a "not" group', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const e = createHighlightStats()
    const ctx = makeCtx({ searchQuery: { stats: [{ type: 'not', filters: [{ id: LIFE }] }] } })()
    await e.prepare?.(ctx)
    e.apply(rows[0], listing0(), ctx)
    expect(marked(rows[0])).toHaveLength(0)
  })

  it('maps lines to mods by text even when DOM order differs from API order', async () => {
    const { rows } = fixtureRows('poe1', 1)
    for (const el of rows[0].querySelectorAll('[data-field]')) el.removeAttribute('data-field')
    const l = listing0()
    l.item.mods.reverse()
    const e = createHighlightStats()
    const ctx = makeCtx({ searchQuery: query(LIFE) })()
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    const hit = marked(rows[0])
    expect(hit).toHaveLength(1)
    expect(hit[0]).toContain('+41 to maximum Life')
  })

  it('falls back to order when the text matches nothing and the counts agree', async () => {
    const { rows } = fixtureRows('poe1', 1)
    for (const el of rows[0].querySelectorAll('[data-field]')) el.removeAttribute('data-field')
    const l = listing0()
    for (const m of l.item.mods) m.text = `unrelated ${m.statIds[0]}`
    const e = createHighlightStats()
    const ctx = makeCtx({ searchQuery: query(LIFE) })()
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    expect(marked(rows[0])).toHaveLength(1)
  })

  it('normalizes bracket markup, whitespace and case', () => {
    expect(normalizeModText('  +5  to [Lightning|Lightning Resistance]\u00a0 [Life] ')).toBe(
      '+5 to lightning resistance life',
    )
  })

  it('marks in the accent of the picked theme', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const e = createHighlightStats()
    const settings = defaultSettings()
    for (const [theme, accent] of [
      ['navy', PRESETS_BY_ID.default.palette.accent],
      ['mono', PRESETS_BY_ID.mono.palette.accent],
    ] as const) {
      const ctx = makeCtx({ searchQuery: query(LIFE), settings: { ...settings, theme } })()
      await e.prepare?.(ctx)
      e.apply(rows[0], listing0(), ctx)
      expect(rows[0].querySelector('[data-st-highlight]')?.getAttribute('style')).toContain(`3px 0 0 ${accent}`)
    }
  })

  it('leaves the site markup alone and cleanup restores the line style exactly', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const lines = rows[0].querySelectorAll<HTMLElement>('.item-mod')
    lines[3].setAttribute('style', 'color: red')
    const before = [...lines].map((l) => l.innerHTML)
    const e = createHighlightStats()
    const ctx = makeCtx({ searchQuery: query(LIFE) })()
    await e.prepare?.(ctx)
    e.apply(rows[0], listing0(), ctx)
    expect([...lines].map((l) => l.innerHTML)).toEqual(before)
    expect(rows[0].querySelectorAll('[data-st-host]')).toHaveLength(0)
    e.apply(rows[0], listing0(), ctx) // idempotent
    expect(marked(rows[0])).toHaveLength(1)
    e.cleanup?.(rows[0])
    expect(rows[0].querySelectorAll('[data-st-highlight]')).toHaveLength(0)
    expect(lines[3].getAttribute('style')).toBe('color: red')
    expect(lines[0].hasAttribute('style')).toBe(false)
  })
})
