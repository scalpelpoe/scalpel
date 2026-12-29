import { beforeEach, describe, expect, it, vi } from 'vitest'
const { focusHolder, snapGhostCalls } = vi.hoisted(() => ({
  focusHolder: { current: null as unknown },
  snapGhostCalls: [] as unknown[],
}))
vi.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: () => focusHolder.current },
  screen: { getDisplayNearestPoint: () => ({ scaleFactor: 1 }) },
}))
vi.mock('./snap-canvas', () => ({
  getSnapCanvasWindow: () => null,
  setSnapGhost: (rect: unknown) => {
    snapGhostCalls.push(rect)
  },
}))
// These cases cover focus bookkeeping off the compositor-driven path, where the
// input gate is a no-op. Mocked so the suite never loads the native tracker.
vi.mock('@scalpel/platform', () => ({
  platform: () => ({ traits: { dipCoordinates: false }, windowTracker: { inputAllowed: () => true } }),
}))
import {
  aroundNativeDialog,
  closeAllOverlaysOnPoeExit,
  hideAllOnPoeBlur,
  hideOverlaysOnGameClick,
  hideFocusedOrAnyVisibleSecondaryOverlay,
  isAnyScalpelBrowserWindowFocused,
  isAnyScalpelWindowFocused,
  isInsideAnySecondaryOverlay,
  restoreAllOnPoeFocus,
} from './focus'
import { type OverlayState, overlays } from './state'

describe('native-dialog focus', () => {
  it('keeps the logical app active without treating the dialog as a focused BrowserWindow', async () => {
    focusHolder.current = null
    let closeDialog!: () => void
    const dialog = aroundNativeDialog(
      () =>
        new Promise<void>((resolve) => {
          closeDialog = resolve
        }),
    )

    expect(isAnyScalpelWindowFocused()).toBe(true)
    expect(isAnyScalpelBrowserWindowFocused()).toBe(false)

    closeDialog()
    await dialog
    expect(isAnyScalpelWindowFocused()).toBe(false)
  })
})

// Electron names the window whose DevTools had the focus last, even once another app is in front.
it("a window isn't focused because its DevTools say so", () => {
  const win = { isDestroyed: () => false, isFocused: () => false } as unknown as OverlayState['win']
  overlays.set('devtools', { ...fakeState({ visible: true }), win })
  focusHolder.current = win
  expect(isAnyScalpelWindowFocused()).toBe(false)
  overlays.delete('devtools')
  focusHolder.current = null
})

function fakeState(opts: {
  visible: boolean
  wasVisible?: boolean
  persist?: boolean
  gateShow?: () => boolean
  userPinned?: boolean
  snapGhostActive?: boolean
  escGroup?: string
  onVisibilityChange?: (visible: boolean) => void
}): OverlayState {
  return {
    spec: {
      gateShow: opts.gateShow,
      onVisibilityChange: opts.onVisibilityChange,
      escGroup: opts.escGroup,
    } as unknown as OverlayState['spec'],
    win: {
      isDestroyed: () => false,
      isFocused: () => true,
      isVisible: () => opts.visible,
      hide: vi.fn(),
      show: vi.fn(),
      moveTop: vi.fn(),
    } as unknown as OverlayState['win'],
    snapGhostActive: opts.snapGhostActive ?? false,
    inProgrammaticMove: false,
    programmaticSettleTimer: null,
    isResizing: false,
    wasVisibleBeforeFocusLoss: opts.wasVisible ?? false,
    persistOverOthers: opts.persist ?? false,
    userPinned: opts.userPinned ?? false,
  }
}

// A click there reaches the game, so it has to count as outside the main panel.
it('a window that lets clicks through to the game never contains one', () => {
  let mode: 'dialog' | 'passthrough' = 'passthrough'
  const annotation = fakeState({ visible: true })
  annotation.spec.interaction = () => mode
  Object.assign(annotation.win!, { getBounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 }) })
  const card = fakeState({ visible: true })
  Object.assign(card.win!, { getBounds: () => ({ x: 100, y: 100, width: 200, height: 200 }) })
  overlays.set('annotation', annotation)
  overlays.set('card', card)

  expect(isInsideAnySecondaryOverlay(900, 700)).toBe(false)
  expect(isInsideAnySecondaryOverlay(150, 150)).toBe(true)
  // The whiteboard switches between the two.
  mode = 'dialog'
  expect(isInsideAnySecondaryOverlay(900, 700)).toBe(true)
  overlays.clear()
})

