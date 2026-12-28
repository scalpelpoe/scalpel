import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  captureKWinArea: vi.fn(),
  overlay: {
    targetHasFocus: true,
    targetBounds: { x: 0, y: 0, width: 1920, height: 1080 },
  },
}))

vi.mock('electron', () => ({
  desktopCapturer: { getSources: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
  screen: { getDisplayNearestPoint: vi.fn() },
}))

vi.mock('electron-overlay-window', () => ({
  OverlayController: mock.overlay,
}))

vi.mock('./kwin-capture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./kwin-capture')>()
  return {
    ...actual,
    captureKWinArea: mock.captureKWinArea,
  }
})

import { createWaylandCapture } from './capture'
import { parseScreenShot2Meta, rawToBgra } from './kwin-capture'

describe('parseScreenShot2Meta', () => {
  it('parses valid gdbus ScreenShot2 GVariant output', () => {
    const out =
      "({'format': <uint32 16>, 'height': <uint32 1080>, 'scale': <1.0>, 'stride': <uint32 7680>, 'type': <'raw'>, 'width': <uint32 1920>},)"
    expect(parseScreenShot2Meta(out)).toEqual({
      format: 16,
      width: 1920,
      height: 1080,
      stride: 7680,
    })
  })

  it('returns null when required fields are missing', () => {
    expect(parseScreenShot2Meta("({'width': <uint32 100>, 'height': <uint32 100>},)")).toBeNull()
  })

  it('returns null for zero dimensions or invalid stride', () => {
    expect(
      parseScreenShot2Meta(
        "({'format': <uint32 16>, 'width': <uint32 0>, 'height': <uint32 10>, 'stride': <uint32 40>},)",
      ),
    ).toBeNull()
    expect(
      parseScreenShot2Meta(
        "({'format': <uint32 16>, 'width': <uint32 10>, 'height': <uint32 10>, 'stride': <uint32 20>},)",
      ),
    ).toBeNull()
  })
})

describe('rawToBgra', () => {
  it('swaps R/B and forces opaque alpha for format 16 (RGBX8888)', () => {
    const raw = Buffer.from([10, 20, 30, 0, 40, 50, 60, 128])
    const out = rawToBgra(raw, { format: 16, width: 2, height: 1, stride: 8 })
    expect(out).toEqual(Buffer.from([30, 20, 10, 255, 60, 50, 40, 255]))
  })

  it('swaps R/B and preserves alpha for format 17 (RGBA8888)', () => {
    const raw = Buffer.from([10, 20, 30, 77])
    const out = rawToBgra(raw, { format: 17, width: 1, height: 1, stride: 4 })
    expect(out).toEqual(Buffer.from([30, 20, 10, 77]))
  })

  it('passes through BGRA and strips row padding for format 5 (ARGB32)', () => {
    // 2x2 image with stride=12 (4 bytes padding per row)
    const raw = Buffer.from([1, 2, 3, 255, 4, 5, 6, 255, 99, 99, 99, 99, 7, 8, 9, 255, 10, 11, 12, 255, 88, 88, 88, 88])
    const out = rawToBgra(raw, { format: 5, width: 2, height: 2, stride: 12 })
    expect(out).toEqual(Buffer.from([1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255]))
  })

  it('returns null for unsupported formats or truncated buffers', () => {
    expect(rawToBgra(Buffer.alloc(16), { format: 29, width: 2, height: 2, stride: 8 })).toBeNull()
    expect(rawToBgra(Buffer.alloc(4), { format: 16, width: 2, height: 2, stride: 8 })).toBeNull()
  })
})

describe('createWaylandCapture on KDE', () => {
  const native = { canCapture: () => false, capture: vi.fn() }
  const sampleFrame = {
    data: Buffer.from([1, 2, 3, 255]),
    width: 1920,
    height: 1080,
    gameSize: { width: 1920, height: 1080 },
    scale: 1,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mock.overlay.targetHasFocus = true
    mock.overlay.targetBounds = { x: 0, y: 0, width: 1920, height: 1080 }
  })

  it('returns captured frame when captureKWinArea succeeds and game stays focused', async () => {
    mock.captureKWinArea.mockResolvedValue(sampleFrame)
    const cap = createWaylandCapture(native, true, () => ['Path of Exile 2'])
    expect(await cap.captureGame()).toEqual({ frame: sampleFrame })
    expect(mock.captureKWinArea).toHaveBeenCalledWith({ x: 0, y: 0, width: 1920, height: 1080 }, true)
  })

  it('returns no-source when captureKWinArea returns null', async () => {
    mock.captureKWinArea.mockResolvedValue(null)
    const cap = createWaylandCapture(native, true, () => ['Path of Exile 2'])
    expect(await cap.captureGame()).toEqual({ frame: null, failure: 'no-source' })
  })

  it('returns focus if focus drops during capture without skipFocusGate', async () => {
    mock.captureKWinArea.mockImplementation(async () => {
      mock.overlay.targetHasFocus = false
      return sampleFrame
    })
    const cap = createWaylandCapture(native, true, () => ['Path of Exile 2'])
    expect(await cap.captureGame()).toEqual({ frame: null, failure: 'focus' })
  })
})
