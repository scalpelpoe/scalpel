// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveCardEvent, LiveHit, LiveHitsState } from '@shared/contracts/trade-link'
import type { TradeActionResult } from '@shared/types'
import { playChime } from '../features/live-hits/chime'
import { testHit } from '../features/live-hits/test-hit'
import { App } from './App'

vi.mock('../features/live-hits/chime', () => ({ playChime: vi.fn() }))

let sendCards: (e: LiveCardEvent) => void
let sendState: (s: LiveHitsState) => void
let gameLeft: () => void
let settings: Record<string, unknown>
const api = {
  onLiveCards: vi.fn(),
  onLiveHitsState: vi.fn(),
  onLiveNotifyGameLeft: vi.fn(),
  liveNotifyReady: vi.fn(),
  liveNotifySetVisible: vi.fn(),
  liveNotifySetContentHeight: vi.fn(),
  liveNotifyHandFocus: vi.fn(),
  liveNotifyDrag: vi.fn(),
  liveHitAct: vi.fn<(key: string) => Promise<TradeActionResult>>(),
  liveHitOpen: vi.fn<(key: string) => Promise<boolean>>(),
  liveNotifyPointerInside: vi.fn<() => Promise<boolean>>(),
  poeLogin: vi.fn<() => Promise<void>>(),
  poeCheckAuth: vi.fn<() => Promise<unknown>>(),
  getSettings: vi.fn(),
}

const hits = (n: number, from = 1): LiveHit[] =>
  Array.from({ length: n }, (_, i) => testHit({ id: `h${from + i}`, name: `Item ${from + i}` }))
const cards = (list: LiveHit[], more = 0) => act(async () => sendCards({ hits: list, more }))
/** In steps of a second at most: React sets the next timer only between them. */
const wait = async (ms: number) => {
  for (let left = ms; left > 0; left -= 1000) {
    await act(async () => vi.advanceTimersByTime(Math.min(left, 1000)))
  }
}
const names = () => screen.queryAllByText(/^Item \d+$/).map((e) => e.textContent)
const cardOf = (name: string) => screen.getByText(name).closest('[data-live-card]') as HTMLElement
const lastVisible = () => api.liveNotifySetVisible.mock.lastCall?.[0]

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  )
  settings = { liveNotifySound: true, liveNotifyVolume: 70 }
  api.getSettings.mockImplementation(async () => settings)
  api.liveHitAct.mockResolvedValue({ status: 'success' })
  api.liveHitOpen.mockResolvedValue(true)
  api.liveNotifyPointerInside.mockResolvedValue(true)
  api.poeCheckAuth.mockResolvedValue({ loggedIn: true })
  api.onLiveCards.mockImplementation((cb) => {
    sendCards = cb
    return () => {}
  })
  api.onLiveHitsState.mockImplementation((cb) => {
    sendState = cb
    return () => {}
  })
  api.onLiveNotifyGameLeft.mockImplementation((cb) => {
    gameLeft = cb
    return () => {}
  })
  Object.assign(window, { api })
  render(<App />)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('card queue', () => {
  it('shows the newest 3 and +N more', async () => {
    await cards(hits(5))
    expect(names()).toEqual(['Item 1', 'Item 2', 'Item 3'])
    screen.getByText('+2 more')
  })

  it('counts the results the browser left out', async () => {
    await cards(hits(2), 4)
    expect(names()).toHaveLength(2)
    screen.getByText('+4 more')
    await wait(8000)
    expect(screen.queryByText(/more$/)).toBeNull()
  })

  it('puts a newer event on top', async () => {
    await cards(hits(2))
    await cards(hits(2, 3))
    expect(names()).toEqual(['Item 3', 'Item 4', 'Item 1'])
    screen.getByText('+1 more')
  })

  it('a card closes after 8 s', async () => {
    await cards(hits(1))
    await wait(7999)
    expect(names()).toHaveLength(1)
    await wait(1)
    expect(names()).toHaveLength(0)
  })

  it('a queued card gets its 8 s once it shows', async () => {
    await cards(hits(4))
    await wait(8000)
    expect(names()).toEqual(['Item 4'])
    await wait(7999)
    expect(names()).toEqual(['Item 4'])
    await wait(1)
    expect(names()).toEqual([])
  })

  it('holds 10 cards, and only counts the rest', async () => {
    await cards(hits(10, 11))
    await cards(hits(3))
    screen.getByText('+10 more')
    // 13 results: 10 cards in rounds of 3, 3, 3 and 1. The last 3 never show.
    await wait(24_000)
    expect(names()).toHaveLength(1)
    screen.getByText('+3 more')
    await wait(8000)
    expect(names()).toHaveLength(0)
    await cards(hits(1, 40))
    expect(screen.queryByText(/more$/)).toBeNull()
  })

  it('hover pauses the timer', async () => {
    await cards(hits(2))
    await wait(7000)
    fireEvent.mouseEnter(cardOf('Item 1'))
    await wait(5000)
    fireEvent.mouseLeave(cardOf('Item 1'))
    // Only the card under the pointer had its time paused.
    expect(names()).toEqual(['Item 1'])
    await wait(7999)
    expect(names()).toEqual(['Item 1'])
    await wait(1)
    expect(names()).toEqual([])
  })

  it("a pointer the game took along doesn't keep a card up", async () => {
    await cards(hits(1))
    fireEvent.mouseEnter(cardOf('Item 1'))
    await act(async () => gameLeft())
    await wait(8000)
    expect(names()).toEqual([])
  })

  it('drops cards that ran out while their timers were asleep', async () => {
    await cards(hits(1))
    const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 60_000)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(names()).toEqual([])
    clock.mockRestore()
  })

  it('dismiss removes it', async () => {
    await cards(hits(2))
    fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[0])
    expect(names()).toEqual(['Item 2'])
    expect(api.liveNotifyHandFocus).toHaveBeenCalled()
  })
})