// A snap-dock ghost is painted by a shared always-shown canvas window that is
// never hidden - only its rect is cleared. Every path that takes overlays off
// screen therefore has to clear the ghost too, or a dashed box is left painted
// over the game (or the bare desktop) with nothing alive to remove it.
describe('snap-ghost teardown', () => {
  beforeEach(() => {
    overlays.clear()
    snapGhostCalls.length = 0
    focusHolder.current = null
  })

  it('game clicks dismiss only opted-in visible overlays and clear restore state', () => {
    const notify = vi.fn()
    const result = fakeState({ visible: true, wasVisible: true, onVisibilityChange: notify })
    result.spec.dismissOnGameClick = true
    const normal = fakeState({ visible: true })
    const hidden = fakeState({ visible: false })
    hidden.spec.dismissOnGameClick = true
    overlays.set('result', result)
    overlays.set('normal', normal)
    overlays.set('hidden', hidden)
    expect(hideOverlaysOnGameClick()).toBe(true)
    expect(result.win!.hide).toHaveBeenCalledOnce()
    expect(result.wasVisibleBeforeFocusLoss).toBe(false)
    expect(notify).toHaveBeenCalledWith(false)
    expect(normal.win!.hide).not.toHaveBeenCalled()
    expect(hidden.win!.hide).not.toHaveBeenCalled()
  })

  it('hideAllOnPoeBlur clears the ghost flag on every overlay and the canvas', () => {
    const dragging = fakeState({ visible: true, snapGhostActive: true })
    const other = fakeState({ visible: true })
    overlays.set('dragging', dragging)
    overlays.set('other', other)

    hideAllOnPoeBlur()

    expect(dragging.snapGhostActive).toBe(false)
    expect(other.snapGhostActive).toBe(false)
    expect(snapGhostCalls).toEqual([null])
  })

  it('hideAllOnPoeBlur leaves the ghost alone when focus stayed inside Scalpel', () => {
    const dragging = fakeState({ visible: true, snapGhostActive: true })
    focusHolder.current = dragging.win
    overlays.set('dragging', dragging)

    hideAllOnPoeBlur()

    // Focus moving PoE -> our own window is not "leaving the app", so the drag
    // is still live and its pending snap must survive.
    expect(dragging.snapGhostActive).toBe(true)
    expect(snapGhostCalls).toEqual([])
  })

  it('closeAllOverlaysOnPoeExit clears the ghost flag and the canvas', () => {
    const dragging = fakeState({ visible: true, snapGhostActive: true })
    overlays.set('dragging', dragging)

    closeAllOverlaysOnPoeExit()

    expect(dragging.snapGhostActive).toBe(false)
    expect(snapGhostCalls).toEqual([null])
  })
})

describe('closeAllOverlaysOnPoeExit', () => {
  beforeEach(() => {
    overlays.clear()
  })

  it('clears the restore flag on every secondary overlay and hides the visible ones', () => {
    const visible = fakeState({ visible: true, wasVisible: true })
    const hidden = fakeState({ visible: false, wasVisible: true })
    overlays.set('visible', visible)
    overlays.set('hidden', hidden)

    closeAllOverlaysOnPoeExit()

    // Visible window must be hidden. The hidden one may or may not have
    // hide() called (it's idempotent in production via the opacity-hide
    // patch); the contract is that the restore flag is cleared on both
    // so a stray focus event doesn't try to restore either one.
    expect(visible.win?.hide).toHaveBeenCalled()
    expect(visible.wasVisibleBeforeFocusLoss).toBe(false)
    expect(hidden.wasVisibleBeforeFocusLoss).toBe(false)
  })

  it('skips destroyed windows without throwing', () => {
    const destroyed: OverlayState = {
      spec: {} as unknown as OverlayState['spec'],
      win: {
        isDestroyed: () => true,
        isVisible: () => true,
        hide: vi.fn(),
      } as unknown as OverlayState['win'],
      snapGhostActive: false,
      inProgrammaticMove: false,
      programmaticSettleTimer: null,
      isResizing: false,
      wasVisibleBeforeFocusLoss: true,
      persistOverOthers: false,
      userPinned: false,
    }
    overlays.set('destroyed', destroyed)

    expect(() => closeAllOverlaysOnPoeExit()).not.toThrow()
    expect(destroyed.win?.hide).not.toHaveBeenCalled()
  })

  it('skips overlays with no window', () => {
    const noWin: OverlayState = {
      spec: {} as unknown as OverlayState['spec'],
      win: null,
      snapGhostActive: false,
      inProgrammaticMove: false,
      programmaticSettleTimer: null,
      isResizing: false,
      wasVisibleBeforeFocusLoss: true,
      persistOverOthers: false,
      userPinned: false,
    }
    overlays.set('nowin', noWin)

    expect(() => closeAllOverlaysOnPoeExit()).not.toThrow()
  })
})

