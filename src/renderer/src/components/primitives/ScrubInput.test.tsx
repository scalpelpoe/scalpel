// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScrubInput } from './ScrubInput'

function open(value: number | null) {
  const onChange = vi.fn()
  render(<ScrubInput label="Life max" value={value} defaultValue={120} placeholder="max" onChange={onChange} />)
  fireEvent.click(screen.getByRole('button', { name: /Life max/ }))
  return { onChange, input: screen.getByRole('spinbutton', { name: 'Life max' }) }
}

describe('ScrubInput editing', () => {
  afterEach(cleanup)

  it('suggests the default without setting it, and Escape leaves the field empty', () => {
    const { onChange, input } = open(null)
    expect(input).toHaveValue(120)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Life max max' })).toBeVisible()
  })

  it('Escape drops what was typed over an existing value', () => {
    const { onChange, input } = open(80)
    fireEvent.change(input, { target: { value: '95' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onChange).not.toHaveBeenCalled()
  })

  it.each([
    ['Enter', (input: HTMLElement) => fireEvent.keyDown(input, { key: 'Enter' })],
    ['clicking away', (input: HTMLElement) => fireEvent.blur(input)],
  ])('%s keeps the default', (_name, commit) => {
    const { onChange, input } = open(null)
    commit(input)
    expect(onChange).toHaveBeenCalledExactlyOnceWith(120)
  })
})
