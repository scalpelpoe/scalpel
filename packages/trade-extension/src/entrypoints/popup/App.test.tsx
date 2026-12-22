// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

describe('popup', () => {
  it('shows the version and one trade-site link per game', () => {
    render(<App version="1.2.3" checkLink={() => new Promise(() => {})} />)
    expect(screen.getByText('Version 1.2.3')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open the PoE1 trade site' }).getAttribute('href')).toBe(
      'https://www.pathofexile.com/trade',
    )
    expect(screen.getByRole('link', { name: 'Open the PoE2 trade site' }).getAttribute('href')).toBe(
      'https://pathofexile2.com/trade',
    )
  })

  it('says it is connected, as plain text', async () => {
    render(<App version="1.2.3" checkLink={async () => true} />)
    expect((await screen.findByText('Connected to Scalpel')).closest('a, button')).toBeNull()
  })

  it.each([
    ['answers no', async () => false],
    [
      'fails',
      async () => {
        throw new Error('no worker')
      },
    ],
  ])('links to the Scalpel site when the check %s', async (_, checkLink) => {
    render(<App version="1.2.3" checkLink={checkLink} />)
    expect((await screen.findByRole('link', { name: 'Works with the Scalpel app' })).getAttribute('href')).toBe(
      'https://scalpel.fourth.party',
    )
  })

  it('shows neither while it waits', () => {
    render(<App version="1.2.3" checkLink={() => new Promise(() => {})} />)
    expect(screen.queryByText('Connected to Scalpel')).toBeNull()
    expect(screen.queryByText('Works with the Scalpel app')).toBeNull()
  })

  it('has no Scalpel row on Firefox, and never asks', async () => {
    vi.stubEnv('FIREFOX', 'true')
    const checkLink = vi.fn(async () => true)
    const { container } = render(<App version="1.2.3" checkLink={checkLink} />)
    await new Promise((r) => setTimeout(r, 0))
    expect(checkLink).not.toHaveBeenCalled()
    expect(screen.queryByText('Connected to Scalpel')).toBeNull()
    // Only the two trade-site links: no placeholder either.
    expect(container.querySelector('nav')?.children).toHaveLength(2)
  })
})
