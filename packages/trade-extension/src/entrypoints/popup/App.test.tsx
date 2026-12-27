// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

describe('popup on Firefox', () => {
  const DATA = { data_collection: ['websiteContent'] }
  const setup = (has: boolean, answer = true) => {
    vi.stubEnv('FIREFOX', 'true')
    const request = vi.fn(async () => answer)
    vi.stubGlobal('chrome', { permissions: { contains: vi.fn(async () => has), request } })
    const checkLink = vi.fn(async () => false)
    render(<App version="1.2.3" checkLink={checkLink} />)
    return { request, checkLink }
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('asks Firefox from the click, and only then looks for Scalpel', async () => {
    const { request, checkLink } = setup(false)
    // Scalpel is asking, so the check has no answer yet.
    checkLink.mockReturnValue(new Promise(() => {}))
    fireEvent.click(await screen.findByRole('button', { name: 'Connect to Scalpel' }))
    // In the same tick: Firefox refuses it once the click is over.
    expect(request).toHaveBeenCalledExactlyOnceWith(DATA)
    expect(checkLink).not.toHaveBeenCalled()
    expect(await screen.findByText('Start Scalpel. If it asks about Firefox, click Allow.')).toBeTruthy()
    expect(checkLink).toHaveBeenCalled()
  })

  it('keeps the button when the user says no', async () => {
    const { checkLink } = setup(false, false)
    fireEvent.click(await screen.findByRole('button', { name: 'Connect to Scalpel' }))
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Connect to Scalpel' })).toBeTruthy()
    expect(checkLink).not.toHaveBeenCalled()
  })

  it('turns to connected once the user clicks Allow in Scalpel', async () => {
    vi.useFakeTimers()
    const { checkLink } = setup(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.queryByText('Connected to Scalpel')).toBeNull()
    checkLink.mockResolvedValue(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(screen.getByText('Connected to Scalpel')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(checkLink).toHaveBeenCalledTimes(2)
  })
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
  ])('says it is not connected, with what to do, when the check %s', async (_, checkLink) => {
    render(<App version="1.2.3" checkLink={checkLink} />)
    expect((await screen.findByText('Not connected to Scalpel')).closest('a, button')).toBeNull()
    expect(screen.getByText('Start Scalpel, or check Settings > Trade in the app.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Get Scalpel' }).getAttribute('href')).toBe('https://scalpel.fourth.party')
  })

  it('shows neither while it waits', () => {
    render(<App version="1.2.3" checkLink={() => new Promise(() => {})} />)
    expect(screen.queryByText('Connected to Scalpel')).toBeNull()
    expect(screen.queryByText('Not connected to Scalpel')).toBeNull()
  })
})
