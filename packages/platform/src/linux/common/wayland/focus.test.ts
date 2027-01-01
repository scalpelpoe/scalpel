import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

const net = vi.hoisted(() => ({ createConnection: vi.fn() }))
vi.mock('node:net', () => net)
const x11 = vi.hoisted(() => ({ readX11ActiveWindow: vi.fn() }))
vi.mock('../x11-xwayland/active-window', () => x11)
vi.mock('../../../common/diagnostics', () => ({ reportBreadcrumb: vi.fn() }))

import { activatedEntry, matchesWaylandGameToplevel, onWaylandGameFocusChange, readWaylandGameFocus } from './focus'

describe('Wayland game toplevel matching', () => {
  it('accepts a native PoE window by title, app id, or known wrapper', () => {
    expect(matchesWaylandGameToplevel('Path of Exile', null)).toBe(true)
    expect(matchesWaylandGameToplevel('Path of Exile 2', 'pathofexilesteam.exe')).toBe(true)
    expect(matchesWaylandGameToplevel('Path of Exile 2', 'steam_app_2694490')).toBe(true)
    expect(matchesWaylandGameToplevel(null, 'com.poe.game')).toBe(true)
    expect(matchesWaylandGameToplevel('Path of Exile 2 (GOG)', 'wine')).toBe(true)
  })

  it('rejects launcher windows, utility windows, and untrusted titles', () => {
    expect(matchesWaylandGameToplevel('Path of Exile', 'steam.exe')).toBe(false)
    expect(matchesWaylandGameToplevel('Path of Exile Trade', null)).toBe(false)
    expect(matchesWaylandGameToplevel('Path of Exile', 'com.example.Other')).toBe(false)
    expect(matchesWaylandGameToplevel('Terminal', 'com.example.Other')).toBe(false)
    expect(matchesWaylandGameToplevel(null, null)).toBe(false)
  })
})

describe('zwlr activated toplevel selection', () => {
  it('returns null when no toplevel is activated (a layer surface holds focus)', () => {
    expect(activatedEntry<number, { active: boolean }>([])).toBeNull()
    expect(
      activatedEntry([
        [1, { active: false }],
        [2, { active: false }],
      ]),
    ).toBeNull()
  })

  it('returns the activated toplevel entry', () => {
    const active = { active: true }
    expect(
      activatedEntry([
        [1, { active: false }],
        [2, active],
      ]),
    ).toEqual([2, active])
  })
})

describe('Wayland focus tracking lifecycle', () => {
  const argv = process.argv
  const platform = process.platform

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(process, 'platform', { value: 'linux' })
    vi.stubEnv('WAYLAND_DISPLAY', 'wayland-1')
    vi.stubEnv('XDG_RUNTIME_DIR', '/run/user/1000')
    net.createConnection.mockReset().mockImplementation(() => Object.assign(new EventEmitter(), { write: vi.fn() }))
  })
  afterEach(() => {
    for (const { value } of net.createConnection.mock.results) value.emit('close')
    process.argv = argv
    Object.defineProperty(process, 'platform', { value: platform })
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })

  it('stays off in an X11 process inside a Wayland session', () => {
    process.argv = [...argv, '--ozone-platform=x11']
    readWaylandGameFocus()
    onWaylandGameFocusChange(() => {})()
    expect(net.createConnection).not.toHaveBeenCalled()
  })

  it('waits before reconnecting after the compositor drops the socket', () => {
    process.argv = [...argv, '--ozone-platform=wayland']
    readWaylandGameFocus()
    readWaylandGameFocus()
    expect(net.createConnection).toHaveBeenCalledExactlyOnceWith(join('/run/user/1000', 'wayland-1'))

    net.createConnection.mock.results[0].value.emit('close')
    readWaylandGameFocus()
    expect(net.createConnection).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(5000)
    readWaylandGameFocus()
    expect(net.createConnection).toHaveBeenCalledTimes(2)
  })

  it('reads the X11 active window when the compositor offers no toplevel protocol', () => {
    process.argv = [...argv, '--ozone-platform=wayland']
    vi.advanceTimersByTime(20_000)
    readWaylandGameFocus()
    const connection = net.createConnection.mock.results[0].value as EventEmitter & { write: Mock }
    connection.emit('connect')
    // wl_display.sync carries the callback id the compositor answers.
    const callback = (connection.write.mock.calls[1][0] as Buffer).readUInt32LE(8)
    expect(callback).toBe(3)

    x11.readX11ActiveWindow.mockReturnValue({
      title: 'Path of Exile 2',
      instance: 'steam_app_2694490',
      className: 'steam_app_2694490',
    })
    const done = Buffer.alloc(12)
    done.writeUInt32LE(callback, 0)
    done.writeUInt16LE(12, 6)
    connection.emit('data', done)
    expect(readWaylandGameFocus()).toMatchObject({ game: true, variant: 2, source: 'x11-active-window' })

    x11.readX11ActiveWindow.mockReturnValue(null)
    vi.advanceTimersByTime(250)
    expect(readWaylandGameFocus()).toBeNull()
  })

  it('waits for the whole window before calling it the game', () => {
    process.argv = [...argv, '--ozone-platform=wayland']
    vi.advanceTimersByTime(60_000)
    const seen: Array<boolean | undefined> = []
    const stop = onWaylandGameFocusChange((focus) => seen.push(focus?.game))
    const connection = net.createConnection.mock.results[0].value as EventEmitter & { write: Mock }
    connection.emit('connect')

    const word = (value: number): Buffer => {
      const buffer = Buffer.alloc(4)
      buffer.writeUInt32LE(value)
      return buffer
    }
    const text = (value: string): Buffer => {
      const size = Buffer.byteLength(value) + 1
      return Buffer.concat([word(size), Buffer.from(value), Buffer.alloc(1 + ((4 - (size % 4)) % 4))])
    }
    const send = (object: number, opcode: number, ...args: Buffer[]): void => {
      const body = Buffer.concat(args)
      connection.emit('data', Buffer.concat([word(object), word(((body.length + 8) << 16) | opcode), body]))
    }
    const manager = 4
    const window = 0xff000001
    send(2, 0, word(1), text('zwlr_foreign_toplevel_manager_v1'), word(3))
    send(manager, 0, word(window))
    send(window, 4, word(4), word(2))
    send(window, 0, text('Path of Exile'))
    send(window, 1, text('steam'))
    expect(seen).toEqual([])
    send(window, 5)
    expect(seen).toEqual([false])
    stop()
  })
})
