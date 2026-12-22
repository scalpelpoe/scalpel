import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type FakeSpec = {
  id: string
  htmlEntry: string
  gateShow?: () => boolean
  onFirstShow?: (win: unknown) => void
  onFailure?: () => void
}

const registeredSpecs: FakeSpec[] = []
const fakeOverlay = {
  show: vi.fn(),
  hide: vi.fn(),
  toggle: vi.fn(),
  isVisible: vi.fn(() => false),
  send: vi.fn(),
  getWindow: vi.fn(() => null),
  setBoundsProgrammatic: vi.fn(),
  setBoundsProgrammaticOnce: vi.fn(),
  setSizeProgrammatic: vi.fn(),
  hideKeepingRestore: vi.fn(),
  setPersistOverOthers: vi.fn(),
  getPersistOverOthers: vi.fn(() => false),
}

const tracker = { events: new EventEmitter(), targetHasFocus: true }
vi.mock('./diagnostics', () => ({ guardNativeListener: (_label: string, fn: () => void) => fn }))
vi.mock('@scalpel/platform', () => ({ platform: () => ({ windowTracker: tracker }) }))
vi.mock('./windowing', () => ({
  isAnyScalpelWindowFocused: () => false,
  registerSecondaryOverlay: (spec: FakeSpec) => {
    registeredSpecs.push(spec)
    return fakeOverlay
  },
}))
vi.mock('./client-log', () => ({
  forwardZoneChangesTo: vi.fn(),
  sendCurrentZoneTo: vi.fn(),
}))

describe('pinned-zone gateShow', () => {
  beforeEach(() => {
    vi.resetModules()
    registeredSpecs.length = 0
    vi.clearAllMocks()
  })

  it('gateShow reflects the last renderer visibility report', async () => {
    const { registerPinnedZoneOverlay, setPinnedZoneRendererVisible } = await import('./pinned-zone')
    registerPinnedZoneOverlay({ storedAnchor: () => undefined, onAnchorChanged: () => {} })
    const spec = registeredSpecs[0]

    expect(spec.gateShow?.()).toBe(false)

    setPinnedZoneRendererVisible(true)
    expect(spec.gateShow?.()).toBe(true)

    setPinnedZoneRendererVisible(false)
    expect(spec.gateShow?.()).toBe(false)
  })

  it('does not call overlay.show() when pinning is disabled, but gateShow still flips true', async () => {
    const { registerPinnedZoneOverlay, setPinnedZoneRendererVisible } = await import('./pinned-zone')
    registerPinnedZoneOverlay({ storedAnchor: () => undefined, onAnchorChanged: () => {} })
    const spec = registeredSpecs[0]

    setPinnedZoneRendererVisible(true)

    expect(fakeOverlay.show).not.toHaveBeenCalled()
    expect(spec.gateShow?.()).toBe(true)
  })

  it('setPinnedZoneRendererVisible(false) calls hideKeepingRestore, not hide', async () => {
    const { registerPinnedZoneOverlay, applyPinnedZoneEnabled, setPinnedZoneRendererVisible } = await import(
      './pinned-zone'
    )
    registerPinnedZoneOverlay({ storedAnchor: () => undefined, onAnchorChanged: () => {} })
    applyPinnedZoneEnabled(true)
    vi.clearAllMocks()

    setPinnedZoneRendererVisible(false)

    expect(fakeOverlay.hideKeepingRestore).toHaveBeenCalled()
    expect(fakeOverlay.hide).not.toHaveBeenCalled()
  })

  it('applyPinnedZoneEnabled(false) calls overlay.hide()', async () => {
    const { registerPinnedZoneOverlay, applyPinnedZoneEnabled } = await import('./pinned-zone')
    registerPinnedZoneOverlay({ storedAnchor: () => undefined, onAnchorChanged: () => {} })
    vi.clearAllMocks()

    applyPinnedZoneEnabled(false)

    expect(fakeOverlay.hide).toHaveBeenCalled()
  })

  it('registers as a persistent overlay so Esc never dismisses it', async () => {
    const { registerPinnedZoneOverlay } = await import('./pinned-zone')
    registerPinnedZoneOverlay({ storedAnchor: () => undefined, onAnchorChanged: () => {} })

    expect(fakeOverlay.setPersistOverOthers).toHaveBeenCalledWith(true)
  })
})

describe('pinned-zone crash recovery', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    registeredSpecs.length = 0
    tracker.events.removeAllListeners()
    tracker.targetHasFocus = true
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function setup(pinned: boolean): Promise<FakeSpec> {
    const mod = await import('./pinned-zone')
    mod.registerPinnedZoneOverlay({ storedAnchor: () => undefined, onAnchorChanged: () => {} })
    mod.applyPinnedZoneEnabled(pinned)
    mod.setPinnedZoneRendererVisible(true)
    vi.clearAllMocks()
    return registeredSpecs[0]
  }

  it('recreates the window hidden, once per cooldown', async () => {
    const spec = await setup(true)
    spec.onFailure?.()
    expect(spec.gateShow?.()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(fakeOverlay.show).toHaveBeenCalledOnce()

    spec.onFailure?.()
    vi.advanceTimersByTime(1)
    expect(fakeOverlay.show).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(60_000)
    spec.onFailure?.()
    vi.advanceTimersByTime(1)
    expect(fakeOverlay.show).toHaveBeenCalledTimes(2)
  })

  it('waits for the game when another app has focus', async () => {
    const spec = await setup(true)
    tracker.targetHasFocus = false
    spec.onFailure?.()
    vi.advanceTimersByTime(1)
    expect(fakeOverlay.show).not.toHaveBeenCalled()
    tracker.events.emit('focus')
    vi.advanceTimersByTime(1)
    expect(fakeOverlay.show).toHaveBeenCalledOnce()
  })

  it('stays closed when pinning is off', async () => {
    const spec = await setup(false)
    spec.onFailure?.()
    vi.advanceTimersByTime(1)
    expect(fakeOverlay.show).not.toHaveBeenCalled()
  })
})
