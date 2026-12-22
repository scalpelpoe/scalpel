import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import type { LiveCardEvent, LiveHit, LiveHitsState } from '@shared/contracts/trade-link'
import type { OverlayAnchor } from '@shared/types'
import type { LiveCardsSink } from './handlers/trade-link'

// The real windowing module runs here, over a fake BrowserWindow: the first show, focus and
// alt-tab rules live in there, and they are what this window depends on.
const h = vi.hoisted(() => ({
  gameActive: true,
  game: { x: 0, y: 0, width: 1000, height: 1000 },
  cursor: null as { x: number; y: number } | null,
  input: new Map<string, (event: unknown) => void>(),
  windows: [] as unknown[],
  ipc: new Map<string, (event: unknown, ...args: unknown[]) => void>(),
  sink: null as unknown,
  focusTarget: vi.fn(),
  focusOverlay: vi.fn(),
  setSnapGhost: vi.fn(),
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class BrowserWindow extends EventEmitter {
    static getFocusedWindow = (): unknown => h.windows.find((w) => (w as BrowserWindow).focused) ?? null
    focused = false
    opacity = 1
    native = false
    bounds = { x: 0, y: 0, width: 100, height: 100 }
    destroyed = false
    destroy = vi.fn(() => {
      this.destroyed = true
    })
    webContents = Object.assign(new EventEmitter(), {
      id: 1,
      ipc: new EventEmitter(),
      loading: true,
      isLoading() {
        return this.loading
      },
      send: vi.fn(),
    })
    focus = vi.fn(() => {
      this.focused = true
    })
    /** The native show(): the one that takes the focus. */
    show = vi.fn(() => this.focus())
    showInactive = vi.fn(() => {
      this.native = true
    })
    hide = vi.fn(() => {
      this.native = false
    })
    moveTop = vi.fn()
    setAlwaysOnTop = vi.fn()
    setIgnoreMouseEvents = vi.fn()
    loadFile = vi.fn()
    loadURL = vi.fn()
    constructor() {
      super()
      h.windows.push(this)
    }
    isVisible(): boolean {
      return this.native
    }
    isFocused(): boolean {
      return this.focused
    }
    isDestroyed(): boolean {
      return this.destroyed
    }
    setOpacity(v: number): void {
      this.opacity = v
    }
    getBounds(): object {
      return { ...this.bounds }
    }
    setBounds(b: object): void {
      this.bounds = { ...this.bounds, ...b }
    }
  }
  return {
    app: { on: vi.fn() },
    BrowserWindow,
    screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 1000 } }) },
    ipcMain: {
      on: (channel: string, cb: (event: unknown, ...args: unknown[]) => void) => h.ipc.set(channel, cb),
      handle: (channel: string, cb: (event: unknown, ...args: unknown[]) => void) => h.ipc.set(channel, cb),
    },
  }
})
vi.mock('@scalpel/platform', () => ({
  platform: () => ({
    traits: { compositorFocus: false },
    input: { on: (event: string, cb: (event: unknown) => void) => h.input.set(event, cb) },
    cursor: { screenPoint: () => h.cursor },
    windowTracker: {
      targetHasFocus: true,
      events: { on: vi.fn() },
      inputAllowed: () => true,
      gameBounds: () => h.game,
      focusTarget: h.focusTarget,
      focusOverlay: h.focusOverlay,
      overlayWindowOptions: () => ({}),
      adoptOverlay: vi.fn(),
      beforeOverlayShow: vi.fn(),
    },
  }),
}))
vi.mock('./windowing/pin-store', () => ({ readOverlayPinned: () => undefined, writeOverlayPinned: vi.fn() }))
vi.mock('./windowing/snap-canvas', () => ({
  getSnapCanvasWindow: () => null,
  prewarmSnapCanvas: vi.fn(),
  setSnapGhost: h.setSnapGhost,
}))
vi.mock('./diagnostics', () => ({ guardNativeListener: (_label: string, fn: unknown) => fn }))
vi.mock('./game-state', () => ({ getPoeVersion: () => 1 }))
vi.mock('./overlay', () => ({ isGameActive: () => h.gameActive }))
vi.mock('./handlers/trade-link', () => ({
  setLiveCardsSink: (sink: unknown) => {
    h.sink = sink
  },
}))

type FakeWindow = EventEmitter & {
  focused: boolean
  bounds: { x: number; y: number; width: number; height: number }
  webContents: EventEmitter & {
    loading: boolean
    ipc: EventEmitter
    send: ReturnType<typeof vi.fn>
  }
  focus: ReturnType<typeof vi.fn>
  isVisible(): boolean
  isDestroyed(): boolean
}

