// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RegexRemote } from './RegexRemote'
import type { RegexPreset } from '@shared/types'

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', FakeResizeObserver)

// sortablejs needs real drag events, which jsdom can't produce. Stand in a
// plain list that hands the component's setList back to the test, so the
// reorder path can be driven directly.
const sortLists: Array<(next: RegexPreset[]) => void> = []
vi.mock('react-sortablejs', () => ({
  ReactSortable: ({
    children,
    setList,
    className,
  }: {
    children: React.ReactNode
    setList: (next: RegexPreset[]) => void
    className?: string
  }) => {
    sortLists.push(setList)
    return <div className={className}>{children}</div>
  },
}))

function preset(over: Partial<RegexPreset>): RegexPreset {
  return {
    id: 'p1',
    name: 'My Maps',
    generator: 'maps',
    avoid: [],
    want: [],
    wantMode: 'any',
    qualifiers: {},
    nightmare: false,
    regex: 'aaa',
    ...over,
  }
}

const apply = vi.fn()
const contentHeight = vi.fn()
const reorder = vi.fn(() => Promise.resolve([]))

beforeEach(() => {
  apply.mockReset()
  contentHeight.mockReset()
  reorder.mockReset()
  sortLists.length = 0
  ;(window as unknown as { api: unknown }).api = {
    getOverlayState: () => Promise.resolve({ poeVersion: 1, gameBounds: null }),
    getRegexPresets: () => Promise.resolve([]),
    getSettings: () => Promise.resolve({ appMacros: [] }),
    onRegexPresetsChanged: () => () => {},
    regexRemoteApply: apply,
    reorderRegexPresets: reorder,
    regexRemoteMountState: () => Promise.resolve(true),
    onRegexRemoteMountChanged: () => () => {},
    regexRemoteContentHeight: contentHeight,
  }
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('RegexRemote', () => {
  it('renders the empty-state hint when its category has no presets', async () => {
    render(<RegexRemote generator="maps" />)
    expect(await screen.findByText(/Save regex presets/i)).toBeInTheDocument()
  })

  it('renders only its own category', async () => {
    window.api.getRegexPresets = () =>
      Promise.resolve([
        preset({ id: 'm1', name: 'AlphaMap', generator: 'maps' }),
        preset({ id: 'v1', name: 'BetaVendor', generator: 'vendor' }),
      ])
    render(<RegexRemote generator="vendor" />)
    expect(await screen.findByText('BetaVendor')).toBeInTheDocument()
    expect(screen.queryByText('AlphaMap')).not.toBeInTheDocument()
    expect(screen.getByText('Vendor')).toBeInTheDocument()
    expect(screen.queryByText('Maps')).not.toBeInTheDocument()
  })

  it('shows the empty-state text when its category has no presets', async () => {
    window.api.getRegexPresets = () => Promise.resolve([preset({ id: 'm1', name: 'AlphaMap', generator: 'maps' })])
    render(<RegexRemote generator="vendor" />)
    expect(await screen.findByText('Save regex presets in the Regex tab to use them here.')).toBeInTheDocument()
    expect(screen.queryByText('AlphaMap')).not.toBeInTheDocument()
  })

  it('titles the pad from the PoE2 list when poeVersion is 2', async () => {
    window.api.getOverlayState = () =>
      Promise.resolve({ poeVersion: 2, gameBounds: null }) as ReturnType<typeof window.api.getOverlayState>
    render(<RegexRemote generator="waystones" />)
    expect(await screen.findByText('Waystones')).toBeInTheDocument()
  })

  it('applies on chip click', async () => {
    window.api.getRegexPresets = () => Promise.resolve([preset({ id: 'm1', name: 'High Tier', generator: 'maps' })])
    render(<RegexRemote generator="maps" />)
    fireEvent.click(await screen.findByText('High Tier'))
    expect(apply).toHaveBeenCalledWith('m1')
  })

  it('reports content height', async () => {
    render(<RegexRemote generator="maps" />)
    await screen.findByText(/Save regex presets/i)
    await waitFor(() => expect(contentHeight).toHaveBeenCalledWith(expect.any(Number)))
  })

  it('renders a reorder grip per entry', async () => {
    window.api.getRegexPresets = () =>
      Promise.resolve([
        preset({ id: 'm1', name: 'High Tier', generator: 'maps' }),
        preset({ id: 'm2', name: 'Low Tier', generator: 'maps' }),
      ])
    render(<RegexRemote generator="maps" />)
    expect(await screen.findByTestId('grab-m1')).toBeInTheDocument()
    expect(screen.getByTestId('grab-m2')).toBeInTheDocument()
  })

  it('keeps the chip tint on the wrapper and the button see-through', async () => {
    // styles.css paints `button:hover`/`:active` with a grey overlay that
    // outranks a bg-transparent class, so the inline transparent below is the
    // only thing stopping a hover from washing the preset colour out.
    window.api.getRegexPresets = () =>
      Promise.resolve([preset({ id: 'm1', name: 'High Tier', generator: 'maps', color: '#7c3aed' })])
    render(<RegexRemote generator="maps" />)
    const row = (await screen.findByTestId('grab-m1')).parentElement as HTMLElement
    expect(row.style.background).toBe('rgb(124, 58, 237)')
    expect((row.querySelector('button') as HTMLElement).style.background).toBe('transparent')
  })

  it('clicking the grip does not apply the preset', async () => {
    window.api.getRegexPresets = () => Promise.resolve([preset({ id: 'm1', name: 'High Tier', generator: 'maps' })])
    render(<RegexRemote generator="maps" />)
    fireEvent.click(await screen.findByTestId('grab-m1'))
    expect(apply).not.toHaveBeenCalled()
  })

  it('persists a drag as the full preset order, leaving other categories alone', async () => {
    window.api.getRegexPresets = () =>
      Promise.resolve([
        preset({ id: 'm1', name: 'High Tier', generator: 'maps' }),
        preset({ id: 'c1', name: 'My Custom', generator: 'custom' }),
        preset({ id: 'm2', name: 'Low Tier', generator: 'maps' }),
      ])
    render(<RegexRemote generator="maps" />)
    await screen.findByText('High Tier')
    sortLists[0]([preset({ id: 'm2', generator: 'maps' }), preset({ id: 'm1', generator: 'maps' })])
    await waitFor(() => expect(reorder).toHaveBeenCalledWith(['m2', 'c1', 'm1']))
  })

  it('ignores the setList calls that fire without a user drag', async () => {
    window.api.getRegexPresets = () =>
      Promise.resolve([
        preset({ id: 'm1', name: 'High Tier', generator: 'maps' }),
        preset({ id: 'm2', name: 'Low Tier', generator: 'maps' }),
      ])
    render(<RegexRemote generator="maps" />)
    await screen.findByText('High Tier')
    sortLists[0]([preset({ id: 'm1', generator: 'maps' }), preset({ id: 'm2', generator: 'maps' })])
    expect(reorder).not.toHaveBeenCalled()
  })
})
