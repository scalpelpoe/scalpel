import type { FilterBlock, FilterFile } from '@shared/types'
import type { WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listeners = new Map<string, (event: { sender: WebContents }) => void>()
vi.mock('electron', () => ({
  ipcMain: { on: (channel: string, fn: (event: { sender: WebContents }) => void) => listeners.set(channel, fn) },
}))

import { emitAppEvent, emitTierChanged, moveDirection, registerPluginAppEventHandlers } from './app-events'

function fakeWindow() {
  const send = vi.fn()
  let destroyed = false
  const onDestroyed: Array<() => void> = []
  const wc = {
    send,
    isDestroyed: () => destroyed,
    once: vi.fn((_: string, fn: () => void) => onDestroyed.push(fn)),
  } as unknown as WebContents
  return {
    wc,
    send,
    watch: () => listeners.get('plugins:app-events-watch')?.({ sender: wc }),
    unwatch: () => listeners.get('plugins:app-events-unwatch')?.({ sender: wc }),
    destroy: () => {
      destroyed = true
      for (const fn of onDestroyed) fn()
    },
  }
}

const NOTHING = { type: 'no-item-found' } as const

describe('app events', () => {
  beforeEach(() => registerPluginAppEventHandlers())

  it('go once to each window that listens', () => {
    const [a, b, silent] = [fakeWindow(), fakeWindow(), fakeWindow()]
    a.watch()
    a.watch()
    b.watch()
    emitAppEvent(NOTHING)
    expect(a.send.mock.calls).toEqual([['plugins:app-event', NOTHING]])
    expect(b.send).toHaveBeenCalledTimes(1)
    expect(silent.send).not.toHaveBeenCalled()
    a.destroy()
    b.destroy()
  })

  it('keep coming while another plugin in the window still listens', () => {
    const win = fakeWindow()
    win.watch()
    win.watch()
    win.unwatch()
    emitAppEvent(NOTHING)
    expect(win.send).toHaveBeenCalledTimes(1)
    win.unwatch()
    win.unwatch()
    emitAppEvent(NOTHING)
    expect(win.send).toHaveBeenCalledTimes(1)
    win.watch()
    emitAppEvent(NOTHING)
    expect(win.send).toHaveBeenCalledTimes(2)
    expect(win.wc.once).toHaveBeenCalledTimes(1)
    win.destroy()
  })

  it('stop when the window is gone', () => {
    const win = fakeWindow()
    win.watch()
    win.destroy()
    emitAppEvent(NOTHING)
    expect(win.send).not.toHaveBeenCalled()
  })

  it('leave the direction out when there is none', () => {
    const win = fakeWindow()
    win.watch()
    emitTierChanged(['Chaos Orb'], undefined)
    emitTierChanged(['Chaos Orb'], 'down')
    expect(win.send.mock.calls.map((c) => c[1])).toEqual([
      { type: 'tier-changed', baseTypes: ['Chaos Orb'] },
      { type: 'tier-changed', baseTypes: ['Chaos Orb'], direction: 'down' },
    ])
    win.destroy()
  })
})

describe('moveDirection', () => {
  const block = (visibility: FilterBlock['visibility'], tier?: string, typePath = 'currency'): FilterBlock =>
    ({
      visibility,
      conditions: [],
      actions: [],
      tierTag: tier ? { typePath, tier } : undefined,
    }) as unknown as FilterBlock
  const direction = (from: FilterBlock, to: FilterBlock) =>
    moveDirection({ blocks: [from, to] } as unknown as FilterFile, 0, 1)

  it.each([
    ['a lower number is higher', block('Show', 't3annul'), block('Show', 't1exalted'), 'up'],
    ['a higher number is lower', block('Show', 't2'), block('Show', 't10'), 'down'],
    ['hidden is lower', block('Show', 't5'), block('Hide', 't4'), 'down'],
    ['shown is higher, whatever the number', block('Hide', 't4chaos'), block('Show', 't5alchemy'), 'up'],
    ['minimal is between the two', block('Minimal', 't1'), block('Hide', 't1'), 'down'],
    ['hidden counts without tiers too', block('Show'), block('Hide'), 'down'],
    ['a tier without a number has no place', block('Show', 't1'), block('Show', 'restex'), undefined],
    ['the same number is no move', block('Hide', 't4c'), block('Hide', 't4'), undefined],
    ['two lists have no order', block('Show', 't1'), block('Show', 't2', 'uniques'), undefined],
    ['nor do blocks without tiers', block('Show'), block('Show'), undefined],
  ])('%s', (_, from, to, expected) => {
    expect(direction(from, to)).toBe(expected)
  })

  it('has none for a block that is not there', () => {
    expect(moveDirection({ blocks: [block('Show')] } as unknown as FilterFile, 0, 5)).toBeUndefined()
  })
})
