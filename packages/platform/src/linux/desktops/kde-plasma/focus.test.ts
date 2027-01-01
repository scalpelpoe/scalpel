import { afterEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ once: vi.fn(), start: vi.fn(), stop: vi.fn() }))

vi.mock('electron', () => ({ app: { once: mock.once } }))
vi.mock('./session', () => ({
  KWinSession: class {
    start = mock.start
    stop = mock.stop
  },
}))

import {
  __resetWaylandFocusCacheForTests,
  currentRecentWindowHints,
  currentWaylandGameFocus,
} from '@platform/linux/common/wayland/focus-cache'
import { __resetKWinFocusTrackingForTests, publishKWinFocus, startKWinFocusTracking } from './focus'
import type { KWinSnapshot, KWinWindow } from './session'

const window = (overrides: Partial<KWinWindow> = {}): KWinWindow => ({
  id: 'game',
  caption: 'Path of Exile',
  fullscreen: true,
  x: 0,
  y: 0,
  width: 2560,
  height: 1440,
  resourceClass: 'pathofexilesteam.exe',
  resourceName: 'wine64-preloader',
  desktopFileName: 'pathofexilesteam.exe',
  ...overrides,
})

const snapshot = (active: string | null, windows: KWinWindow[]): KWinSnapshot => ({
  active,
  windows,
  pointer: null,
})

afterEach(() => {
  __resetWaylandFocusCacheForTests()
  __resetKWinFocusTrackingForTests()
})

describe('publishKWinFocus', () => {
  it('publishes a game window with its full identity', () => {
    publishKWinFocus(snapshot('game', [window()]))

    expect(currentWaylandGameFocus()).toMatchObject({
      title: 'Path of Exile',
      appId: 'pathofexilesteam.exe',
      game: true,
      variant: 1,
      source: 'kde-kwin-script',
    })
    expect(currentRecentWindowHints()).toEqual(['Path of Exile|pathofexilesteam.exe'])
  })

  it('keeps the game focus while the Scalpel overlay host is active', () => {
    publishKWinFocus(snapshot('game', [window()]))
    publishKWinFocus(
      snapshot('overlay', [
        window(),
        window({
          id: 'overlay',
          caption: 'Scalpel Overlay',
          resourceClass: 'overlay-wayland-host',
          resourceName: 'overlay-wayland-host',
          desktopFileName: 'overlay-wayland-host',
        }),
      ]),
    )

    expect(currentWaylandGameFocus()).toMatchObject({ game: true, variant: 1 })
    expect(currentRecentWindowHints()).toEqual(['Path of Exile|pathofexilesteam.exe'])
  })

  it('clears focus when no window is active', () => {
    publishKWinFocus(snapshot('game', [window()]))
    publishKWinFocus(snapshot(null, [window()]))
    expect(currentWaylandGameFocus()).toBeNull()
  })
})

describe('startKWinFocusTracking', () => {
  it('unloads the KWin script on quit', () => {
    startKWinFocusTracking()
    startKWinFocusTracking()
    expect(mock.start).toHaveBeenCalledOnce()
    expect(mock.once).toHaveBeenCalledExactlyOnceWith('will-quit', expect.any(Function))

    mock.once.mock.calls[0][1]()
    expect(mock.stop).toHaveBeenCalledOnce()
  })
})
