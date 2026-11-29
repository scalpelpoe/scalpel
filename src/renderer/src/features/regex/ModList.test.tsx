// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { ModList } from './ModList'

function renderList(badges?: Array<{ label: string; color: string; title?: string }>): HTMLElement {
  const { container } = render(
    <ModList
      grouped={[{ key: 'g', label: 'Group', color: '#fff', mods: [{ id: 1, text: 'Some mod', badges }] }]}
      selected={new Set()}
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