describe('while the pointer is over the cards', () => {
  /** Every place in the list: the card's name, or the height of the gap a dismissed one left. */
  const places = () =>
    [...(document.querySelector('[data-live-stack]')?.children ?? [])].map(
      (el) => el.textContent?.match(/Item \d+?(?=Two-Stone)/)?.[0] ?? (el as HTMLElement).style.height,
    )
  const dismiss = (i: number) => fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[i])

  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ height: 90 } as DOMRect)
  })
  afterEach(() => {
    vi.mocked(Element.prototype.getBoundingClientRect).mockRestore()
  })

  it('nothing moves, and the list settles in one step after', async () => {
    await cards(hits(5))
    fireEvent.mouseEnter(cardOf('Item 3'))
    await wait(20_000)
    expect(places()).toEqual(['Item 1', 'Item 2', 'Item 3'])
    fireEvent.mouseLeave(cardOf('Item 3'))
    expect(places()).toEqual(['Item 3', 'Item 4', 'Item 5'])
    await wait(7999)
    expect(places()).toEqual(['Item 3', 'Item 4', 'Item 5'])
    await wait(1)
    expect(places()).toEqual([])
  })

  it("moving on to another card doesn't let go, and an expired one isn't renewed", async () => {
    await cards(hits(2))
    fireEvent.mouseEnter(cardOf('Item 2'))
    await wait(9000)
    fireEvent.mouseOut(cardOf('Item 2'), { relatedTarget: cardOf('Item 1') })
    fireEvent.mouseOver(cardOf('Item 1'), { relatedTarget: cardOf('Item 2') })
    expect(places()).toEqual(['Item 1', 'Item 2'])
    fireEvent.mouseLeave(cardOf('Item 1'))
    expect(places()).toEqual(['Item 2'])
  })

  it('a hit arriving while a card is hovered joins after the pointer leaves', async () => {
    await cards(hits(1))
    fireEvent.mouseEnter(cardOf('Item 1'))
    await cards(hits(1, 2))
    expect(places()).toEqual(['Item 1'])
    expect(playChime).toHaveBeenCalledTimes(2)
    screen.getByText('+1 more')
    fireEvent.mouseLeave(cardOf('Item 1'))
    expect(places()).toEqual(['Item 2', 'Item 1'])
  })

  it('a double click on Dismiss dismisses one', async () => {
    await cards(hits(4))
    fireEvent.mouseEnter(cardOf('Item 1'))
    dismiss(0)
    // The second click lands on the gap.
    expect(places()).toEqual(['90px', 'Item 2', 'Item 3'])
    fireEvent.mouseLeave(cardOf('Item 2'))
    expect(places()).toEqual(['Item 2', 'Item 3', 'Item 4'])
  })

  it('dismissing the last card closes the window', async () => {
    await cards(hits(1))
    fireEvent.mouseEnter(cardOf('Item 1'))
    dismiss(0)
    expect(lastVisible()).toBe(false)
    await cards(hits(1, 2))
    expect(places()).toEqual(['Item 2'])
    await wait(8000)
    expect(lastVisible()).toBe(false)
  })

  it('lets go when main says the pointer is gone, though no leave event came', async () => {
    await cards(hits(5))
    fireEvent.mouseEnter(cardOf('Item 1'))
    await wait(10_000)
    expect(places()).toEqual(['Item 1', 'Item 2', 'Item 3'])
    api.liveNotifyPointerInside.mockResolvedValue(false)
    expect(api.liveNotifyHandFocus).not.toHaveBeenCalled()
    await wait(1000)
    expect(places()).toEqual(['Item 1', 'Item 4', 'Item 5'])
    // As on a normal leave.
    expect(api.liveNotifyHandFocus).toHaveBeenCalledTimes(1)
    await wait(8000)
    expect(places()).toEqual([])
  })

  it('holds still again when the pointer was here all along', async () => {
    await cards(hits(2))
    fireEvent.mouseEnter(cardOf('Item 1'))
    // Alt-tab and back, without moving the mouse.
    await act(async () => gameLeft())
    fireEvent.mouseMove(cardOf('Item 1'))
    await cards(hits(1, 3))
    expect(places()).toEqual(['Item 1', 'Item 2'])
  })

  it('a mouse move over a card counts as hovering it, when no enter event came', async () => {
    await cards(hits(2))
    fireEvent.mouseEnter(cardOf('Item 1'))
    await act(async () => gameLeft())
    await wait(5000)
    fireEvent.mouseMove(cardOf('Item 1'))
    await wait(5000)
    fireEvent.mouseLeave(cardOf('Item 1'))
    // Item 2 ran out meanwhile. Item 1 gets its 8 s again.
    expect(places()).toEqual(['Item 1'])
    await wait(7999)
    expect(places()).toEqual(['Item 1'])
    await wait(1)
    expect(places()).toEqual([])
  })

  it('lets go when the check itself fails', async () => {
    await cards(hits(1))
    fireEvent.mouseEnter(cardOf('Item 1'))
    api.liveNotifyPointerInside.mockRejectedValue(new Error('gone'))
    await wait(9000)
    expect(places()).toEqual([])
  })
})

