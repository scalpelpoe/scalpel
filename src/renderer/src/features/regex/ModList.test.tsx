// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ModList } from './ModList'

function renderList(badges?: Array<{ label: string; color: string; title?: string }>): HTMLElement {
  const { container } = render(
    <ModList
      grouped={[{ key: 'g', label: 'Group', color: '#fff', mods: [{ id: 1, text: 'Some mod', badges }] }]}
      selected={new Set<number>()}
      collapsed={new Set()}
      tabColor="#fff"
      selectedTint="transparent"
      toggle={() => {}}
      toggleCollapse={() => {}}
    />,
  )
  return container
}

describe('ModList badges', () => {
  it('renders every badge in order, with its hover title', () => {
    const container = renderList([
      { label: 'NM', color: 'red', title: 'Nightmare mod' },
      { label: 'S', color: 'grey', title: 'Suffix' },
    ])
    const badges = [...container.querySelectorAll('span[title]')]
    expect(badges.map((b) => [b.querySelector('[aria-hidden]')?.textContent, b.getAttribute('title')])).toEqual([
      ['NM', 'Nightmare mod'],
      ['S', 'Suffix'],
    ])
  })

  it('spells a titled badge out for screen readers', () => {
    const container = renderList([{ label: 'P', color: 'grey', title: 'Prefix' }])
    expect(container.querySelector('.sr-only')?.textContent).toBe('Prefix')
  })

  it('renders no badge when a row has none', () => {
    const container = renderList()
    expect(container.textContent).not.toMatch(/NM|\bP\b|\bS\b/)
  })
})

describe('ModList group headers', () => {
  it('are focusable buttons that report and toggle their expanded state from the keyboard', () => {
    const toggleCollapse = vi.fn()
    const { rerender } = render(
      <ModList
        grouped={[{ key: 'g', label: 'Group', color: '#fff', mods: [{ id: 1, text: 'Some mod' }] }]}
        selected={new Set<number>()}
        collapsed={new Set()}
        tabColor="#fff"
        selectedTint="transparent"
        toggle={() => {}}
        toggleCollapse={toggleCollapse}
      />,
    )
    const header = screen.getByRole('button', { name: /Group/ })
    expect(header).toHaveAttribute('tabindex', '0')
    expect(header).toHaveAttribute('aria-expanded', 'true')

    fireEvent.keyDown(header, { key: 'Enter' })
    fireEvent.keyDown(header, { key: ' ' })
    fireEvent.keyDown(header, { key: 'a' })
    expect(toggleCollapse.mock.calls).toEqual([['g'], ['g']])

    rerender(
      <ModList
        grouped={[{ key: 'g', label: 'Group', color: '#fff', mods: [{ id: 1, text: 'Some mod' }] }]}
        selected={new Set<number>()}
        collapsed={new Set(['g'])}
        tabColor="#fff"
        selectedTint="transparent"
        toggle={() => {}}
        toggleCollapse={toggleCollapse}
      />,
    )
    expect(screen.getByRole('button', { name: /Group/ })).toHaveAttribute('aria-expanded', 'false')
  })
})