describe('hideFocusedOrAnyVisibleSecondaryOverlay - persistOverOthers', () => {
  beforeEach(() => {
    overlays.clear()
    focusHolder.current = null
  })

  // An Esc sweep is the user closing the window - overlays that reset
  // themselves on close (plugin overlays) have to hear about it. The transient
  // PoE-blur hide is the one that stays silent; see hideAllOnPoeBlur.
  it('reports the close to an overlay hidden by the Esc sweep', () => {
    const onVisibilityChange = vi.fn()
    overlays.set('calc', fakeState({ visible: true, onVisibilityChange }))
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(true)
    expect(onVisibilityChange).toHaveBeenCalledWith(false)
  })

  it('reports the close when Esc hits the focused overlay branch', () => {
    const onVisibilityChange = vi.fn()
    const calc = fakeState({ visible: true, onVisibilityChange })
    overlays.set('calc', calc)
    focusHolder.current = calc.win
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(true)
    expect(onVisibilityChange).toHaveBeenCalledWith(false)
  })

  it('does not report a close for an overlay the sweep never hid', () => {
    const onVisibilityChange = vi.fn()
    overlays.set('persistent', fakeState({ visible: true, persist: true, onVisibilityChange }))
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(false)
    expect(onVisibilityChange).not.toHaveBeenCalled()
  })

  it('stays silent when PoE blur hides an overlay, since it expects to restore it', () => {
    const onVisibilityChange = vi.fn()
    overlays.set('calc', fakeState({ visible: true, onVisibilityChange }))
    hideAllOnPoeBlur()
    expect(onVisibilityChange).not.toHaveBeenCalled()
  })

  it('does not hide a persistent visible overlay via the any-visible sweep', () => {
    const wb = fakeState({ visible: true, persist: true })
    overlays.set('whiteboard', wb)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(false)
    expect(wb.win?.hide).not.toHaveBeenCalled()
  })

  it('still hides a non-persistent visible overlay', () => {
    const cs = fakeState({ visible: true, persist: false })
    overlays.set('cheatsheet', cs)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(true)
    expect(cs.win?.hide).toHaveBeenCalled()
  })

  it('hides the non-persistent overlay and leaves the persistent one alone', () => {
    const wb = fakeState({ visible: true, persist: true })
    const cs = fakeState({ visible: true, persist: false })
    overlays.set('whiteboard', wb)
    overlays.set('cheatsheet', cs)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(true)
    expect(cs.win?.hide).toHaveBeenCalled()
    expect(wb.win?.hide).not.toHaveBeenCalled()
  })

  it('does not hide a persistent overlay even when it is focused', () => {
    const pz = fakeState({ visible: true, persist: true })
    focusHolder.current = pz.win
    overlays.set('pinned-zone', pz)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(false)
    expect(pz.win?.hide).not.toHaveBeenCalled()
  })

  it('focused persistent overlay falls through to hiding another visible non-persistent overlay', () => {
    const pz = fakeState({ visible: true, persist: true })
    const cs = fakeState({ visible: true, persist: false })
    focusHolder.current = pz.win
    overlays.set('pinned-zone', pz)
    overlays.set('cheatsheet', cs)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(true)
    expect(cs.win?.hide).toHaveBeenCalled()
    expect(pz.win?.hide).not.toHaveBeenCalled()
  })

  it('does not hide a user-pinned overlay via the any-visible sweep', () => {
    const pinned = fakeState({ visible: true, userPinned: true })
    overlays.set('pinned', pinned)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(false)
    expect(pinned.win?.hide).not.toHaveBeenCalled()
  })

  it('does not hide a user-pinned overlay even when it is focused', () => {
    const pinned = fakeState({ visible: true, userPinned: true })
    focusHolder.current = pinned.win
    overlays.set('pinned', pinned)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(false)
    expect(pinned.win?.hide).not.toHaveBeenCalled()
  })

  it('user-pinned overlay falls through to hiding a non-pinned overlay', () => {
    const pinned = fakeState({ visible: true, userPinned: true })
    const plain = fakeState({ visible: true })
    overlays.set('pinned', pinned)
    overlays.set('plain', plain)
    const hid = hideFocusedOrAnyVisibleSecondaryOverlay()
    expect(hid).toBe(true)
    expect(plain.win?.hide).toHaveBeenCalled()
    expect(pinned.win?.hide).not.toHaveBeenCalled()
  })
})

