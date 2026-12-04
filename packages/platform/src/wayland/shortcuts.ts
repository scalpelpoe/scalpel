import { UiohookKey } from 'uiohook-napi'
import type { GlobalShortcuts, InputHook } from '../types'

interface KeyCombo {
  keycode: number
  ctrl: boolean
  shift: boolean
  alt: boolean
}

const MODIFIER_PREFIX = /^(CommandOrControl|Control|Ctrl|Command|Shift|Alt|Option)\+/

const KEY_MAP: Record<string, number> = {
  ...Object.fromEntries(
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => [c, UiohookKey[c as keyof typeof UiohookKey]]),
  ),
  F1: UiohookKey.F1,
  F2: UiohookKey.F2,
  F3: UiohookKey.F3,
  F4: UiohookKey.F4,
  F5: UiohookKey.F5,
  F6: UiohookKey.F6,
  F7: UiohookKey.F7,
  F8: UiohookKey.F8,
  F9: UiohookKey.F9,
  F10: UiohookKey.F10,
  F11: UiohookKey.F11,
  F12: UiohookKey.F12,
  Space: UiohookKey.Space,
  Tab: UiohookKey.Tab,
  Escape: UiohookKey.Escape,
  Delete: UiohookKey.Delete,
  Home: UiohookKey.Home,
  End: UiohookKey.End,
  PageUp: UiohookKey.PageUp,
  PageDown: UiohookKey.PageDown,
  '0': UiohookKey['0'],
  '1': UiohookKey['1'],
  '2': UiohookKey['2'],
  '3': UiohookKey['3'],
  '4': UiohookKey['4'],
  '5': UiohookKey['5'],
  '6': UiohookKey['6'],
  '7': UiohookKey['7'],
  '8': UiohookKey['8'],
  '9': UiohookKey['9'],
  num0: UiohookKey.Numpad0,
  num1: UiohookKey.Numpad1,
  num2: UiohookKey.Numpad2,
  num3: UiohookKey.Numpad3,
  num4: UiohookKey.Numpad4,
  num5: UiohookKey.Numpad5,
  num6: UiohookKey.Numpad6,
  num7: UiohookKey.Numpad7,
  num8: UiohookKey.Numpad8,
  num9: UiohookKey.Numpad9,
  numdec: UiohookKey.NumpadDecimal,
  numadd: UiohookKey.NumpadAdd,
  numsub: UiohookKey.NumpadSubtract,
  nummult: UiohookKey.NumpadMultiply,
  numdiv: UiohookKey.NumpadDivide,
}

function parseAccelerator(accelerator: string): KeyCombo | null {
  let ctrl = false
  let shift = false
  let alt = false
  let rest = accelerator.replace(/\s+/g, '')

  let match = rest.match(MODIFIER_PREFIX)
  while (match) {
    const mod = match[1]
    if (mod === 'Shift') shift = true
    else if (mod === 'Alt' || mod === 'Option') alt = true
    else ctrl = true
    rest = rest.slice(match[0].length)
    match = rest.match(MODIFIER_PREFIX)
  }

  let keycode = 0
  if (rest.startsWith('Key:')) {
    const code = rest.split(':')[1]
    if (code && code in UiohookKey) keycode = UiohookKey[code as keyof typeof UiohookKey]
  } else if (KEY_MAP[rest]) {
    keycode = KEY_MAP[rest]
  }

  return keycode ? { keycode, ctrl, shift, alt } : null
}

type Mods = { ctrlKey: boolean; shiftKey: boolean; altKey: boolean }

/**
 * Global shortcuts without an X server or a GlobalShortcuts portal: matched
 * against evdev presses while the game has focus, and against keys typed into
 * an overlay surface. Unlike grabbed shortcuts, the game also receives the key.
 */
export class WaylandShortcuts implements GlobalShortcuts {
  private readonly bindings = new Map<string, { combo: KeyCombo; callback: () => void }>()

  constructor(input: InputHook) {
    input.on('keydown', (e) => {
      this.dispatch(e.keycode, e)
    })
  }

  /** Runs the shortcut for a key press. Returns whether one matched. */
  dispatch(keycode: number | null, mods: Mods): boolean {
    let matched = false
    for (const { combo, callback } of this.bindings.values()) {
      if (
        combo.keycode === keycode &&
        combo.ctrl === mods.ctrlKey &&
        combo.shift === mods.shiftKey &&
        combo.alt === mods.altKey
      ) {
        matched = true
        callback()
      }
    }
    return matched
  }

  register(accelerator: string, callback: () => void): boolean {
    const combo = parseAccelerator(accelerator)
    if (!combo || this.bindings.has(accelerator)) return false
    this.bindings.set(accelerator, { combo, callback })
    return true
  }

  unregister(accelerator: string): void {
    this.bindings.delete(accelerator)
  }

  unregisterAll(): void {
    this.bindings.clear()
  }

  isRegistered(accelerator: string): boolean {
    return this.bindings.has(accelerator)
  }
}
