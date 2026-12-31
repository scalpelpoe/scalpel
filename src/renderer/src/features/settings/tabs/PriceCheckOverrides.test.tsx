// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { OverrideListEntry, PriceCheckOverride } from '@shared/price-check-overrides'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PriceCheckOverrides } from './PriceCheckOverrides'

const entry = (over: Partial<OverrideListEntry>): OverrideListEntry => ({
  id: 'explicit.stat_1',
  scope: 'all',
  value: '',
  enabled: true,
  name: '+# to maximum Life',
  ...over,
})

const LIFE = entry({ scope: 'class', value: 'Rings' })
const CORRUPTED = entry({ id: 'misc.corrupted', name: 'Corrupted', enabled: false })

const list = vi.fn<() => Promise<OverrideListEntry[]>>()
const updateOverride = vi.fn<(e: PriceCheckOverride) => Promise<OverrideListEntry[]>>()
const removeOverrides = vi.fn<(e: PriceCheckOverride[]) => Promise<OverrideListEntry[]>>()

beforeEach(() => {
  list.mockReset().mockResolvedValue([LIFE, CORRUPTED])
  updateOverride.mockReset()
  removeOverrides.mockReset().mockResolvedValue([])
  ;(window as unknown as { api: unknown }).api = {
    listPriceCheckOverrides: list,
    updatePriceCheckOverride: updateOverride,
    removePriceCheckOverrides: removeOverrides,
  }
})

async function renderSection(poeVersion = 1) {
  const view = render(<PriceCheckOverrides poeVersion={poeVersion} />)
  await act(async () => {})
  return view
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(el)
  })
}

const open = (): Promise<void> => click(screen.getByText(/^Your preferences/))
const rows = (): HTMLElement[] => screen.queryAllByRole('listitem')
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name })
const names = (): Array<string | null> => rows().map((r) => r.querySelector('span.truncate')!.textContent)
const search = (value: string): Promise<void> =>
  act(async () => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value } })
  })
const pick = (label: string, value: string): Promise<void> =>
  act(async () => {
    fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } })
  })
const EMPTY = 'Right-click a filter in the price checker to set its default.'

