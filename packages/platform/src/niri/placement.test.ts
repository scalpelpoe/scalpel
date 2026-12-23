import { describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ exec: vi.fn(async () => ({})) }))
vi.mock('node:child_process', () => ({ execFile: vi.fn() }))
vi.mock('node:util', () => ({ promisify: () => mock.exec }))

import { centeredOn, moveFloatingWindow } from './placement'
import type { NiriOutput } from './policy'

const output = (x: number, y: number, width: number, height: number): NiriOutput => ({
  name: 'DP-2',
  logical: { x, y, width, height, scale: 1 },
  physical: { x, y, width, height },
})

describe('niri window placement', () => {
  it('starts a client-positioned window in the middle of the output', () => {
    // niri floats a window whose client asked for a position and centres it
    // there, so this is where the window starts before it is moved.
    expect(centeredOn(output(0, 0, 2560, 1440), { width: 24, height: 24 })).toEqual({ x: 1268, y: 708 })
    expect(centeredOn(output(0, 0, 2560, 1440), { width: 400, height: 300 })).toEqual({ x: 1080, y: 570 })
  })

  it('centres on the output the window was created on', () => {
    expect(centeredOn(output(2560, 0, 2560, 1440), { width: 100, height: 100 })).toEqual({ x: 3790, y: 670 })
  })

  it('sends a signed, rounded delta to the compositor', async () => {
    await moveFloatingWindow(42, 100.4, -20.6)
    expect(mock.exec).toHaveBeenCalledWith(
      'niri',
      ['msg', 'action', 'move-floating-window', '--id', '42', '--x', '+100', '--y', '-21'],
      { timeout: 1000 },
    )
  })
})
