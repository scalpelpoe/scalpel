import { UiohookKey, uIOhook } from 'uiohook-napi'
import { gateOnAccessibility } from './native/macos'
import { syncGameModifiers } from './native/macos-keys'
import { layoutKeycode } from './native/windows-keyboard-layout'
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

const hook = { start: () => uIOhook.start(), stop: () => uIOhook.stop() }
const lifecycle = process.platform === 'darwin' ? gateOnAccessibility(hook) : hook

/** uiohook-napi's global hook. Its listeners also see the keys this process
 *  injects, so it cannot tell physical presses apart. */
export const uiohookInput: InputHook = {
  on: (event, listener) => register[event](listener),
  start: () => lifecycle.start(),
  stop: () => lifecycle.stop(),
  keyTap: keys.keyTap,
  keyToggle: keys.keyToggle,
  seesInjectedKeys: true,
  physicallyHeld: () => null,
  layoutKeycode,
}
