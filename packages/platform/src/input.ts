import { EventType, UiohookKey, uIOhook } from 'uiohook-napi'
import { gateOnAccessibility } from './macos/native'
import { syncGameModifiers } from './macos/keys'
import { layoutKeycode } from './ms-windows/keyboard-layout'
import { createPointerFallback, loadWindowsPointerReaders } from './ms-windows/pointer-fallback'
import type { InputEvents, InputHook } from './types'

/** Key codes for `InputHook`: PC scancodes as uiohook reports them. */
export const Key = UiohookKey

const register: { [K in keyof InputEvents]: (listener: InputEvents[K]) => void } = {
  keydown: (listener) => uIOhook.on('keydown', listener),
  keyup: (listener) => uIOhook.on('keyup', listener),
  mousedown: (listener) => uIOhook.on('mousedown', listener),
  mouseup: (listener) => uIOhook.on('mouseup', listener),
  mousemove: (listener) => uIOhook.on('mousemove', listener),
  wheel: (listener) => uIOhook.on('wheel', listener),
}

const MODIFIER_KEYS = new Set<number>([
  Key.Ctrl,
  Key.CtrlRight,
  Key.Alt,
  Key.AltRight,
  Key.Shift,
  Key.ShiftRight,
  Key.Meta,
  Key.MetaRight,
])

const uiohookKeys: Pick<InputHook, 'keyTap' | 'keyToggle'> = {
  keyTap: (key, modifiers) => uIOhook.keyTap(key, modifiers),
  keyToggle: (key, state) => uIOhook.keyToggle(key, state),
}
const keys =
  process.platform === 'darwin' ? syncGameModifiers(uiohookKeys, (key) => MODIFIER_KEYS.has(key)) : uiohookKeys

const pointerReaders = loadWindowsPointerReaders()
const pointerFallback = pointerReaders
  ? createPointerFallback({
      ...pointerReaders,
      // Emitted as the specific event only, never as 'input', so the listener
      // below keeps seeing nothing but real hook events.
      emit: (event, payload) => uIOhook.emit(event, payload),
    })
  : null
if (pointerFallback) {
  uIOhook.on('input', (e) => {
    if (e.type !== EventType.EVENT_KEY_PRESSED && e.type !== EventType.EVENT_KEY_RELEASED)
      pointerFallback.hookDelivered()
  })
}

const hook = {
  start: () => {
    // Before the hook, which can throw: polling covers a failed start too.
    pointerFallback?.start()
    uIOhook.start()
  },
  stop: () => {
    pointerFallback?.stop()
    uIOhook.stop()
  },
}
const lifecycle = process.platform === 'darwin' ? gateOnAccessibility(hook) : hook

/** uiohook-napi's global hook. Its listeners also see the keys this process
 *  injects, so it cannot tell physical presses apart. */
export const uiohookInput: InputHook = {
  on: (event, listener) => register[event](listener),
  start: () => lifecycle.start(),
  stop: () => lifecycle.stop(),
  keyTap: keys.keyTap,
  keyToggle: keys.keyToggle,
  injectCombo: async (combo) => {
    const mods = combo.slice(0, -1)
    try {
      for (const mod of mods) keys.keyToggle(mod, 'down')
      keys.keyTap(combo[combo.length - 1])
    } finally {
      // A failed key call must not leave a modifier held down in the game.
      for (const mod of mods.reverse()) keys.keyToggle(mod, 'up')
    }
  },
  holdsKeys: true,
  seesInjectedKeys: true,
  physicallyHeld: () => null,
  mousePolled: () => pointerFallback?.active() ?? false,
  layoutKeycode,
}
