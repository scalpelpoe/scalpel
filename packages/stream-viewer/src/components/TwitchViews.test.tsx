// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeTwitch, jsonResponse, sampleHead, sampleSnapshot } from '../test-helpers'
import { MobileView, OverlayView, PanelView } from './TwitchViews'

function stubApi(head: () => Response = () => jsonResponse(sampleHead())) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url.includes('/heads/') ? head() : jsonResponse(sampleSnapshot()))),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('OverlayView', () => {
  it('opens the gear panel from the edge tab', async () => {
    stubApi()
    const twitch = fakeTwitch()
    render(<OverlayView ext={twitch.ext} />)
    act(() => twitch.authorize())
    expect(screen.queryByText('SampleExile')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'GEAR' }))
    expect(await screen.findByText('SampleExile')).toBeInTheDocument()
  })

  it('keeps the panel until the drawer has slid shut, then drops it', () => {
    vi.useFakeTimers()
    try {
      render(<OverlayView ext={fakeTwitch().ext} />)
      const tab = screen.getByRole('button', { name: 'GEAR' })
      expect(screen.queryByText('Loading gear...')).toBeNull()
      fireEvent.click(tab)
      expect(tab.parentElement).toHaveAttribute('data-open')
      expect(tab.parentElement).toContainElement(screen.getByText('Loading gear...'))
      fireEvent.click(tab)
      expect(tab.parentElement).not.toHaveAttribute('data-open')
      expect(screen.getByText('Loading gear...')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(280))
      expect(screen.queryByText('Loading gear...')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('fades the tab while the player controls are hidden', () => {
    stubApi()
    const twitch = fakeTwitch()
    render(<OverlayView ext={twitch.ext} />)
    act(() => twitch.context({ arePlayerControlsVisible: false }))
    expect(screen.getByRole('button', { name: 'GEAR' })).toHaveClass('ssv-dim')
  })

  it('says so when the channel has no Scalpel Stream profile', async () => {
    stubApi(() => jsonResponse({ error: 'not found' }, 404))
    const twitch = fakeTwitch()
    render(<OverlayView ext={twitch.ext} />)
    act(() => twitch.authorize())
    fireEvent.click(screen.getByRole('button', { name: 'GEAR' }))
    expect(await screen.findByText(/hasn't set up Scalpel Stream/)).toBeInTheDocument()
  })
})

describe('MobileView and PanelView', () => {
  it('render the gear without an edge tab', async () => {
    stubApi()
    const mobile = fakeTwitch()
    render(<MobileView ext={mobile.ext} />)
    act(() => mobile.authorize())
    expect(await screen.findByText('SampleExile')).toBeInTheDocument()
  })

  it('panel lists equipped items and respects the hidden state', async () => {
    stubApi(() => jsonResponse(sampleHead({ state: 'hidden' })))
    const panel = fakeTwitch()
    render(<PanelView ext={panel.ext} />)
    act(() => panel.authorize())
    expect(await screen.findByText(/hidden their gear/)).toBeInTheDocument()
  })

  it('panel expands a row into its card', async () => {
    stubApi()
    const panel = fakeTwitch()
    render(<PanelView ext={panel.ext} />)
    act(() => panel.authorize())
    fireEvent.click(await screen.findByText('Grim Veil'))
    expect(screen.getByRole('tooltip')).toHaveTextContent('+62 to maximum Energy Shield')
  })
})

describe('a missed Twitch handshake', () => {
  afterEach(() => vi.useRealTimers())

  it('reloads the extension when Twitch never sends the channel', () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    render(<OverlayView ext={fakeTwitch().ext} reload={reload} />)
    act(() => vi.advanceTimersByTime(9_999))
    expect(reload).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('leaves the extension alone once the channel is known', () => {
    vi.useFakeTimers()
    stubApi()
    const reload = vi.fn()
    const twitch = fakeTwitch()
    render(<OverlayView ext={twitch.ext} reload={reload} />)
    act(() => twitch.authorize())
    act(() => vi.advanceTimersByTime(60_000))
    expect(reload).not.toHaveBeenCalled()
  })
})
