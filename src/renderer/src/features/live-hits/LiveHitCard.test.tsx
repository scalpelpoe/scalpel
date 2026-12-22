// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TradeActionResult } from '@shared/types'
import { LiveHitCard } from './LiveHitCard'
import { testHit } from './test-hit'

const api = {
  liveHitAct: vi.fn<(key: string) => Promise<TradeActionResult>>(),
  poeLogin: vi.fn<() => Promise<void>>(),
  poeCheckAuth: vi.fn<() => Promise<unknown>>(),
}
const onAct = vi.fn()
const noop = (): void => {}
const opened = async (): Promise<boolean> => true

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}
const settle = () => act(async () => {})
const button = (name: string) => screen.getByRole('button', { name })
const card = (over: Parameters<typeof testHit>[0] = {}) => (
  <LiveHitCard hit={testHit(over)} onAct={onAct} onOpen={opened} />
)

beforeEach(() => {
  vi.resetAllMocks()
  api.liveHitAct.mockResolvedValue({ status: 'success' })
  api.poeLogin.mockResolvedValue(undefined)
  api.poeCheckAuth.mockResolvedValue({ loggedIn: true })
  Object.assign(window, { api })
})
afterEach(cleanup)

describe('LiveHitCard', () => {
  it('instant shows Travel to Hideout, in-person shows Whisper', () => {
    const { rerender } = render(card({ instant: true }))
    button('Travel to Hideout')
    rerender(card({ instant: false }))
    button('Whisper')
  })

  it('logged out shows Log in to trade and calls poeLogin', async () => {
    const login = deferred<void>()
    api.poeLogin.mockReturnValue(login.promise)
    const { rerender } = render(card({ loggedIn: false }))
    fireEvent.click(button('Log in to trade'))
    fireEvent.click(button('Log in to trade'))
    expect(api.poeLogin).toHaveBeenCalledTimes(1)
    expect(api.poeCheckAuth).not.toHaveBeenCalled()
    expect(onAct).toHaveBeenLastCalledWith({ status: 'pending' })

    login.resolve()
    await settle()
    // Without this check the app wouldn't notice the login.
    expect(api.poeCheckAuth).toHaveBeenCalledTimes(1)
    expect(onAct).toHaveBeenLastCalledWith(null)
    expect(api.liveHitAct).not.toHaveBeenCalled()

    rerender(card({ loggedIn: true }))
    button('Travel to Hideout')
  })

  it('two cards share one login window', async () => {
    const login = deferred<void>()
    api.poeLogin.mockReturnValue(login.promise)
    render(
      <>
        {card({ id: 'a', loggedIn: false })}
        {card({ id: 'b', loggedIn: false })}
      </>,
    )
    for (const b of screen.getAllByRole('button', { name: 'Log in to trade' })) fireEvent.click(b)
    expect(api.poeLogin).toHaveBeenCalledTimes(1)
    login.resolve()
    await settle()
    expect(api.poeCheckAuth).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getAllByRole('button', { name: 'Log in to trade' })[1])
    expect(api.poeLogin).toHaveBeenCalledTimes(2)
    await settle()
  })

  it('a second click while pending does nothing', async () => {
    const answer = deferred<TradeActionResult>()
    api.liveHitAct.mockReturnValue(answer.promise)
    render(card())
    fireEvent.click(button('Travel to Hideout'))
    fireEvent.click(button('Traveling...'))
    expect(api.liveHitAct).toHaveBeenCalledTimes(1)
    expect(api.liveHitAct).toHaveBeenCalledWith('poe1:hit-1')

    answer.resolve({ status: 'success' })
    await settle()
    button('Success')
    expect(onAct.mock.calls).toEqual([[{ status: 'pending' }], [{ status: 'success' }]])
  })

  it('shows why an action failed as text', async () => {
    api.liveHitAct.mockResolvedValue({ status: 'failed', message: 'It is gone' })
    render(card({ matched: [{ text: '+90 to maximum Life', kind: 'explicit' }] }))
    fireEvent.click(button('Travel to Hideout'))
    await settle()
    button('Failed')
    // It covers the matched lines, which keep their height: it must not push the cards below.
    const text = screen.getByText('It is gone')
    expect(text.className).toContain('pointer-events-none')
    expect(text.className).toContain('absolute')
    expect(screen.getByText('+90 to maximum Life').closest('.invisible')).not.toBeNull()
    // The box may cut a long reason off. The button's tooltip has all of it.
    expect(button('Failed').title).toBe('It is gone')
  })

  it('asks for a second click when the listing is in demand', async () => {
    api.liveHitAct.mockResolvedValueOnce({ status: 'in-demand' })
    render(card({ instant: false }))
    fireEvent.click(button('Whisper'))
    await settle()
    fireEvent.click(button('In demand: click again'))
    await settle()
    button('Whisper Sent')
    expect(api.liveHitAct).toHaveBeenCalledTimes(2)
  })

  it('fails cleanly when the call itself breaks', async () => {
    api.liveHitAct.mockRejectedValue(new Error('no handler'))
    render(card())
    fireEvent.click(button('Travel to Hideout'))
    await settle()
    button('Failed')
  })

  it('leaves out the seller and the listing time', () => {
    const { container } = render(card({ indexed: new Date().toISOString() }))
    expect(container.textContent).not.toMatch(/Seller|listed/)
  })

  it('shows matched lines only when set', () => {
    const { rerender } = render(card({ matched: [{ text: '+90 to maximum Life', kind: 'explicit' }] }))
    screen.getByText('+90 to maximum Life')
    rerender(card())
    expect(screen.queryByText('+90 to maximum Life')).toBeNull()
  })

  it('counts the lines past the first 6', () => {
    const matched = Array.from({ length: 8 }, (_, i) => ({ text: `line ${i + 1}`, kind: 'explicit' }))
    render(card({ matched }))
    screen.getByText('line 6')
    expect(screen.queryByText('line 7')).toBeNull()
    screen.getByText('+2 more')
  })

  it('heads a nameless item with its base type, once', () => {
    render(card({ name: '', baseType: 'Hubris Circlet', rarity: 'Normal' }))
    expect(screen.getAllByText('Hubris Circlet')).toHaveLength(1)
  })

  it('renders markup in an item name as text', () => {
    render(card({ name: '<img src=x onerror=alert(1)>' }))
    screen.getByText('<img src=x onerror=alert(1)>')
  })

  it('takes away art that fails to load', () => {
    const { container } = render(card({ art: 'https://web.poecdn.com/x.png', price: null }))
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(container.querySelector('img')).toBeNull()
  })

  it('has a Dismiss button only when it can be dismissed', () => {
    const onDismiss = vi.fn()
    const { rerender } = render(<LiveHitCard hit={testHit()} onAct={noop} onOpen={opened} onDismiss={onDismiss} />)
    fireEvent.click(button('Dismiss'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    rerender(<LiveHitCard hit={testHit()} onAct={noop} onOpen={opened} />)
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  })

  it('a double click on Open in trade opens one tab', async () => {
    const answer = deferred<boolean>()
    const onOpen = vi.fn(() => answer.promise)
    render(<LiveHitCard hit={testHit()} onAct={noop} onOpen={onOpen} />)
    fireEvent.click(button('Open in trade'), { detail: 1 })
    fireEvent.click(button('Open in trade'), { detail: 1 })
    expect(onOpen).toHaveBeenCalledTimes(1)
    answer.resolve(true)
    await settle()
    // The browser can answer between the two clicks.
    fireEvent.click(button('Open in trade'), { detail: 2 })
    expect(onOpen).toHaveBeenCalledTimes(1)
    fireEvent.click(button('Open in trade'), { detail: 1 })
    expect(onOpen).toHaveBeenCalledTimes(2)
    await settle()
  })

  it('the action button keeps its width whatever it says', async () => {
    api.liveHitAct.mockResolvedValue({ status: 'in-demand' })
    render(card())
    // It fills the line, whatever its label.
    const width = (name: string) => button(name).className.match(/flex-1 basis-0/)?.[0]
    const before = width('Travel to Hideout')
    expect(before).toBeDefined()
    fireEvent.click(button('Travel to Hideout'))
    await settle()
    expect(width('In demand: click again')).toBe(before)
  })

  it('opens the search from Open in trade, and says when it could not', async () => {
    const onOpen = vi.fn(opened)
    render(<LiveHitCard hit={testHit()} onAct={noop} onOpen={onOpen} />)
    fireEvent.click(button('Open in trade'))
    await settle()
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("Couldn't open that search.")).toBeNull()

    onOpen.mockResolvedValueOnce(false)
    fireEvent.click(button('Open in trade'))
    await settle()
    screen.getByText("Couldn't open that search.")
    // The next try clears it.
    fireEvent.click(button('Open in trade'))
    await settle()
    expect(screen.queryByText("Couldn't open that search.")).toBeNull()
  })
})