const LN = IPC_CHANNELS.LIVE_NOTIFY
const LIVE = IPC_CHANNELS.LIVE_HITS

const hit = (key: string): LiveHit => ({ key, loggedIn: true }) as LiveHit
const cardEvent = (...keys: string[]): LiveCardEvent => ({ hits: keys.map(hit), more: 0 })
const EMPTY: LiveHitsState = { hits: [], unseen: 0 }

const sink = () => h.sink as LiveCardsSink
const win = () => h.windows.at(-1) as FakeWindow
const renderer = (channel: string, ...args: unknown[]) => h.ipc.get(channel)?.({}, ...args)
const sent = (channel: string) => win().webContents.send.mock.calls.filter((c) => c[0] === channel)

/** The page finished loading, and its app subscribed. */
function boot(): void {
  win().webContents.loading = false
  win().webContents.emit('did-finish-load')
  win().webContents.emit('did-stop-loading')
  renderer(LN.READY)
}

async function setup(stored?: OverlayAnchor) {
  const saved = { anchor: stored }
  const mod = await import('./live-notify')
  const windowing = await import('./windowing')
  const onAnchorChanged = vi.fn((a: OverlayAnchor | undefined) => {
    saved.anchor = a
  })
  const overlay = mod.registerLiveNotifyOverlay({ storedAnchor: () => saved.anchor, onAnchorChanged })
  return { ...mod, ...windowing, overlay, onAnchorChanged }
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  h.gameActive = true
  h.game = { x: 0, y: 0, width: 1000, height: 1000 }
  h.cursor = null
  h.input.clear()
  h.windows.length = 0
  h.ipc.clear()
  h.sink = null
})

describe('live-notify window', () => {
  it('is created by the first card event, not before', async () => {
    await setup()
    sink().state({ hits: [hit('a')], unseen: 1 })
    expect(h.windows).toHaveLength(0)
    sink().cards(cardEvent('a'))
    sink().cards(cardEvent('b'))
    expect(h.windows).toHaveLength(1)
  })

  // Loading the page takes seconds, and seconds count for a live result.
  it('can be made ready before the first card, which then waits for nothing', async () => {
    await setup()
    sink().prepare()
    sink().prepare()
    expect(h.windows).toHaveLength(1)
    boot()
    expect(win().isVisible()).toBe(false)
    sink().cards(cardEvent('a'))
    expect(h.windows).toHaveLength(1)
    expect(sent(LIVE.CARDS_EVENT)).toHaveLength(1)
  })

  it("gateShow follows the renderer's visibility", async () => {
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    expect(win().isVisible()).toBe(false)
    renderer(LN.SET_VISIBLE, true)
    expect(win().isVisible()).toBe(true)
    renderer(LN.SET_VISIBLE, false)
    expect(win().isVisible()).toBe(false)
  })

  it('hides an empty window without clearing the alt-tab memory', async () => {
    const { overlay } = await setup()
    const hide = vi.spyOn(overlay, 'hide')
    const keeping = vi.spyOn(overlay, 'hideKeepingRestore')
    renderer(LN.SET_VISIBLE, false)
    expect(keeping).toHaveBeenCalledTimes(1)
    expect(hide).not.toHaveBeenCalled()
  })

  it('showing never focuses the window', async () => {
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)
    expect(win().isVisible()).toBe(true)
    expect(win().focus).not.toHaveBeenCalled()
    expect(h.focusOverlay).not.toHaveBeenCalled()
  })

  it('stays up on Esc', async () => {
    const { hideFocusedOrAnyVisibleSecondaryOverlay } = await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(false)
    expect(win().isVisible()).toBe(true)
  })
})

