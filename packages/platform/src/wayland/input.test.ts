import type { NativeInputEvent } from 'electron-overlay-window'
import { UiohookKey } from 'uiohook-napi'
import { describe, expect, it, vi } from 'vitest'
import type { InputKeyEvent, InputWheelEvent } from '../types'
import { createWaylandInput, evdevToUiohook, uiohookToEvdev } from './input'

const KEY_LEFTCTRL = 29
const KEY_LEFTSHIFT = 42
const KEY_C = 46

function setup() {
  let send: (event: NativeInputEvent) => void = () => {}
  const native = {
    listen: vi.fn((listener: (event: NativeInputEvent) => void) => {
      send = listener
      return () => {}
    }),
    key: vi.fn(() => true),
    probePointer: vi.fn(async () => ({ x: 40, y: 50 })),
  }
  const { input } = createWaylandInput({ native, overlayPointer: () => null })
  return { input, native, send: (event: NativeInputEvent) => send(event) }
}

describe('key code mapping', () => {
  it('maps scancodes and extended keys both ways', () => {
    expect(uiohookToEvdev(UiohookKey.C)).toBe(KEY_C)
    expect(uiohookToEvdev(UiohookKey.ArrowLeft)).toBe(105)
    expect(evdevToUiohook(105)).toBe(UiohookKey.ArrowLeft)
    expect(evdevToUiohook(KEY_C)).toBe(UiohookKey.C)
  })

  it('reports numpad keys as digits, which evdev cannot tell from navigation', () => {
    expect(uiohookToEvdev(UiohookKey.NumpadArrowLeft)).toBe(75)
    expect(evdevToUiohook(75)).toBe(UiohookKey.Numpad4)
  })

  it('has no code for keys outside the tables', () => {
    expect(evdevToUiohook(0x2ff)).toBeNull()
    expect(uiohookToEvdev(0)).toBeNull()
  })
})

describe('wayland input', () => {
  it('delivers evdev keys with the held modifiers', () => {
    const { input, send } = setup()
    const keydown = vi.fn<(e: InputKeyEvent) => void>()
    input.on('keydown', keydown)
    input.start()

    send({ type: 'keydown', code: KEY_LEFTCTRL, repeat: false })
    send({ type: 'keydown', code: KEY_C, repeat: false })

    expect(keydown).toHaveBeenLastCalledWith(expect.objectContaining({ keycode: UiohookKey.C, ctrlKey: true }))
  })

  it('types with the virtual keyboard, releasing modifiers last', () => {
    const { input, native } = setup()
    input.keyTap(UiohookKey.C, [UiohookKey.Ctrl])
    expect(native.key.mock.calls).toEqual([
      [KEY_LEFTCTRL, true],
      [KEY_C, true],
      [KEY_C, false],
      [KEY_LEFTCTRL, false],
    ])
  })

  it('releases a virtually held modifier with the physical key', () => {
    const { input, native, send } = setup()
    input.start()
    input.keyToggle(UiohookKey.Ctrl, 'down')
    send({ type: 'keyup', code: KEY_LEFTCTRL, repeat: false })
    send({ type: 'keyup', code: KEY_LEFTCTRL, repeat: false })
    expect(native.key.mock.calls).toEqual([
      [KEY_LEFTCTRL, true],
      [KEY_LEFTCTRL, false],
    ])
  })

  it('applies physically held modifiers to typed keys until the user releases them', () => {
    const { input, native, send } = setup()
    input.start()
    send({ type: 'keydown', code: KEY_LEFTCTRL, repeat: false })
    input.keyTap(UiohookKey.C)
    send({ type: 'keyup', code: KEY_LEFTCTRL, repeat: false })
    expect(native.key.mock.calls).toEqual([
      [KEY_LEFTCTRL, true],
      [KEY_C, true],
      [KEY_C, false],
      [KEY_LEFTCTRL, false],
    ])
  })

  it('keeps a modifier released for the game while the user still holds it', () => {
    const { input, native, send } = setup()
    input.start()
    send({ type: 'keydown', code: KEY_LEFTSHIFT, repeat: false })
    input.keyToggle(UiohookKey.Shift, 'up')
    input.keyTap(UiohookKey.C)
    expect(native.key.mock.calls).toEqual([
      [KEY_C, true],
      [KEY_C, false],
    ])
    expect(input.physicallyHeld(UiohookKey.Shift)).toBe(true)
    send({ type: 'keyup', code: KEY_LEFTSHIFT, repeat: false })
    expect(input.physicallyHeld(UiohookKey.Shift)).toBe(false)
  })

  it('releases virtual keys when input stops', () => {
    const { input, native } = setup()
    input.start()
    input.keyToggle(UiohookKey.Ctrl, 'down')
    input.stop()
    expect(native.key.mock.calls).toEqual([
      [KEY_LEFTCTRL, true],
      [KEY_LEFTCTRL, false],
    ])
  })

  it('flips the wheel direction and only probes the pointer with a modifier held', async () => {
    const { input, native, send } = setup()
    const wheel = vi.fn<(e: InputWheelEvent) => void>()
    input.on('wheel', wheel)
    input.start()

    send({ type: 'wheel', delta: 1, horizontal: false })
    expect(wheel).toHaveBeenLastCalledWith(expect.objectContaining({ rotation: -1, x: 0, y: 0 }))
    expect(native.probePointer).not.toHaveBeenCalled()

    send({ type: 'keydown', code: KEY_LEFTCTRL, repeat: false })
    send({ type: 'wheel', delta: -1, horizontal: false })
    await vi.waitFor(() =>
      expect(wheel).toHaveBeenLastCalledWith(expect.objectContaining({ rotation: 1, x: 40, y: 50, ctrlKey: true })),
    )
    expect(native.probePointer).toHaveBeenCalledOnce()
  })
})
