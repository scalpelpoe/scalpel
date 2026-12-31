// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ContextMenu, type ContextMenuChoice } from './ContextMenu'

describe('ContextMenu', () => {
  const line = (over: Partial<ContextMenuChoice> = {}): ContextMenuChoice => ({
    label: 'For all Rings',
    value: true,
    isDefault: false,
    onChange: vi.fn(),
    onReset: vi.fn(),
    ...over,
  })

  it('shows headings and toggles that keep the menu open', () => {
    const onClose = vi.fn()
    const choice = line()
    render(<ContextMenu x={0} y={0} onClose={onClose} items={[{ heading: 'Tick by default' }, choice]} />)

    expect(screen.getByText('Tick by default')).toBeInTheDocument()
    const toggle = screen.getByRole('switch', { name: 'For all Rings' })
    expect(toggle).toBeChecked()
    fireEvent.click(toggle.firstElementChild!)
    expect(choice.onChange).toHaveBeenCalledExactlyOnceWith(false)
    fireEvent.click(screen.getByRole('button', { name: 'For all Rings: Back to default' }))
    expect(choice.onReset).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('says when a toggle only shows the default, with nothing to go back to', () => {
    render(<ContextMenu x={0} y={0} onClose={() => {}} items={[line({ isDefault: true })]} />)
    expect(screen.getByRole('switch')).toHaveAttribute('title', 'Current default')
    expect(screen.queryByRole('button', { name: /Back to default/ })).toBeNull()
  })

  it('closes from the button in its heading', () => {
    const onClose = vi.fn()
    render(<ContextMenu x={0} y={0} onClose={onClose} items={[{ heading: 'Tick by default' }]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('still closes after a plain item', () => {
    const onClose = vi.fn()
    const onClick = vi.fn()
    render(<ContextMenu x={0} y={0} onClose={onClose} items={[{ label: 'Forget', onClick }]} />)

    fireEvent.click(screen.getByRole('button', { name: 'Forget' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
