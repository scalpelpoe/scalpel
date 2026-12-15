import { UiohookKey as Key } from 'uiohook-napi'
import { describe, expect, it, vi } from 'vitest'

vi.mock('koffi', () => ({ default: { load: () => ({ func: () => () => 0 }) } }))

import { createLayoutKeycode, uiohookKeycodeForVk } from './windows-keyboard-layout'

const VK_OEM_3 = 0xc0
const VK_OEM_7 = 0xde

// Scancode -> virtual key for the keys these tests press. US is the identity
// libuiohook assumes; French AZERTY moves "²" onto VK_OEM_7 and "m" onto the
// US semicolon position.
const US: Record<number, number> = { [Key.Backquote]: VK_OEM_3, [Key.Semicolon]: 0xba }
const AZERTY: Record<number, number> = { [Key.Backquote]: VK_OEM_7, [Key.Semicolon]: 'M'.charCodeAt(0) }
const LAYOUTS: Record<number, Record<number, number>> = { 0x0409: US, 0x040c: AZERTY }

function resolver(layout: { current: number | null }) {
  const scancodeToVk = vi.fn((sc: number, hkl: number | bigint) => LAYOUTS[Number(hkl)]?.[sc] ?? 0)
  const resolve = createLayoutKeycode({ foregroundLayout: () => layout.current, scancodeToVk })
  return { resolve, scancodeToVk }
}

describe('uiohookKeycodeForVk', () => {
  it('matches libuiohook for the OEM, letter and digit rows', () => {
    expect(uiohookKeycodeForVk(VK_OEM_3)).toBe(Key.Backquote)
    expect(uiohookKeycodeForVk(VK_OEM_7)).toBe(Key.Quote)
    expect(uiohookKeycodeForVk('M'.charCodeAt(0))).toBe(Key.M)
    expect(uiohookKeycodeForVk('7'.charCodeAt(0))).toBe(Key['7'])
  })

  it('returns null for a virtual key it does not cover', () => {
    expect(uiohookKeycodeForVk(0)).toBeNull()
  })
})

describe('createLayoutKeycode', () => {
  it('is the identity on a US layout', () => {
    const { resolve } = resolver({ current: 0x0409 })
    expect(resolve(Key.Backquote)).toBe(Key.Backquote)
  })

  it('maps the AZERTY "²" key (Backquote position) to the Quote keycode uiohook reports', () => {
    const { resolve } = resolver({ current: 0x040c })
    expect(resolve(Key.Backquote)).toBe(Key.Quote)
  })

  it('maps a position that holds a letter on the active layout', () => {
    const { resolve } = resolver({ current: 0x040c })
    expect(resolve(Key.Semicolon)).toBe(Key.M)
  })

  it('follows a layout switch', () => {
    const layout = { current: 0x040c as number | null }
    const { resolve } = resolver(layout)
    expect(resolve(Key.Backquote)).toBe(Key.Quote)
    layout.current = 0x0409
    expect(resolve(Key.Backquote)).toBe(Key.Backquote)
  })

  it('caches per layout', () => {
    const { resolve, scancodeToVk } = resolver({ current: 0x040c })
    resolve(Key.Backquote)
    resolve(Key.Backquote)
    expect(scancodeToVk).toHaveBeenCalledOnce()
  })

  it('falls back to the position when the layout or virtual key is unknown', () => {
    expect(resolver({ current: null }).resolve(Key.Backquote)).toBe(Key.Backquote)
    expect(resolver({ current: 0x0809 }).resolve(Key.Backquote)).toBe(Key.Backquote)
  })
})
