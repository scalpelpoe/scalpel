import type { InputHook } from '../types'

type KeySender = Pick<InputHook, 'keyTap' | 'keyToggle'>

/** Sends keys the way the macOS client reads them. The game applies the
 *  modifiers of the previous key event to each key press, so the first Ctrl+C
 *  after any other key is not a copy, and the key after a Ctrl+C still counts as
 *  a Ctrl press. A key-up on its own does nothing in the game but updates what it
 *  remembers, so one goes out before every tap, and another without modifiers
 *  once the last modifier is released. */
export function syncGameModifiers(send: KeySender, isModifier: (key: number) => boolean): KeySender {
  const held = new Set<number>()
  let tappedWithModifier: number | null = null

  const keyToggle = (key: number, state: 'down' | 'up'): void => {
    send.keyToggle(key, state)
    if (!isModifier(key)) return
    if (state === 'down') {
      held.add(key)
      return
    }
    held.delete(key)
    if (held.size > 0 || tappedWithModifier === null) return
    send.keyToggle(tappedWithModifier, 'up')
    tappedWithModifier = null
  }

  const keyTap = (key: number, modifiers: number[] = []): void => {
    for (const modifier of modifiers) keyToggle(modifier, 'down')
    send.keyToggle(key, 'up')
    send.keyTap(key)
    if (held.size > 0) tappedWithModifier = key
    for (const modifier of [...modifiers].reverse()) keyToggle(modifier, 'up')
  }

  return { keyTap, keyToggle }
}