describe('dragging', () => {
  const phases = () => api.liveNotifyDrag.mock.calls.map(([p]) => p)
  const at = (screenX: number, screenY: number) => ({ button: 0, buttons: 1, pointerId: 1, screenX, screenY })
  const card = () => cardOf('Item 1')

  it('any part of a card moves the window, and a plain click does not', async () => {
    await cards(hits(1))
    fireEvent.pointerDown(card(), at(100, 100))
    fireEvent.pointerMove(card(), at(102, 101))
    fireEvent.pointerUp(card(), at(102, 101))
    expect(phases()).toEqual([])
    fireEvent.pointerDown(card(), at(100, 100))
    fireEvent.pointerMove(card(), at(110, 100))
    fireEvent.pointerMove(card(), at(120, 100))
    fireEvent.pointerUp(card(), at(120, 100))
    expect(phases()).toEqual(['start', 'move', 'move', 'end'])
    fireEvent.pointerMove(card(), at(150, 100))
    expect(phases()).toHaveLength(4)
  })

  it('not from a button', async () => {
    await cards(hits(1))
    const button = screen.getByRole('button', { name: 'Dismiss' })
    fireEvent.pointerDown(button, at(100, 100))
    fireEvent.pointerMove(button, at(150, 100))
    expect(phases()).toEqual([])
  })

  it('ends when the system takes the pointer', async () => {
    await cards(hits(1))
    fireEvent.pointerDown(card(), at(100, 100))
    fireEvent.pointerMove(card(), at(150, 100))
    fireEvent.pointerCancel(card(), at(150, 100))
    expect(phases().at(-1)).toBe('end')
  })
})

