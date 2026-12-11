// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { PresetColorPicker } from './PresetColorPicker'
import { PRESET_COLORS } from '../../shared/regex-preset-colors'

const open = (value?: string): ReturnType<typeof vi.fn> => {
  const onChange = vi.fn()
  render(<PresetColorPicker value={value} onChange={onChange} />)
  fireEvent.click(screen.getByTitle('Preset color'))
  return onChange
}

describe('PresetColorPicker', () => {
  it('shows a titled swatch per preset plus None and Custom', () => {
    open()
    expect(PRESET_COLORS).toHaveLength(13)
    for (const c of PRESET_COLORS) expect(screen.getByRole('button', { name: c.name })).toBeTruthy()
    expect(screen.getByText('None')).toBeTruthy()
    expect(screen.getByText('Custom')).toBeTruthy()
  })

  it('picks a swatch and closes', () => {
    const onChange = open()
    fireEvent.click(screen.getByRole('button', { name: 'Tan' }))
    expect(onChange).toHaveBeenCalledWith('#d2b48c')
    expect(screen.queryByText('Custom')).toBeNull()
  })

  it('custom color input reports the hex and keeps the menu open', () => {
    const onChange = open('#ef5350')
    const input = screen.getByLabelText('Custom color') as HTMLInputElement
    fireEvent.change(input, { target: { value: '#123456' } })
    expect(onChange).toHaveBeenCalledWith('#123456')
    expect(screen.getByText('Custom')).toBeTruthy()
  })
})
