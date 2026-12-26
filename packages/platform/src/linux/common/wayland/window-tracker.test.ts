import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WaylandHost } from 'electron-overlay-window/dist/wayland/host'
import type { WindowGeometryInfo, WindowGeometryProvider } from './geometry-provider'

const x11 = vi.hoisted(() => ({ start: vi.fn() }))

vi.mock('node-gyp-build', () => ({
  default: () => ({ start: x11.start, setTargetTitles: vi.fn(), clearTarget: vi.fn(), stopHook: vi.fn() }),
}))
vi.mock('electron-overlay-window', () => ({
  FocusArbiter: class {
    isActive = false
    setGameFocused(): void {}
    reset(): void {}
    stop(): void {}
  },
  releaseLayerKeyboards: vi.fn(),
}))
vi.mock('electron-overlay-window/dist/wayland/host', () => ({}))
vi.mock('../../../common/diagnostics', () => ({ reportBreadcrumb: vi.fn() }))
vi.mock('../game-display-mode', () => ({
  clearLinuxGameDisplayMode: vi.fn(),
  getLinuxGameDisplayModeStatus: () => ({ mode: null, source: null }),
  reportLinuxGameDisplayMode: vi.fn(),
}))

import { WaylandWindowTracker } from './window-tracker'

const host = {
  toplevels: new Map(),
  outputs: [],
  onToplevel: () => () => {},
  onOutputs: () => () => {},
  onRestart: () => () => {},
} as unknown as WaylandHost

/** A provider whose reads settle only when the test resolves them. */
function pendingProvider() {
  const reads: Array<{ titles: readonly string[]; resolve: (info: WindowGeometryInfo | null) => void }> = []
  const provider: WindowGeometryProvider = {
    id: 'test',
    reportSource: 'sway',
    read: (titles) => new Promise((resolve) => reads.push({ titles, resolve })),
  }
  return { provider, reads }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

describe('WaylandWindowTracker geometry polling', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('keeps one compositor query in flight across poll ticks', async () => {
    const { provider, reads } = pendingProvider()
    const tracker = new WaylandWindowTracker(host, ['Path of Exile'], vi.fn(), { geometryProviders: [provider] })

    vi.advanceTimersByTime(2000)
    expect(reads).toHaveLength(1)

    reads[0].resolve(null)
    await settle()
    vi.advanceTimersByTime(500)
    expect(reads).toHaveLength(2)
    tracker.stop()
  })

  it('drops an answer for old titles and queries again for the new ones', async () => {
    const { provider, reads } = pendingProvider()
    const tracker = new WaylandWindowTracker(host, ['Path of Exile'], vi.fn(), { geometryProviders: [provider] })

    tracker.setTitles(['Path of Exile 2'])
    reads[0].resolve({ bounds: { x: 0, y: 0, width: 800, height: 600 }, logical: true })
    await settle()

    expect(reads).toHaveLength(2)
    expect(reads[1].titles).toEqual(['Path of Exile 2'])
    tracker.stop()
  })
})

describe('WaylandWindowTracker X11 geometry', () => {
  it('reports the exact size when it arrives after the compositor attach', () => {
    const output = { name: 'DP-1', description: '', x: 0, y: 0, width: 1920, height: 1080, scale: 1 }
    const game = { tid: 7, title: 'Path of Exile', appId: null, activated: true, fullscreen: false, outputs: ['DP-1'] }
    const attached = { ...host, outputs: [output], toplevels: new Map([[7, game]]) } as unknown as WaylandHost
    const emit = vi.fn()
    x11.start.mockClear()
    const tracker = new WaylandWindowTracker(attached, ['Path of Exile'], emit)
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'attach', width: 1920, height: 1080 }))

    const exact = { x: 100, y: 50, width: 1280, height: 720 }
    x11.start.mock.calls[0][2]({ type: 1, ...exact })
    expect(emit).toHaveBeenLastCalledWith({ type: 'moveresize', ...exact })
    tracker.stop()
  })
})
