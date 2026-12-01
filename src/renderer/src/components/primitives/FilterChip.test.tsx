// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { FilterChip } from './FilterChip'

describe('FilterChip', () => {
  it('is a focusable button that reports whether it is on', () => {
    const onClick = vi.fn()
    const { rerender } = render(<FilterChip label="Danger" active={false} onClick={onClick} title="Group by danger" />)
    const chip = screen.getByRole('button', { name: 'Danger' })
    expect(chip).toHaveAttribute('type', 'button')
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    expect(chip).toHaveAttribute('title', 'Group by danger')
    chip.focus()
    expect(chip).toHaveFocus()

    fireEvent.click(chip)
    expect(onClick).toHaveBeenCalledTimes(1)

    rerender(<FilterChip label="Danger" active onClick={onClick} />)
    expect(screen.getByRole('button', { name: 'Danger' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('is natively disabled and ignores clicks when disabled', () => {
    const onClick = vi.fn()
    render(<FilterChip label="Load" active={false} disabled onClick={onClick} />)
    const chip = screen.getByRole('button', { name: 'Load' })
    expect(chip).toBeDisabled()
    fireEvent.click(chip)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('leaves aria-pressed off an action chip that has no on/off state', () => {
    render(<FilterChip label="Start New" onClick={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Start New' })).not.toHaveAttribute('aria-pressed')
  })

  it('leaves aria-pressed off a ternary chip, whose badge carries the state', () => {
    render(<FilterChip label="Corrupted" state="yes" onChange={vi.fn()} />)
    const chip = screen.getByRole('button', { name: /Corrupted/ })
    expect(chip).not.toHaveAttribute('aria-pressed')
    expect(chip).toHaveTextContent('Yes')
  })
})
