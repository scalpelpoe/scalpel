// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { SavedPresetsGrid } from './SavedPresetsGrid'
import type { RegexPreset } from '@shared/types'

const p = (id: string, name: string, color?: string): RegexPreset => ({
  id,
  name,
  color,
  generator: 'maps',
  avoid: [],
  want: [],
  wantMode: 'any',
  qualifiers: {},
  nightmare: false,
  regex: '',
})

describe('SavedPresetsGrid', () => {
  it('renders boxes newest-first and loads on click', () => {
    const onLoad = vi.fn()
    render(
      <SavedPresetsGrid
        presets={[p('a', 'First'), p('b', 'Second')]}
        generator="maps"
        loadPreset={onLoad}
        deletePreset={vi.fn()}
        duplicatePreset={vi.fn()}
        toggleFavorite={vi.fn()}
        boundHotkeyFor={() => undefined}
      />,
    )
    const boxes = screen.getAllByRole('button', { name: /First|Second/ })
    expect(boxes[0]).toHaveTextContent('Second') // newest (last in array) first
    fireEvent.click(screen.getByRole('button', { name: /First/ }))
    expect(onLoad).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
  })

  it('toggles the star without loading the preset on click or keyboard activation', () => {
    const preset = p('a', 'High quant')
    const loadPreset = vi.fn()
    const toggleFavorite = vi.fn()
    render(
      <SavedPresetsGrid
        presets={[preset]}
        generator="maps"
        loadPreset={loadPreset}
        deletePreset={vi.fn()}
        duplicatePreset={vi.fn()}
        toggleFavorite={toggleFavorite}
        boundHotkeyFor={() => undefined}
      />,
    )
    const star = screen.getByRole('button', { name: 'Add to favourites' })
    expect(star).toHaveAttribute('aria-pressed', 'false')
    fireEvent.keyDown(star, { key: 'Enter' })
    fireEvent.click(star)
    expect(toggleFavorite).toHaveBeenCalledWith(preset)
    expect(loadPreset).not.toHaveBeenCalled()
  })

  it('filters by generator', () => {
    render(
      <SavedPresetsGrid
        presets={[p('a', 'MapPreset'), { ...p('b', 'CustomPreset'), generator: 'custom' }]}
        generator="maps"
        loadPreset={vi.fn()}
        deletePreset={vi.fn()}
        duplicatePreset={vi.fn()}
        toggleFavorite={vi.fn()}
        boundHotkeyFor={() => undefined}
      />,
    )
    expect(screen.queryByText('CustomPreset')).toBeNull()
    expect(screen.getByText('MapPreset')).toBeTruthy()
  })

  it('duplicates the hovered preset without loading the original', () => {
    const onLoad = vi.fn()
    const onDuplicate = vi.fn()
    render(
      <SavedPresetsGrid
        presets={[p('a', 'First'), p('b', 'Second')]}
        generator="maps"
        loadPreset={onLoad}
        deletePreset={vi.fn()}
        duplicatePreset={onDuplicate}
        toggleFavorite={vi.fn()}
        boundHotkeyFor={() => undefined}
      />,
    )
    const second = screen.getByText('Second').closest('[role="button"]') as HTMLElement
    fireEvent.click(within(second).getByRole('button', { name: 'Duplicate preset' }))
    expect(onDuplicate).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))
    expect(onLoad).not.toHaveBeenCalled()
  })
})