describe('events before the page is ready', () => {
  it.each([
    ['loads, then subscribes', ['load', 'ready']],
    ['subscribes, then loads', ['ready', 'load']],
  ])('are delivered once when it %s', async (_name, order) => {
    await setup()
    sink().cards(cardEvent('a'))
    sink().cards(cardEvent('b'))
    sink().state({ hits: [hit('b'), hit('a')], unseen: 2 })
    for (const step of order) {
      expect(win().webContents.send).not.toHaveBeenCalled()
      if (step === 'ready') renderer(LN.READY)
      else win().webContents.emit('did-stop-loading')
    }
    // React's dev mode mounts twice, so the page says it twice.
    renderer(LN.READY)
    expect(sent(LIVE.CARDS_EVENT).map((c) => c[1].hits[0].key)).toEqual(['a', 'b'])
    expect(sent(LIVE.STATE_EVENT)).toHaveLength(1)
  })

  it('are dropped when the hits are cleared meanwhile', async () => {
    await setup()
    sink().cards(cardEvent('a'))
    sink().state(EMPTY)
    boot()
    expect(sent(LIVE.CARDS_EVENT)).toHaveLength(0)
  })

  it('are held again during a reload', async () => {
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)

    win().webContents.loading = true
    win().webContents.emit('did-start-loading')
    expect(win().isVisible()).toBe(false)
    sink().cards(cardEvent('b'))
    expect(sent(LIVE.CARDS_EVENT)).toHaveLength(1)

    boot()
    expect(sent(LIVE.CARDS_EVENT).map((c) => c[1].hits[0].key)).toEqual(['a', 'b'])
    renderer(LN.SET_VISIBLE, true)
    expect(win().isVisible()).toBe(true)
  })

  it.each<[string, (w: FakeWindow) => void]>([
    ['process', (w) => w.webContents.emit('render-process-gone', {}, { reason: 'crashed' })],
    [
      'interface',
      (w) =>
        w.webContents.ipc.emit(
          IPC_CHANNELS.DIAGNOSTICS.RENDERER_ERROR,
          {},
          { source: 'live-notify', kind: 'react-boundary' },
        ),
    ],
  ])('get a new window after its %s crashed', async (_what, crash) => {
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)

    const old = win()
    crash(old)
    expect(old.isVisible()).toBe(false)
    expect(old.isDestroyed()).toBe(true)
    sink().cards(cardEvent('b'))
    sink().cards(cardEvent('c'))
    expect(h.windows).toHaveLength(2)
    expect(sent(LIVE.CARDS_EVENT)).toHaveLength(0)

    boot()
    expect(sent(LIVE.CARDS_EVENT).map((c) => c[1].hits[0].key)).toEqual(['b', 'c'])
  })
})

describe('leaving the game', () => {
  async function withCards() {
    const mod = await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)
    return mod
  }

  it('brings the cards back on refocus when some are still up', async () => {
    const { hideAllOnPoeBlur, restoreAllOnPoeFocus } = await withCards()
    hideAllOnPoeBlur()
    expect(win().isVisible()).toBe(false)
    expect(sent(LN.GAME_LEFT_EVENT)).toHaveLength(1)
    restoreAllOnPoeFocus()
    expect(win().isVisible()).toBe(true)
  })

  it('never brings back an empty window', async () => {
    const { hideAllOnPoeBlur, restoreAllOnPoeFocus, showLiveNotifyCards } = await withCards()
    hideAllOnPoeBlur()
    renderer(LN.SET_VISIBLE, false)
    restoreAllOnPoeFocus()
    showLiveNotifyCards()
    expect(win().isVisible()).toBe(false)
  })

  it('drops held cards when the game is gone once the page is ready', async () => {
    await setup()
    sink().state({ hits: [hit('a')], unseen: 1 })
    sink().cards(cardEvent('a'))
    h.gameActive = false
    boot()
    // No chime over another app. The hit is in the recent list.
    expect(sent(LIVE.CARDS_EVENT)).toHaveLength(0)
    expect(sent(LIVE.STATE_EVENT)).toHaveLength(1)
    h.gameActive = true
    sink().cards(cardEvent('b'))
    expect(sent(LIVE.CARDS_EVENT).map((c) => c[1].hits[0].key)).toEqual(['b'])
  })

  it("doesn't cover another app when the user left just before the card showed, and shows on refocus", async () => {
    const { showLiveNotifyCards } = await setup()
    sink().cards(cardEvent('a'))
    boot()
    h.gameActive = false
    renderer(LN.SET_VISIBLE, true)
    expect(win().isVisible()).toBe(false)
    h.gameActive = true
    showLiveNotifyCards()
    expect(win().isVisible()).toBe(true)
  })

  it('shows again for a new card after something else hid the window', async () => {
    const { overlay } = await withCards()
    overlay.hide()
    sink().cards(cardEvent('b'))
    expect(win().isVisible()).toBe(true)
  })
})

describe('keyboard', () => {
  it('goes back to the game when the cards had it', async () => {
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)
    renderer(LN.HAND_FOCUS)
    // Something else has it, such as the browser that Open in trade opened.
    expect(h.focusTarget).not.toHaveBeenCalled()
    win().focused = true
    renderer(LN.HAND_FOCUS)
    expect(h.focusTarget).toHaveBeenCalledTimes(1)
  })
})

