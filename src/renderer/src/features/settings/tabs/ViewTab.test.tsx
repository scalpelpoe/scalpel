// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeSettings } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'
import { ViewTab } from './ViewTab'

const baseSettings = {
  overlayScale: 1,
  poeVersion: 1,
  hiddenTabs: [],
  hiddenPluginTabIds: [],
  openSide: 'both',
  closeOnClickOutside: false,
  currencyLabelsAsText: false,
} as unknown as RuntimeSettings

beforeEach(() => {
  ;(window as unknown as { api: Record<string, unknown> }).api = {
    pluginListRegisteredTabs: vi.fn(async () => [
      { pluginId: 'acme.tool', label: 'Acme', icon: '<svg data-testid="acme-icon"/>' },
    ]),
    onPluginTabsChanged: vi.fn(() => () => {}),
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ViewTab plugin tab toggles', () => {
  it('renders a toggle for each registered plugin tab', async () => {
    render(<ViewTab settings={baseSettings} update={vi.fn()} updateMany={vi.fn()} />)
    await waitFor(() => expect(screen.getByTitle('Acme')).toBeInTheDocument())
  })

  it('writes hiddenPluginTabIds when a visible plugin tab is clicked', async () => {
    const update = vi.fn()
    render(<ViewTab settings={baseSettings} update={update} updateMany={vi.fn()} />)
    const btn = await screen.findByTitle('Acme')
    fireEvent.click(btn)
    expect(update).toHaveBeenCalledWith('hiddenPluginTabIds', ['acme.tool'])
  })

  it('removes the id when an already-hidden plugin tab is clicked', async () => {
    const update = vi.fn()
    render(
      <ViewTab
        settings={{ ...baseSettings, hiddenPluginTabIds: ['acme.tool'] }}
        update={update}
        updateMany={vi.fn()}
      />,
    )
    const btn = await screen.findByTitle('Acme')
    fireEvent.click(btn)
    expect(update).toHaveBeenCalledWith('hiddenPluginTabIds', [])
  })
})

describe('ViewTab dock distance', () => {
  const renderDock = (poe2DockInset?: RuntimeSettings['poe2DockInset'], poeVersion: 1 | 2 = 2) => {
    const update = vi.fn()
    render(<ViewTab settings={{ ...baseSettings, poeVersion, poe2DockInset }} update={update} updateMany={vi.fn()} />)
    return { update, dock: screen.queryByRole('group', { name: m.settings_dock_inset() }) }
  }

  it('sits in the Size & Scale section, in PoE2 only', () => {
    const { dock } = renderDock()
    const title = screen.getByText(m.settings_size_scale())
    expect(title.compareDocumentPosition(dock!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    cleanup()
    expect(renderDock(undefined, 1).dock).toBeNull()
  })

  it('keeps its help text behind the (i), still read out with the controls', () => {
    const { dock } = renderDock()
    expect(dock).toHaveAccessibleDescription(m.settings_dock_inset_hint())
    expect(screen.queryByText(m.settings_dock_inset_hint(), { selector: 'p' })).toBeNull()
  })

  it('offers a reset once a side has moved, which clears both sides', () => {
    const { dock, update } = renderDock({ left: 150, right: -40 })
    fireEvent.click(within(dock!).getByRole('button', { name: m.settings_overlay_reset() }))
    expect(update).toHaveBeenCalledWith('poe2DockInset', {})
  })

  it.each([[undefined], [{}], [{ left: 0, right: 0 }]])('has nothing to reset at %o', (inset) => {
    const { dock } = renderDock(inset)
    expect(within(dock!).queryByRole('button', { name: m.settings_overlay_reset() })).toBeNull()
  })
})