describe('PriceCheckOverrides', () => {
  it('starts closed and shows the count', async () => {
    await renderSection()
    expect(screen.getByText('Your preferences (2)')).toBeTruthy()
    expect(rows()).toHaveLength(0)
  })

  it('groups by what they apply to, and closes a group', async () => {
    await renderSection()
    await open()
    expect(names()).toEqual(['Corrupted', LIFE.name])
    expect(screen.getByText('Rings')).toBeTruthy()
    await click(button(/^All items/))
    expect(names()).toEqual([LIFE.name])
  })

  it('searches filter and item together, also in a closed group', async () => {
    await renderSection()
    await open()
    await click(button(/^Item types/))
    await search('life ring')
    expect(names()).toEqual([LIFE.name])
    await search('life belt')
    expect(screen.getByText('Nothing matches.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
    await click(button('Clear search'))
    expect(names()).toEqual(['Corrupted'])
  })

  it('filters by On or Off, and keeps a flipped row until the filter changes', async () => {
    updateOverride.mockResolvedValue([LIFE, { ...CORRUPTED, enabled: true }])
    await renderSection()
    await open()
    await pick('Show', 'off')
    expect(names()).toEqual(['Corrupted'])
    await click(screen.getByRole('switch'))
    expect(names()).toEqual(['Corrupted'])
    expect(screen.getByRole('switch')).toBeChecked()
    await pick('Show', 'on')
    expect(names()).toEqual(['Corrupted', LIFE.name])
    await pick('Show', 'off')
    expect(names()).toEqual([])
    await pick('Show', 'everything')
    expect(names()).toHaveLength(2)
  })

  it('filters by kind of item, also when that group was closed', async () => {
    await renderSection()
    await open()
    await click(button(/^Item types/))
    await pick('Show', 'class')
    expect(names()).toEqual([LIFE.name])
    expect(button('Remove shown')).toBeTruthy()
  })

  it('tells learned preferences from overrides, and forgets one', async () => {
    const learned = { ...LIFE, learned: true as const }
    list.mockResolvedValue([learned, CORRUPTED])
    await renderSection()
    await open()
    await pick('Show', 'mine')
    expect(names()).toEqual(['Corrupted'])
    await pick('Show', 'learned')
    expect(names()).toEqual([LIFE.name])
    const { name: _, ...saved } = learned
    await click(button(`Forget learned preference for ${LIFE.name}, all Rings`))
    expect(removeOverrides).toHaveBeenCalledExactlyOnceWith([saved])
  })

  it('keeps a learned row in view when flipping it makes it an override', async () => {
    const learned = { ...LIFE, learned: true as const }
    list.mockResolvedValue([learned, CORRUPTED])
    updateOverride.mockResolvedValue([CORRUPTED, { ...LIFE, enabled: false }])
    await renderSection()
    await open()
    await pick('Show', 'learned')
    const toggle = () => screen.getByRole('switch')
    expect(toggle()).toHaveAttribute('title', 'Learned Preference')
    await click(toggle())
    const { name: _, ...saved } = learned
    expect(updateOverride).toHaveBeenCalledExactlyOnceWith({ ...saved, enabled: false })
    expect(toggle()).not.toHaveAttribute('title')
    expect(toggle()).not.toBeChecked()
  })

  it('sorts by filter or by last saved, without groups', async () => {
    await renderSection()
    await open()
    await pick('Sort', 'filter')
    expect(names()).toEqual([LIFE.name, 'Corrupted'])
    await pick('Sort', 'latest')
    expect(names()).toEqual(['Corrupted', LIFE.name])
    expect(screen.queryByRole('button', { name: /^All items/ })).toBeNull()
  })

  it('removes only what the search shows', async () => {
    removeOverrides.mockResolvedValue([CORRUPTED])
    await renderSection()
    await open()
    await search('ring')
    expect(screen.queryByRole('button', { name: 'Remove all' })).toBeNull()
    await click(button('Remove shown'))
    await click(button('Remove these 1?'))
    const { name: _, ...saved } = LIFE
    expect(removeOverrides).toHaveBeenCalledExactlyOnceWith([saved])
  })

  it('flips an override and shows the list that comes back', async () => {
    updateOverride.mockResolvedValue([{ ...LIFE, enabled: false }])
    await renderSection()
    await open()
    await click(screen.getByRole('switch', { name: '+# to maximum Life, all Rings' }))
    const { name: _, ...saved } = LIFE
    expect(updateOverride).toHaveBeenCalledExactlyOnceWith({ ...saved, enabled: false })
    expect(rows()).toHaveLength(1)
    expect(screen.getByRole('switch', { name: '+# to maximum Life, all Rings' })).not.toBeChecked()
  })

  it('removes one override', async () => {
    removeOverrides.mockResolvedValue([CORRUPTED])
    await renderSection()
    await open()
    await click(button('Remove override for +# to maximum Life, all Rings'))
    const { name: _, ...saved } = LIFE
    expect(removeOverrides).toHaveBeenCalledExactlyOnceWith([saved])
    expect(rows()).toHaveLength(1)
    expect(within(rows()[0]).getByText('Corrupted')).toBeTruthy()
  })

  it('removes all only on the second click', async () => {
    await renderSection()
    await open()
    await click(button('Remove all'))
    expect(removeOverrides).not.toHaveBeenCalled()
    await click(button('Remove all 2?'))
    expect(removeOverrides).toHaveBeenCalledOnce()
    expect(screen.getByText(EMPTY)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Remove all/ })).toBeNull()
  })

  it.each(['pointerLeave', 'blur'] as const)('takes back the confirm text on %s', async (event) => {
    await renderSection()
    await open()
    await click(button('Remove all'))
    fireEvent[event](button('Remove all 2?'))
    await click(button('Remove all'))
    expect(removeOverrides).not.toHaveBeenCalled()
  })

  it('shows the empty text and no remove all when nothing is saved', async () => {
    list.mockResolvedValue([])
    await renderSection()
    await open()
    expect(screen.getByText(EMPTY)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Remove all/ })).toBeNull()
  })

  it('shows the empty state when the list fails to load', async () => {
    list.mockRejectedValue(new Error('nope'))
    await renderSection()
    await open()
    expect(screen.getByText('Your preferences (0)')).toBeTruthy()
    expect(screen.getByText(EMPTY)).toBeTruthy()
  })

  it('shows nothing, not a count of 0, until main answers', async () => {
    let answer: (l: OverrideListEntry[]) => void = () => {}
    list.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await renderSection()
    expect(screen.queryByText(/Your preferences/)).toBeNull()
    await act(async () => answer([CORRUPTED]))
    expect(screen.getByText('Your preferences (1)')).toBeTruthy()
  })

  it('reads the list again when the section opens', async () => {
    await renderSection()
    list.mockResolvedValue([CORRUPTED])
    await open()
    expect(screen.getByText('Your preferences (1)')).toBeTruthy()
  })

  it('loads again for the other game and ignores the late answer for the old one', async () => {
    let answerOld: (l: OverrideListEntry[]) => void = () => {}
    list.mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve))).mockResolvedValue([CORRUPTED])
    const view = await renderSection(1)
    view.rerender(<PriceCheckOverrides poeVersion={2} />)
    await act(async () => {})
    await act(async () => answerOld([LIFE, CORRUPTED]))
    expect(screen.getByText('Your preferences (1)')).toBeTruthy()
  })
})