describe('dragging a card', () => {
  const drag = (phase: string, x: number, y: number) => {
    h.cursor = { x, y }
    renderer(LN.DRAG, phase)
  }
  async function withCard(stored?: OverlayAnchor) {
    const mod = await setup(stored)
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)
    renderer(LN.SET_CONTENT_HEIGHT, 130)
    return mod
  }

  it('moves the window with the pointer, then saves the place and gives the keyboard back', async () => {
    const { onAnchorChanged } = await withCard()
    win().focused = true
    drag('start', 708, 32)
    drag('move', 680, 120)
    expect(win().bounds).toEqual({ x: 660, y: 100, width: 300, height: 130 })
    drag('move', 120, 320)
    expect(win().bounds).toEqual({ x: 100, y: 300, width: 300, height: 130 })
    expect(onAnchorChanged).not.toHaveBeenCalled()
    drag('end', 120, 320)
    expect(onAnchorChanged).toHaveBeenCalledExactlyOnceWith({ fracX: 0.1, fracY: 0.3, fracW: 0.16, fracH: 0.001 })
    expect(h.focusTarget).toHaveBeenCalledTimes(1)
  })

  it('comes back into the game when it is dropped past the edge', async () => {
    await withCard()
    drag('start', 708, 32)
    drag('move', 1000, 420)
    drag('end', 1000, 420)
    expect(win().bounds).toMatchObject({ x: 700, y: 400 })
  })

  it('does nothing without a start, or when the cursor is unknown', async () => {
    const { onAnchorChanged } = await withCard()
    drag('move', 120, 320)
    drag('end', 120, 320)
    h.cursor = null
    renderer(LN.DRAG, 'start')
    drag('move', 120, 320)
    expect(win().bounds).toMatchObject({ x: 688, y: 12 })
    expect(onAnchorChanged).not.toHaveBeenCalled()
  })

  it('snaps to the top right corner, and forgets the place it had', async () => {
    const { onAnchorChanged } = await withCard({ fracX: 0.1, fracY: 0.3, fracW: 0.16, fracH: 0.001 })
    drag('start', 120, 320)
    drag('move', 600, 200)
    expect(h.setSnapGhost).not.toHaveBeenCalled()
    drag('move', 670, 60)
    drag('move', 672, 60)
    expect(h.setSnapGhost).toHaveBeenCalledExactlyOnceWith({ x: 688, y: 12, width: 300, height: 130 })
    // The card stays under the pointer until the user lets go.
    expect(win().bounds).toMatchObject({ x: 652, y: 40 })
    drag('end', 672, 60)
    expect(h.setSnapGhost).toHaveBeenLastCalledWith(null)
    expect(win().bounds).toEqual({ x: 688, y: 12, width: 300, height: 130 })
    // With no place saved, it follows the corner when the game changes size.
    expect(onAnchorChanged).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it("doesn't snap when it is dragged away from the corner again", async () => {
    const { onAnchorChanged } = await withCard()
    drag('start', 708, 32)
    drag('move', 700, 40)
    drag('move', 120, 320)
    expect(h.setSnapGhost).toHaveBeenLastCalledWith(null)
    drag('end', 120, 320)
    expect(win().bounds).toMatchObject({ x: 100, y: 300 })
    expect(onAnchorChanged).toHaveBeenCalledTimes(1)
  })

  it('takes the ghost away when the cards go during a drag', async () => {
    const { onAnchorChanged } = await withCard()
    drag('start', 708, 32)
    drag('move', 700, 40)
    renderer(LN.SET_VISIBLE, false)
    expect(h.setSnapGhost).toHaveBeenLastCalledWith(null)
    drag('move', 702, 40)
    drag('end', 702, 40)
    expect(h.setSnapGhost).toHaveBeenLastCalledWith(null)
    expect(onAnchorChanged).not.toHaveBeenCalled()
  })
})

describe('is the pointer on the window', () => {
  it('follows the cursor, and is no when the window is hidden or the cursor is unknown', async () => {
    await setup()
    const inside = () => h.ipc.get(LN.POINTER_INSIDE)?.({}) as unknown as boolean
    expect(inside()).toBe(false)
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_VISIBLE, true)
    renderer(LN.SET_CONTENT_HEIGHT, 130)
    h.cursor = { x: 800, y: 100 }
    expect(inside()).toBe(true)
    h.cursor = { x: 800, y: 300 }
    expect(inside()).toBe(false)
    h.cursor = null
    expect(inside()).toBe(false)
    h.cursor = { x: 800, y: 100 }
    renderer(LN.SET_VISIBLE, false)
    expect(inside()).toBe(false)
  })
})

