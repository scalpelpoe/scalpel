// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { HistoryEntry } from '../../history/types'
import { Sidebar } from '../Sidebar'
import { historyEntry, makeStoryEnv } from '../story-env'
import { Dialog } from './Dialog'
import { MenuButton } from './MenuButton'

const items = (tag: string, onPick = vi.fn()) => [
  { label: `${tag} one`, onClick: onPick },
  { label: `${tag} off`, onClick: vi.fn(), disabled: true },
  { divider: true as const },
  { label: `${tag} two`, onClick: onPick },
]

describe('MenuButton / ContextMenu', () => {
  it('opening one menu closes the other', () => {
    render(
      <>
        <MenuButton label="A" items={items('a')} />
        <MenuButton label="B" items={items('b')} />
      </>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'A' }))
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'B' }))
    fireEvent.click(screen.getByRole('button', { name: 'B' }))
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    expect(screen.getByRole('menuitem', { name: 'b one' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'a one' })).toBeNull()
  })

  it('focuses the first row, moves with the arrows past disabled rows, and Escape returns focus to the trigger', () => {
    render(<MenuButton label="A" items={items('a')} />)
    const trigger = screen.getByRole('button', { name: 'A' })
    trigger.focus()
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'a one' }))
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'a two' }))
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'a one' }))
    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'a two' }))
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('picking a row runs it, closes the menu and returns focus to the trigger', () => {
    const pick = vi.fn()
    render(<MenuButton label="A" items={items('a', pick)} />)
    const trigger = screen.getByRole('button', { name: 'A' })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'a two' }))
    expect(pick).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})

describe('Dialog', () => {
  function Harness() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          open
        </button>
        {open && (
          <Dialog title="T" onClose={() => setOpen(false)} actions={<button type="button">last</button>}>
            <input aria-label="first" />
          </Dialog>
        )}
      </>
    )
  }

  it('traps Tab inside the card and restores focus on close', async () => {
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'open' })
    opener.focus()
    fireEvent.click(opener)
    const first = screen.getByRole('textbox', { name: 'first' })
    const last = screen.getByRole('button', { name: 'last' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    // Deferred past the key event, so a trailing keypress can't click the opener.
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(document.activeElement).toBe(opener)
  })
})

describe('History', () => {
  it('clearing asks first', () => {
    const env = makeStoryEnv({ page: 'history', history: [historyEntry('Ring (Rare)', 1), historyEntry('Belt', 5)] })
    render(<Sidebar env={env} />)
    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }))
    expect(env.history.getState().entries).toHaveLength(2)
    const dialog = screen.getByRole('dialog', { name: 'Clear history' })
    expect(dialog.textContent).toContain('Clear your whole search history (2)')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(env.history.getState().entries).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }))
    act(() => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Clear history' }).at(-1) as HTMLElement)
    })
    expect(env.history.getState().entries).toHaveLength(0)
  })

  const rows = () => screen.queryAllByRole('listitem').map((li) => li.querySelector('a .truncate')?.textContent)
  const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })
  /** The same search, run again. */
  const again = (e: HistoryEntry, minsAgo: number): HistoryEntry => ({
    ...historyEntry(e.title, minsAgo, e.mods),
    location: e.location,
  })

  it('finds searches by what they asked for, each one once', () => {
    const ring = historyEntry('Ring (Rare)', 1, ['maximum Life'])
    const env = makeStoryEnv({
      page: 'history',
      history: [ring, historyEntry('Belt', 5), again(ring, 60 * 24 * 30), historyEntry('Amulet', 60 * 24 * 40)],
    })
    render(<Sidebar env={env} />)
    expect(rows()).toEqual(['Ring (Rare)', 'Belt', 'Ring (Rare)', 'Amulet'])
    expect(screen.getByText('Standard · 16 Nov 2026')).toBeTruthy()
    type('life ring')
    expect(rows()).toEqual(['Ring (Rare)'])
    expect(screen.getByRole('status').textContent).toBe('Found: 1')
    type('boots')
    expect(rows()).toEqual([])
    expect(screen.getByText('No searches match that.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(rows()).toHaveLength(4)
  })

  it('removes one run from the list, and every run from the results', () => {
    const ring = historyEntry('Ring', 1)
    const env = makeStoryEnv({
      page: 'history',
      history: [ring, historyEntry('Belt', 5), again(ring, 9), again(ring, 20)],
    })
    render(<Sidebar env={env} />)
    const removeFirst = () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Search actions' })[0])
      fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from history' }))
    }
    removeFirst()
    expect(rows()).toEqual(['Belt', 'Ring', 'Ring'])
    type('ring')
    removeFirst()
    expect(env.history.getState().entries.map((e) => e.title)).toEqual(['Belt'])
  })

  it('opens a search from another league in the one you are in', () => {
    const old = historyEntry('Ring', 1, undefined, 'https://www.pathofexile.com/trade/search/Covens/Ab1cD')
    const env = makeStoryEnv({ page: 'history', history: [old, historyEntry('Belt', 5)] })
    const open = vi.spyOn(env, 'open')
    render(<Sidebar env={env} />)
    const [first, second] = screen.getAllByRole('button', { name: 'Search actions' })
    fireEvent.click(second)
    expect(screen.queryByRole('menuitem', { name: /^Open in/ })).toBeNull()
    fireEvent.click(first)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in Standard' }))
    expect(open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ league: null }))
  })

  it('draws a long history in parts', () => {
    const history = Array.from({ length: 120 }, (_, i) => historyEntry(`Ring ${i}`, i))
    render(<Sidebar env={makeStoryEnv({ page: 'history', history })} />)
    expect(rows()).toHaveLength(50)
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(rows()).toHaveLength(100)
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(rows()).toHaveLength(120)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('while the older searches load, says so, and does not say that nothing matches', () => {
    const env = makeStoryEnv({ page: 'history', history: [historyEntry('Ring', 1)], historyLoading: true })
    render(<Sidebar env={env} />)
    type('boots')
    expect(screen.getByText('Loading older searches...')).toBeTruthy()
    expect(screen.queryByText('No searches match that.')).toBeNull()
    expect((screen.getByRole('button', { name: 'Clear history' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