describe('restoreAllOnPoeFocus', () => {
  beforeEach(() => {
    overlays.clear()
    focusHolder.current = null
  })

  it('restores a state with wasVisible=true and no gateShow', () => {
    const cs = fakeState({ visible: false, wasVisible: true })
    overlays.set('cheatsheet', cs)

    restoreAllOnPoeFocus()

    expect(cs.win?.show).toHaveBeenCalled()
    expect(cs.win?.moveTop).toHaveBeenCalled()
  })

  it('skips a state with wasVisible=true and gateShow returning false', () => {
    const pinned = fakeState({ visible: false, wasVisible: true, gateShow: () => false })
    overlays.set('pinned-zone', pinned)

    restoreAllOnPoeFocus()

    expect(pinned.win?.show).not.toHaveBeenCalled()
    expect(pinned.win?.moveTop).not.toHaveBeenCalled()
  })

  it('restores a state with wasVisible=true and gateShow returning true', () => {
    const pinned = fakeState({ visible: false, wasVisible: true, gateShow: () => true })
    overlays.set('pinned-zone', pinned)

    restoreAllOnPoeFocus()

    expect(pinned.win?.show).toHaveBeenCalled()
    expect(pinned.win?.moveTop).toHaveBeenCalled()
  })
})

describe('hideFocusedOrAnyVisibleSecondaryOverlay - escGroup', () => {
  // Tracks real visibility so a second Esc sees what the first one hid.
  function pad(opts: { escGroup?: string; userPinned?: boolean }): OverlayState {
    const state = fakeState({ visible: true, ...opts })
    let visible = true
    const win = state.win as unknown as { isVisible: () => boolean; hide: () => void }
    win.isVisible = () => visible
    win.hide = vi.fn(() => {
      visible = false
    })
    return state
  }
  const isHidden = (s: OverlayState) => !s.win!.isVisible()

  beforeEach(() => {
    overlays.clear()
    focusHolder.current = null
  })

  it('hides every unpinned visible member of the group in one call', () => {
    const a = pad({ escGroup: 'g' })
    const b = pad({ escGroup: 'g', userPinned: true })
    const c = pad({ escGroup: 'g' })
    overlays.set('pad-a', a)
    overlays.set('pad-b', b)
    overlays.set('pad-c', c)
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(true)
    expect(isHidden(a)).toBe(true)
    expect(isHidden(c)).toBe(true)
    expect(isHidden(b)).toBe(false)
  })

  it('a focused non-group overlay is hidden alone first', () => {
    const a = pad({ escGroup: 'g' })
    const c = pad({ escGroup: 'g' })
    const cheat = pad({})
    overlays.set('pad-a', a)
    overlays.set('pad-c', c)
    overlays.set('cheat-sheets', cheat)
    focusHolder.current = cheat.win
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(true)
    expect(isHidden(cheat)).toBe(true)
    expect(isHidden(a)).toBe(false)
    expect(isHidden(c)).toBe(false)
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(true)
    expect(isHidden(a)).toBe(true)
    expect(isHidden(c)).toBe(true)
  })

  it('focused group member hides its whole group', () => {
    const a = pad({ escGroup: 'g' })
    const c = pad({ escGroup: 'g' })
    overlays.set('pad-a', a)
    overlays.set('pad-c', c)
    focusHolder.current = a.win
    expect(hideFocusedOrAnyVisibleSecondaryOverlay()).toBe(true)
    expect(isHidden(a)).toBe(true)
    expect(isHidden(c)).toBe(true)
  })
})