describe('actions', () => {
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const leaveWindow = () => fireEvent.mouseLeave(document)

  it('a card stays up while its action runs, and 8 s after the outcome', async () => {
    let answer!: (r: TradeActionResult) => void
    api.liveHitAct.mockReturnValue(
      new Promise((r) => {
        answer = r
      }),
    )
    await cards(hits(1))
    fireEvent.click(screen.getByRole('button', { name: 'Travel to Hideout' }))
    expect(api.liveNotifyHandFocus).toHaveBeenCalledTimes(1)
    await wait(20_000)
    // Newer results don't push it out either.
    await cards(hits(3, 11))
    expect(names()).toEqual(['Item 11', 'Item 12', 'Item 1'])
    await act(async () => answer({ status: 'failed', message: 'Sold' }))
    await wait(7999)
    screen.getByText('Sold')
    await wait(1)
    expect(screen.queryByText('Sold')).toBeNull()
  })

  it('opening the search leaves the keyboard to the browser', async () => {
    await cards(hits(1))
    fireEvent.click(screen.getByRole('button', { name: 'Open in trade' }))
    expect(api.liveHitOpen).toHaveBeenCalledWith('poe1:h1')
    leaveWindow()
    expect(api.liveNotifyHandFocus).not.toHaveBeenCalled()
    // The next visit to the cards is a new one.
    fireEvent.mouseEnter(cardOf('Item 1'))
    leaveWindow()
    expect(api.liveNotifyHandFocus).toHaveBeenCalledTimes(1)
  })

  it('a search that did not open gives the keyboard back', async () => {
    api.liveHitOpen.mockResolvedValue(false)
    await cards(hits(1))
    click('Open in trade')
    await act(async () => {})
    screen.getByText("Couldn't open that search.")
    expect(api.liveNotifyHandFocus).toHaveBeenCalledTimes(1)
  })

  it('the login keeps the keyboard until its window has closed', async () => {
    let closed!: () => void
    api.poeLogin.mockReturnValue(
      new Promise((r) => {
        closed = r
      }),
    )
    await cards(hits(1).map((x) => ({ ...x, loggedIn: false })))
    click('Log in to trade')
    leaveWindow()
    expect(api.liveNotifyHandFocus).not.toHaveBeenCalled()
    await act(async () => closed())
    expect(api.liveNotifyHandFocus).toHaveBeenCalledTimes(1)
  })
})

describe('state events', () => {
  it('update the login on the cards that are up', async () => {
    const list = hits(1).map((x) => ({ ...x, loggedIn: false }))
    await cards(list)
    screen.getByRole('button', { name: 'Log in to trade' })
    await act(async () => sendState({ hits: hits(1), unseen: 0 }))
    screen.getByRole('button', { name: 'Travel to Hideout' })
  })

  it('update the login on a card whose hit is no longer in the list', async () => {
    await cards(hits(1).map((x) => ({ ...x, loggedIn: false })))
    await act(async () => sendState({ hits: hits(20, 100), unseen: 0 }))
    screen.getByRole('button', { name: 'Travel to Hideout' })
  })

  it('an empty one removes every card', async () => {
    await cards(hits(5))
    await act(async () => sendState({ hits: [], unseen: 0 }))
    expect(names()).toEqual([])
    expect(lastVisible()).toBe(false)
  })

  it("a list without a card's hit leaves the card alone", async () => {
    await cards(hits(1))
    await act(async () => sendState({ hits: hits(1, 9), unseen: 0 }))
    expect(names()).toEqual(['Item 1'])
  })
})

describe('window', () => {
  it('subscribes before it says it is ready', () => {
    const ready = api.liveNotifyReady.mock.invocationCallOrder[0]
    expect(api.onLiveCards.mock.invocationCallOrder[0]).toBeLessThan(ready)
    expect(api.onLiveHitsState.mock.invocationCallOrder[0]).toBeLessThan(ready)
  })

  it('reports visible false when empty, true when it has a card', async () => {
    expect(lastVisible()).toBe(false)
    await cards(hits(1))
    expect(lastVisible()).toBe(true)
    await wait(8000)
    expect(lastVisible()).toBe(false)
  })
})

describe('chime', () => {
  it('plays the chime once per cards event when sound is on', async () => {
    await cards(hits(5))
    expect(playChime).toHaveBeenCalledTimes(1)
    expect(playChime).toHaveBeenCalledWith(70)
    settings = { liveNotifySound: true, liveNotifyVolume: 20 }
    await cards(hits(1, 6))
    expect(playChime).toHaveBeenLastCalledWith(20)
  })

  it('stays silent when the sound is off', async () => {
    settings = { liveNotifySound: false, liveNotifyVolume: 70 }
    await cards(hits(1))
    expect(playChime).not.toHaveBeenCalled()
  })
})
