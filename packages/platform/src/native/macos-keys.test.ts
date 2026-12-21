import { beforeEach, expect, it } from 'vitest'
import { syncGameModifiers } from './macos-keys'

const CTRL = 1
const ALT = 2
const C = 10
const V = 11
const ENTER = 12

/** Stands in for the macOS client: each press uses the modifiers that came with
 *  the key event before it, and modifier keys alone change nothing. */
let pressed: string[]
let keys: ReturnType<typeof syncGameModifiers>

beforeEach(() => {
  pressed = []
  const down = new Set<number>()
  // The user's hotkey is the last key the game saw, with Command held.
  let remembered = 'cmd'
  const names: Record<number, string> = { [CTRL]: 'ctrl', [ALT]: 'alt', [C]: 'c', [V]: 'v', [ENTER]: 'enter' }
  const event = (key: number, isPress: boolean): void => {
    if (isPress) pressed.push([remembered, names[key]].filter(Boolean).join('+'))
    remembered = [...down].map((modifier) => names[modifier]).join('+')
  }
  const isModifier = (key: number): boolean => key === CTRL || key === ALT
  keys = syncGameModifiers(
    {
      keyToggle: (key, state) => {
        if (!isModifier(key)) event(key, state === 'down')
        else if (state === 'down') down.add(key)
        else down.delete(key)
      },
      keyTap: (key) => {
        event(key, true)
        event(key, false)
      },
    },
    isModifier,
  )
})

it('copies on the first try, whatever the user pressed last', () => {
  keys.keyToggle(CTRL, 'down')
  keys.keyTap(C)
  keys.keyToggle(CTRL, 'up')
  expect(pressed).toEqual(['ctrl+c'])
})

it('leaves no modifier behind for the next key', () => {
  keys.keyToggle(CTRL, 'down')
  keys.keyToggle(ALT, 'down')
  keys.keyTap(C)
  keys.keyToggle(ALT, 'up')
  keys.keyToggle(CTRL, 'up')
  keys.keyToggle(V, 'down')
  expect(pressed).toEqual(['ctrl+alt+c', 'v'])
})

it('sends a chat paste as Enter, Ctrl+V, Enter', () => {
  keys.keyTap(ENTER)
  keys.keyTap(V, [CTRL])
  keys.keyTap(ENTER)
  expect(pressed).toEqual(['enter', 'ctrl+v', 'enter'])
})
