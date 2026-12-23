import { beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  connect: vi.fn<() => unknown>(() => ({})),
  disconnect: vi.fn<() => number>(() => 0),
  connectionError: vi.fn<() => number>(() => 0),
  changeAttributes: vi.fn<(connection: unknown, window: number, mask: number, values: Buffer) => number>(() => 7),
  check: vi.fn<() => unknown>(() => null),
  free: vi.fn(),
}))

vi.mock('koffi', () => ({
  default: {
    load: () => ({
      func: (name: string) => {
        if (name.includes('xcb_connection_has_error')) return mock.connectionError
        if (name.includes('xcb_connect')) return mock.connect
        if (name.includes('xcb_disconnect')) return mock.disconnect
        if (name === 'xcb_change_window_attributes') return mock.changeAttributes
        if (name === 'xcb_request_check') return mock.check
        throw new Error(`unexpected binding ${name}`)
      },
    }),
    free: mock.free,
  },
}))

import { makeOverrideRedirect } from './x11-override'

beforeEach(() => {
  vi.clearAllMocks()
  mock.connect.mockReturnValue({})
  mock.connectionError.mockReturnValue(0)
  mock.changeAttributes.mockReturnValue(7)
  mock.check.mockReturnValue(null)
})

it('marks the window override-redirect on a short-lived connection', () => {
  const connection = {}
  mock.connect.mockReturnValue(connection)
  expect(makeOverrideRedirect(Buffer.from([0x78, 0x56, 0, 0]))).toBe(true)
  expect(mock.connect).toHaveBeenCalledWith(null, null)
  expect(mock.changeAttributes).toHaveBeenCalledWith(connection, 0x5678, 1 << 9, expect.any(Buffer))
  expect(mock.check).toHaveBeenCalledWith(connection, 7)
  expect(mock.disconnect).toHaveBeenCalledWith(connection)
})

it('reports failure when the X server is unreachable', () => {
  mock.connect.mockReturnValue(null)
  expect(makeOverrideRedirect(Buffer.from([1, 0, 0, 0]))).toBe(false)
  expect(mock.disconnect).not.toHaveBeenCalled()
})

it('disconnects when the connection has an error', () => {
  const connection = {}
  mock.connect.mockReturnValue(connection)
  mock.connectionError.mockReturnValue(1)
  expect(makeOverrideRedirect(Buffer.from([1, 0, 0, 0]))).toBe(false)
  expect(mock.changeAttributes).not.toHaveBeenCalled()
  expect(mock.disconnect).toHaveBeenCalledWith(connection)
})

it('frees a request error and reports failure', () => {
  const connection = {}
  const error = {}
  mock.connect.mockReturnValue(connection)
  mock.check.mockReturnValue(error)
  expect(makeOverrideRedirect(Buffer.from([1, 0, 0, 0]))).toBe(false)
  expect(mock.free).toHaveBeenCalledWith(error)
  expect(mock.disconnect).toHaveBeenCalledWith(connection)
})

it('reports failure when a native call throws or the handle is unusable', () => {
  mock.connect.mockImplementationOnce(() => {
    throw new Error('libxcb unavailable')
  })
  expect(makeOverrideRedirect(Buffer.from([1, 0, 0, 0]))).toBe(false)
  expect(makeOverrideRedirect(Buffer.alloc(0))).toBe(false)
})
