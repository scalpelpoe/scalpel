import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  pointer: { ok: true, x: -10, y: 20 },
  openDisplay: vi.fn<(name: unknown) => unknown>(() => ({})),
  closeDisplay: vi.fn<() => number>(() => 0),
  defaultRootWindow: vi.fn<() => number>(() => 1),
  queryPointer: vi.fn(
    (_display: unknown, _window: number, _rootWindow: Buffer, _child: Buffer, rootX: Buffer, rootY: Buffer) => {
      if (!mock.pointer.ok) return 0
      rootX.writeInt32LE(mock.pointer.x, 0)
      rootY.writeInt32LE(mock.pointer.y, 0)
      return 1
    },
  ),
}))

vi.mock('koffi', () => ({
  default: {
    load: () => ({
      func: (name: string) => {
        if (name === 'XOpenDisplay') return mock.openDisplay
        if (name === 'XCloseDisplay') return mock.closeDisplay
        if (name === 'XDefaultRootWindow') return mock.defaultRootWindow
        if (name === 'XQueryPointer') return mock.queryPointer
        throw new Error(`unexpected binding ${name}`)
      },
    }),
  },
}))

import { x11PointerRoot } from './x11-pointer'

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('process', { ...process, platform: 'linux' })
  mock.pointer = { ok: true, x: -10, y: 20 }
  mock.openDisplay.mockReturnValue({})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('returns the live pointer in X11 root coordinates', () => {
  expect(x11PointerRoot()).toEqual({ x: -10, y: 20 })
  expect(mock.openDisplay).toHaveBeenCalledWith(null)
  expect(mock.queryPointer).toHaveBeenCalled()
  expect(mock.closeDisplay).toHaveBeenCalledWith(mock.openDisplay.mock.results[0].value)
})

it('returns null when the display cannot be opened or queried', () => {
  mock.openDisplay.mockReturnValue(null)
  expect(x11PointerRoot()).toBeNull()
  expect(mock.queryPointer).not.toHaveBeenCalled()

  mock.openDisplay.mockReturnValue({})
  mock.pointer.ok = false
  expect(x11PointerRoot()).toBeNull()
  expect(mock.closeDisplay).toHaveBeenCalledOnce()
})

it('returns null when a native call throws', () => {
  mock.openDisplay.mockImplementationOnce(() => {
    throw new Error('libX11 unavailable')
  })
  expect(x11PointerRoot()).toBeNull()
})

it('returns null outside Linux', () => {
  vi.stubGlobal('process', { ...process, platform: 'win32' })
  expect(x11PointerRoot()).toBeNull()
  expect(mock.openDisplay).not.toHaveBeenCalled()
})