describe('size and place', () => {
  it('is 300 px wide on a big screen, and keeps its distance to the right edge', async () => {
    h.game = { x: 0, y: 0, width: 3440, height: 1440 }
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    const { x, width } = win().bounds
    expect(width).toBe(300)
    expect(x + width).toBe(3440 - 12)
  })

  it.each([
    [1280, 300],
    [240, 240],
  ])('on a %i px wide game it is %i px wide', async (game, width) => {
    h.game = { x: 0, y: 0, width: game, height: 720 }
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    expect(win().bounds.width).toBe(width)
  })

  it.each([
    ['right', 0.87, 980],
    ['left', -0.2, 0],
  ])('a saved place never puts it past the %s edge of the game', async (_edge, fracX, x) => {
    h.game = { x: 50, y: 0, width: 1280, height: 720 }
    const { onAnchorChanged } = await setup({ fracX, fracY: 0.1, fracW: 0.16, fracH: 0.001 })
    sink().cards(cardEvent('a'))
    boot()
    expect(win().bounds).toMatchObject({ x: 50 + x, width: 300 })
    // Back on the wider game the saved place counts again.
    expect(onAnchorChanged).not.toHaveBeenCalled()
  })

  it('moves up when it would grow past the bottom of the game, and back down after', async () => {
    const { onAnchorChanged } = await setup({ fracX: 0.1, fracY: 0.9, fracW: 0.16, fracH: 0.001 })
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_CONTENT_HEIGHT, 90)
    expect(win().bounds).toMatchObject({ x: 100, y: 900, height: 90 })
    renderer(LN.SET_CONTENT_HEIGHT, 300)
    expect(win().bounds).toMatchObject({ x: 100, y: 700, height: 300 })
    renderer(LN.SET_CONTENT_HEIGHT, 90)
    expect(win().bounds).toMatchObject({ x: 100, y: 900, height: 90 })
    expect(onAnchorChanged).not.toHaveBeenCalled()
  })

  it("doesn't save the place it moved itself to when nothing was dragged", async () => {
    vi.useFakeTimers()
    const { onAnchorChanged } = await setup({ fracX: 0.1, fracY: 0.9, fracW: 0.16, fracH: 0.001 })
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_CONTENT_HEIGHT, 300)
    vi.runAllTimers()
    vi.useRealTimers()
    win().emit('moved')
    expect(onAnchorChanged).not.toHaveBeenCalled()
  })

  it('grows where it is while the user is dragging it', async () => {
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_CONTENT_HEIGHT, 90)
    win().bounds = { ...win().bounds, x: 300, y: 500 }
    renderer(LN.SET_CONTENT_HEIGHT, 130)
    expect(win().bounds).toMatchObject({ x: 300, y: 500, height: 130 })
  })

  it('starts at the default place, and follows the content height', async () => {
    await setup()
    sink().cards(cardEvent('a'))
    boot()
    expect(win().bounds).toEqual({ x: 688, y: 12, width: 300, height: 1 })
    renderer(LN.SET_CONTENT_HEIGHT, 130)
    expect(win().bounds).toEqual({ x: 688, y: 12, width: 300, height: 130 })
    renderer(LN.SET_CONTENT_HEIGHT, 'tall')
    renderer(LN.SET_CONTENT_HEIGHT, 0)
    expect(win().bounds.height).toBe(130)
  })

  it('keeps the content height when the window is placed again', async () => {
    const { overlay } = await setup({ fracX: 0.1, fracY: 0.2, fracW: 0.16, fracH: 0.9 })
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_CONTENT_HEIGHT, 130)
    overlay.reapplyAnchor()
    expect(win().bounds).toEqual({ x: 100, y: 200, width: 300, height: 130 })
  })

  it('saves where the user drags it, and gives the keyboard back', async () => {
    vi.useFakeTimers()
    const { onAnchorChanged } = await setup()
    sink().cards(cardEvent('a'))
    boot()
    renderer(LN.SET_CONTENT_HEIGHT, 130)
    vi.runAllTimers()
    vi.useRealTimers()
    win().bounds = { x: 100, y: 300, width: 300, height: 130 }
    win().focused = true
    win().emit('moved')
    expect(onAnchorChanged).toHaveBeenCalledWith({ fracX: 0.1, fracY: 0.3, fracW: 0.16, fracH: 0.001 })
    expect(h.focusTarget).toHaveBeenCalledTimes(1)
  })
})

it('turning the notifications off empties the window', async () => {
  const { dropLiveNotifyCards } = await setup()
  dropLiveNotifyCards()
  sink().cards(cardEvent('a'))
  boot()
  dropLiveNotifyCards()
  expect(sent(LIVE.STATE_EVENT).at(-1)?.[1]).toEqual(EMPTY)
})
