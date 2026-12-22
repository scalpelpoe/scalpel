// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Sidebar } from './Sidebar'
import { Changelog } from './pages/AboutPage'
import { makeStoryEnv } from './story-env'

afterEach(cleanup)

describe('AboutPage', () => {
  it('shows the version, the Better Trading credit and the source link', () => {
    render(<Sidebar env={makeStoryEnv({ page: 'about' })} />)
    expect(screen.getByText(/^Version \d+\.\d+\.\d+/)).toBeTruthy()
    expect(screen.getByText(/uses Better Trading \(MIT\)/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Get Scalpel' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /better-trading/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Source code' }).getAttribute('href')).toMatch(/^https:\/\/github\.com\//)
  })

  it('renders the shipped changelog with the 0.1.0 entry', () => {
    render(<Sidebar env={makeStoryEnv({ page: 'about' })} />)
    expect(screen.getByRole('heading', { name: '0.1.0' })).toBeTruthy()
    expect(screen.getByText('First release')).toBeTruthy()
  })

  it('renders changelog text as text nodes, never as markup', () => {
    const { container } = render(<Changelog source={'## 9.9\n- <img src=x onerror=alert(1)> **b**'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('li')?.textContent).toBe('<img src=x onerror=alert(1)> **b**')
  })
})
