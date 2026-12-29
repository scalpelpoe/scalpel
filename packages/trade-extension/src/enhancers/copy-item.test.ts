// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixtureRows, listing, location1, makeCtx } from '../content/test-helpers'
import { type CopyItemDeps, createCopyItem } from './copy-item'

const bow = { frameType: 2, typeLine: 'Bow' }
const poe2 = makeCtx({ location: { ...location1, game: 'poe2' } })()
const ours = (row: Element) => row.querySelector<HTMLButtonElement>('[data-st-copy]')
const settle = () => vi.advanceTimersByTimeAsync(0)

function setup(over: Partial<CopyItemDeps> = {}) {
  const writeClipboard = vi.fn(async (_text: string) => {})
  const deps = { getItem: () => bow, copyText: vi.fn(async (): Promise<unknown> => 'TEXT'), writeClipboard, ...over }
  return { e: createCopyItem(deps), deps, writeClipboard }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('copy button', () => {
  it('stands in for the hidden one of the site, once, and says it copied', async () => {
    const { e, deps, writeClipboard } = setup()
    const { rows } = fixtureRows('poe2', 1)
    e.apply(rows[0], listing('a'), poe2)
    e.apply(rows[0], listing('a'), poe2)
    expect(rows[0].querySelectorAll('[data-st-copy]')).toHaveLength(1)
    const button = ours(rows[0]) as HTMLButtonElement
    expect(button.matches('button.copy:not(.hidden)')).toBe(true)
    expect(button.style.display).toBe('')
    expect(button.nextElementSibling?.matches('.searchBy')).toBe(true)
    const title = button.title

    const rowClick = vi.fn()
    rows[0].addEventListener('click', rowClick)
    button.click()
    await settle()
    expect(rowClick).not.toHaveBeenCalled()
    expect(deps.copyText).toHaveBeenCalledWith(bow)
    expect(writeClipboard).toHaveBeenCalledWith('TEXT')
    expect([button.textContent, button.title]).toEqual(['✓', 'Copied'])
    vi.advanceTimersByTime(2000)
    expect([button.textContent, button.title, button.style.cssText]).toEqual(['', title, ''])
    e.cleanup?.(rows[0])
    expect(ours(rows[0])).toBeNull()
    expect(rows[0].querySelector('.copy')).not.toBeNull()
  })

  it.each<[string, Partial<CopyItemDeps>]>([
    ['there is no text', { copyText: async () => null }],
    ['the background is gone', { copyText: async () => Promise.reject(new Error('gone')) }],
    ['the clipboard refuses', { writeClipboard: async () => Promise.reject(new Error('no')) }],
  ])('says so when %s', async (_, over) => {
    const { e } = setup(over)
    const { rows } = fixtureRows('poe2', 1)
    e.apply(rows[0], listing('a'), poe2)
    ours(rows[0])?.click()
    await settle()
    expect(ours(rows[0])?.title).toBe("Couldn't copy this item")
    expect(ours(rows[0])?.textContent).toBe('✕')
  })

  it.each(['Waystone (Tier 15)', 'Urn Relic'])('stays away from a %s, which has no copy text', (baseType) => {
    const { rows } = fixtureRows('poe2', 1)
    setup({ getItem: () => ({ frameType: 2, baseType }) }).e.apply(rows[0], listing('a'), poe2)
    expect(ours(rows[0])).toBeNull()
  })

  it("stays away when the site's own button works, and from PoE1, gems and unknown listings", () => {
    const { rows } = fixtureRows('poe2', 1)
    const [row] = rows
    setup().e.apply(fixtureRows('poe1', 1).rows[0], listing('a'), makeCtx()())
    setup({ getItem: () => ({ frameType: 4 }) }).e.apply(row, listing('a'), poe2)
    setup({ getItem: () => undefined }).e.apply(row, listing('a'), poe2)
    row.querySelector('.copy')?.classList.remove('hidden')
    setup().e.apply(row, listing('a'), poe2)
    expect(document.querySelector('[data-st-copy]')).toBeNull()
  })
})
