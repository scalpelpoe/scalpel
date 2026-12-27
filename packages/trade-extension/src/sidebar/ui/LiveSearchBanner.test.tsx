// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sidebar } from '../Sidebar'
import type { SidebarEnv } from '../env'
import { makeStoryEnv, POE1_URL } from '../story-env'
import { parseTradeLocation } from '../../site/location'

const LIVE_URL = `${POE1_URL}/live`
const SLUG = parseTradeLocation(LIVE_URL)?.slug as string
const ON = 'Connected to Scalpel. New listings from this search show in game.'
const OFF = "Scalpel doesn't show listings from this live search."

const muted = (env: SidebarEnv) => env.settings.getState().settings.liveMuted
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

describe('live search banner', () => {
  it('shows the unmuted text and Mute', async () => {
    render(<Sidebar env={makeStoryEnv({ url: LIVE_URL })} />)
    expect(await screen.findByText(ON)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mute' })).toBeTruthy()
  })

  it('says when Scalpel is not connected, with nothing to mute, and notices once it is', async () => {
    vi.useFakeTimers()
    try {
      let up = false
      render(<Sidebar env={{ ...makeStoryEnv({ url: LIVE_URL }), isLinked: async () => up }} />)
      expect(screen.getByText('Looking for Scalpel...')).toBeTruthy()
      await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
      expect(screen.getByText(/^Not connected to Scalpel\. .*Start Scalpel/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Mute' })).toBeNull()
      up = true
      await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)))
      expect(screen.getByText(ON)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Mute' })).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('counts a failed check as not connected', async () => {
    const isLinked = () => Promise.reject(new Error('extension was updated'))
    render(<Sidebar env={{ ...makeStoryEnv({ url: LIVE_URL }), isLinked }} />)
    expect(await screen.findByText(/^Not connected to Scalpel/)).toBeTruthy()
  })

  it('Mute adds the slug to liveMuted, Unmute removes it', async () => {
    const env = makeStoryEnv({ url: LIVE_URL })
    env.settings.getState().update({ liveMuted: ['other'] })
    render(<Sidebar env={env} />)
    click('Mute')
    expect(muted(env)).toEqual(['other', SLUG])
    expect(screen.getByText(OFF)).toBeTruthy()
    click('Unmute')
    expect(muted(env)).toEqual(['other'])
    expect(await screen.findByText(ON)).toBeTruthy()
  })

  it('the list keeps the newest 200', () => {
    const env = makeStoryEnv({ url: LIVE_URL })
    env.settings.getState().update({ liveMuted: Array.from({ length: 200 }, (_, i) => `s${i}`) })
    render(<Sidebar env={env} />)
    click('Mute')
    expect(muted(env)).toHaveLength(200)
    expect(muted(env)[0]).toBe('s1')
    expect(muted(env).at(-1)).toBe(SLUG)
  })

  it("can't be switched while the settings are read-only", async () => {
    const env = makeStoryEnv({ url: LIVE_URL })
    env.settings.setState({ readOnly: true })
    render(<Sidebar env={env} />)
    expect(screen.getByRole('button', { name: 'Mute' })).toHaveProperty('disabled', true)
    click('Mute')
    expect(muted(env)).toEqual([])
    expect(await screen.findByText(ON)).toBeTruthy()
  })

  it("not shown on a search that isn't live", () => {
    render(<Sidebar env={makeStoryEnv({ url: POE1_URL })} />)
    expect(screen.queryByText(ON)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mute' })).toBeNull()
  })

  it('comes and goes as live is turned on and off', async () => {
    let url = POE1_URL
    const routes = new Set<() => void>()
    const env: SidebarEnv = {
      ...makeStoryEnv(),
      getLocation: () => parseTradeLocation(url),
      subscribe: (cb) => {
        routes.add(cb)
        return () => void routes.delete(cb)
      },
    }
    render(<Sidebar env={env} />)
    const go = (to: string) =>
      act(() => {
        url = to
        for (const cb of routes) cb()
      })
    expect(screen.queryByText(ON)).toBeNull()
    go(LIVE_URL)
    expect(await screen.findByText(ON)).toBeTruthy()
    go(POE1_URL)
    expect(screen.queryByText(ON)).toBeNull()
  })
})
