// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { getGameFeatures } from '@shared/game-features'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TitleBar } from './TitleBar'
import type { View } from './view'

describe('TitleBar', () => {
  beforeEach(() => {
    ;(globalThis as unknown as { __APP_VERSION__: string }).__APP_VERSION__ = 'test'
  })

  function renderTitleBar(
    pluginTabs: Array<{ pluginId: string; label: string; icon: string }>,
    onClose = vi.fn(),
    showLiveHits = false,
    onSetView = vi.fn(),
    unseenLiveHits = 0,
    view: View = 'no-item',
  ) {
    render(
      <TitleBar
        view={view}
        overlayData={null}
        poeVersion={1}
        features={getGameFeatures(1)}
        hasPriceCheckData={false}
        hiddenTabs={new Set()}
        hiddenPluginTabIds={new Set()}
        pluginTabs={pluginTabs}
        showLiveHits={showLiveHits}
        unseenLiveHits={unseenLiveHits}
        onSetView={onSetView}
        onClose={onClose}
        onMouseDown={vi.fn()}
      />,
    )
    return { onClose, onSetView }
  }

  const plugins = (n: number) =>
    Array.from({ length: n }, (_, index) => ({
      pluginId: `plugin-${index + 1}`,
      label: `Plugin ${index + 1}`,
      icon: '<svg viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>',
    }))

  it('wraps the 12th-and-beyond icons into a second row, keeping close in row one', () => {
    const { onClose } = renderTitleBar(
      Array.from({ length: 12 }, (_, index) => ({
        pluginId: `plugin-${index + 1}`,
        label: `Plugin ${index + 1}`,
        icon: '<svg viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>',
      })),
    )

    const overflow = screen.getByRole('navigation', { name: 'Plugin tabs' })
    expect(within(overflow).getAllByRole('button')).toHaveLength(9)
    expect(within(overflow).queryByTitle('Plugin 3')).toBeNull()
    expect(within(overflow).getByTitle('Plugin 4')).toBeInTheDocument()

    const close = screen.getByRole('button', { name: 'Close' })
    expect(overflow).not.toContainElement(close)

    fireEvent.click(close)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('renders no overflow row when the plugin tabs fit in row one', () => {
    renderTitleBar(
      Array.from({ length: 3 }, (_, index) => ({
        pluginId: `plugin-${index + 1}`,
        label: `Plugin ${index + 1}`,
        icon: '<svg viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>',
      })),
    )

    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.getByTitle('Plugin 1')).toBeInTheDocument()
    expect(screen.getByTitle('Plugin 2')).toBeInTheDocument()
    expect(screen.getByTitle('Plugin 3')).toBeInTheDocument()
  })

  it('no button without live hits', () => {
    renderTitleBar([])
    expect(screen.queryByTitle('Live search hits')).toBeNull()
  })

  it('button with live hits', () => {
    const { onSetView } = renderTitleBar([], vi.fn(), true)
    fireEvent.click(screen.getByTitle('Live search hits'))
    expect(onSetView).toHaveBeenCalledWith('livehits')
  })

  it('counts the live hits button against row one', () => {
    renderTitleBar(plugins(12), vi.fn(), true)
    const overflow = screen.getByRole('navigation', { name: 'Plugin tabs' })
    // One slot fewer than without the button: plugins 1-2 stay in row one.
    expect(within(overflow).getAllByRole('button')).toHaveLength(10)
    expect(within(overflow).queryByTitle('Plugin 2')).toBeNull()
    expect(within(overflow).getByTitle('Plugin 3')).toBeInTheDocument()
  })

  it('a row-one plugin moves down when the live hits button appears', () => {
    renderTitleBar(plugins(3), vi.fn(), true)
    const overflow = screen.getByRole('navigation', { name: 'Plugin tabs' })
    expect(
      within(overflow)
        .getAllByRole('button')
        .map((b) => b.title),
    ).toEqual(['Plugin 3'])
  })

  it('shows a dot while there are live hits the user has not seen', () => {
    const dot = () => screen.getByTitle('Live search hits').querySelector('.rounded-full')?.classList
    renderTitleBar([], vi.fn(), true, vi.fn(), 2)
    expect(dot()?.contains('bg-accent')).toBe(true)
    // A screen reader can't see the dot.
    expect(screen.getByRole('button', { name: 'New live search hits' })).toBeInTheDocument()
    cleanup()
    // The open view's button is the accent color itself.
    renderTitleBar([], vi.fn(), true, vi.fn(), 2, 'livehits')
    expect(dot()?.contains('bg-bg-solid')).toBe(true)
    cleanup()
    renderTitleBar([], vi.fn(), true)
    expect(dot()).toBeUndefined()
  })

  describe('hidden tabs', () => {
    const renderHidden = (view: View) =>
      render(
        <TitleBar
          view={view}
          overlayData={{ item: { name: 'Vaal Orb', baseType: 'Vaal Orb', itemClass: '' }, matches: [] } as never}
          poeVersion={1}
          features={getGameFeatures(1)}
          hasPriceCheckData
          hiddenTabs={new Set(['item', 'dust', 'pricecheck', 'divcards', 'regex', 'extras'])}
          hiddenPluginTabIds={new Set(['plugin-1', 'plugin-2'])}
          pluginTabs={plugins(2)}
          showLiveHits={false}
          unseenLiveHits={0}
          onSetView={vi.fn()}
          onClose={vi.fn()}
          onMouseDown={vi.fn()}
        />,
      )
    const titles = () =>
      screen
        .getAllByRole('button')
        .map((b) => b.title)
        .filter(Boolean)

    it.each([
      ['item', 'Filter Editor'],
      ['pricecheck', 'Price Checker'],
      ['dust', 'Dust Explorer'],
      ['divcards', 'Div Card Explorer'],
      ['regex', 'Regex Tool'],
      ['extras', 'Extra Features'],
      ['plugin:plugin-2', 'Plugin 2'],
    ] as Array<[View, string]>)('shows only the open one: %s', (view, title) => {
      renderHidden(view)
      expect(titles().filter((t) => !['Search for an item', 'Settings'].includes(t))).toEqual([title])
      expect(screen.getByTitle(title)).toHaveAttribute('aria-current', 'page')
    })

    it.each(['audit', 'tools'] as const)('keeps the item tab as the way back from %s', (view) => {
      renderHidden(view)
      expect(screen.getByTitle('Filter Editor')).not.toHaveAttribute('aria-current')
    })
  })
})
