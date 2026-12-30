// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Toggle } from './Toggle'

describe('Toggle', () => {
  it('uses contrasting thumb background when checked', () => {
    const { container } = render(<Toggle checked onChange={vi.fn()} />)
    const track = container.firstElementChild as HTMLElement
    const thumb = track.firstElementChild as HTMLElement

    expect(track.style.background).toBe('var(--accent)')
    expect(thumb.style.background).toBe('var(--bg-solid)')
    expect(thumb.className).not.toContain('bg-white')
  })

  it('keeps white thumb when unchecked', () => {
    const { container } = render(<Toggle checked={false} onChange={vi.fn()} />)
    const track = container.firstElementChild as HTMLElement
    const thumb = track.firstElementChild as HTMLElement

    expect(thumb.style.background).toBe('rgb(255, 255, 255)')
    expect(track.style.background).toBe('rgba(255, 255, 255, 0.1)')
  })
})
