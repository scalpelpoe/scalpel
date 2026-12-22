// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import type { LiveHitsState } from '@shared/contracts/trade-link'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveHitsPanel, useLiveHitsState } from './LiveHitsPanel'
import { testHit } from './test-hit'

const EMPTY_TEXT = 'No listings yet. Start a live search on the trade site and keep the tab open.'
const OFF_TEXT = 'Live search notifications are off. Turn them on in the Trade settings.'

const hit = (id: string, over = {}) => testHit({ id, name: `Ring ${id}`, ...over })
const state = (ids: string[], unseen = 0): LiveHitsState => ({ hits: ids.map((id) => hit(id)), unseen })

let pushState: (s: LiveHitsState) => void = () => {}
let setOnScreen: (v: boolean) => void = () => {}
let pointerLeft: () => void = () => {}
const unsubscribe = vi.fn()
const api = {
  liveHitsGetState: vi.fn(async () => state([])),
  onLiveHitsState: vi.fn((cb: (s: LiveHitsState) => void) => {
    pushState = cb
    return unsubscribe
  }),
  onOverlayOnScreen: vi.fn((cb: (v: boolean) => void) => {
    setOnScreen = cb
    return () => {}
  }),
  onOverlayPointerLeft: vi.fn((cb: () => void) => {
    pointerLeft = cb
    return () => {}
  }),
  liveHitsMarkSeen: vi.fn(),
  liveHitOpen: vi.fn(async (_key: string) => true),
}

const names = (): string[] => screen.queryAllByText(/^Ring /).map((el) => el.textContent ?? '')

beforeEach(() => {
  vi.clearAllMocks()
  ;(window as unknown as { api: unknown }).api = api
})
afterEach(() => vi.useRealTimers())

describe('LiveHitsPanel', () => {
  it('lists hits newest first with the notification card', () => {
    render(<LiveHitsPanel state={state(['c', 'b', 'a'])} />)
    expect(names()).toEqual(['Ring c', 'Ring b', 'Ring a'])
    expect(screen.queryByText('Seller#1234')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  })

  it('empty state text', () => {
    render(<LiveHitsPanel state={state([])} />)
    expect(screen.getByText(EMPTY_TEXT)).toBeTruthy()
  })

  it('says so when the notifications are off, but still lists what came before', () => {
    const { rerender } = render(<LiveHitsPanel state={state([])} notify={false} />)
    expect(screen.getByText(OFF_TEXT)).toBeTruthy()
    expect(screen.queryByText(EMPTY_TEXT)).toBeNull()
    rerender(<LiveHitsPanel state={state(['a'])} notify={false} />)
    expect(names()).toEqual(['Ring a'])
  })

  it("opens a hit's search by its key", async () => {
    render(<LiveHitsPanel state={state(['a'])} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open in trade' }))
    })
    expect(api.liveHitOpen).toHaveBeenCalledWith('poe1:a')
  })

  describe('seen', () => {
    it('opening the view calls MARK_SEEN', () => {
      render(<LiveHitsPanel state={state(['a'], 1)} />)
      expect(api.liveHitsMarkSeen).toHaveBeenCalledTimes(1)
    })

    it('marks a hit that arrives while the view is on screen', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['a'])} />)
      expect(api.liveHitsMarkSeen).not.toHaveBeenCalled()
      rerender(<LiveHitsPanel state={state(['b', 'a'], 1)} />)
      expect(api.liveHitsMarkSeen).toHaveBeenCalledTimes(1)
    })

    it('leaves a hit unseen while the overlay is hidden, until it shows again', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['a'])} />)
      act(() => setOnScreen(false))
      rerender(<LiveHitsPanel state={state(['b', 'a'], 1)} />)
      expect(api.liveHitsMarkSeen).not.toHaveBeenCalled()
      act(() => setOnScreen(true))
      expect(api.liveHitsMarkSeen).toHaveBeenCalledTimes(1)
    })
  })

  describe('under the pointer', () => {
    const list = () => screen.getByRole('list')

    it('a new hit that waits is not seen yet', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['a'])} />)
      fireEvent.mouseEnter(list())
      rerender(<LiveHitsPanel state={state(['b', 'a'], 1)} />)
      expect(api.liveHitsMarkSeen).not.toHaveBeenCalled()
      fireEvent.mouseLeave(list())
      expect(api.liveHitsMarkSeen).toHaveBeenCalledTimes(1)
    })

    it('lets go when main says the pointer left the panel, though no leave event came', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['a'])} />)
      fireEvent.mouseEnter(list())
      rerender(<LiveHitsPanel state={state(['b', 'a'])} />)
      expect(names()).toEqual(['Ring a'])
      act(() => pointerLeft())
      expect(names()).toEqual(['Ring b', 'Ring a'])
    })

    it('new hits wait, and join when the pointer leaves', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['b', 'a'])} />)
      fireEvent.mouseEnter(list())
      rerender(<LiveHitsPanel state={state(['c', 'b'])} />)
      expect(names()).toEqual(['Ring b', 'Ring a'])
      fireEvent.mouseLeave(list())
      expect(names()).toEqual(['Ring c', 'Ring b'])
    })

    it('still follows the login', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['a'])} />)
      fireEvent.mouseEnter(list())
      rerender(<LiveHitsPanel state={{ hits: [hit('b', { loggedIn: false })], unseen: 0 }} />)
      expect(names()).toEqual(['Ring a'])
      expect(screen.getByRole('button', { name: 'Log in to trade' })).toBeTruthy()
    })

    it('empties when the hits are cleared, and does not bring them back', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['a'])} />)
      fireEvent.mouseEnter(list())
      rerender(<LiveHitsPanel state={state([])} />)
      expect(screen.getByText(EMPTY_TEXT)).toBeTruthy()
      rerender(<LiveHitsPanel state={state(['b'])} />)
      expect(names()).toEqual(['Ring b'])
    })

    it('lets go when the overlay hides under the pointer', () => {
      const { rerender } = render(<LiveHitsPanel state={state(['a'])} />)
      fireEvent.mouseEnter(list())
      rerender(<LiveHitsPanel state={state(['b', 'a'])} />)
      act(() => setOnScreen(false))
      expect(names()).toEqual(['Ring b', 'Ring a'])
      // Back, with the pointer still there: the next move holds the list again.
      act(() => setOnScreen(true))
      fireEvent.mouseMove(list())
      rerender(<LiveHitsPanel state={state(['c', 'b', 'a'])} />)
      expect(names()).toEqual(['Ring b', 'Ring a'])
    })
  })
})

describe('useLiveHitsState', () => {
  it('loads the state and follows it', async () => {
    api.liveHitsGetState.mockResolvedValueOnce(state(['a'], 1))
    const { result, unmount } = renderHook(() => useLiveHitsState())
    expect(result.current).toEqual({ hits: [], unseen: 0 })
    await act(async () => {})
    expect(result.current).toEqual(state(['a'], 1))
    act(() => pushState(state(['b', 'a'], 2)))
    expect(result.current).toEqual(state(['b', 'a'], 2))
    unmount()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('keeps an event that came before the first load answered', async () => {
    let answer: (s: LiveHitsState) => void = () => {}
    api.liveHitsGetState.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const { result } = renderHook(() => useLiveHitsState())
    act(() => pushState(state(['b', 'a'], 2)))
    await act(async () => answer(state(['a'], 1)))
    expect(result.current).toEqual(state(['b', 'a'], 2))
  })
})
