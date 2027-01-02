import { describe, expect, it } from 'vitest'
import {
  BTN_LEFT,
  BTN_RIGHT,
  EV_KEY,
  EV_REL,
  GAP_MS,
  HOLD_MS,
  type InputEvent,
  MouseTranslator,
  REL_WHEEL,
  REL_WHEEL_HI_RES,
} from './wheel-click-linux-core'

const wheel = (value: number): InputEvent => ({ type: EV_REL, code: REL_WHEEL, value })
const hiRes = (value: number): InputEvent => ({ type: EV_REL, code: REL_WHEEL_HI_RES, value })
const button = (code: number, value: number): InputEvent => ({ type: EV_KEY, code, value })
const keys = (events: InputEvent[]): Array<[number, number]> =>
  events.filter((e) => e.type === EV_KEY).map((e) => [e.code, e.value])

/** Run the queue for a while and collect the button edges. */
function drain(t: MouseTranslator, from: number): Array<[number, number]> {
  const out: InputEvent[] = []
  for (let now = from; now < from + 2000; now++) out.push(...t.tick(now))
  return keys(out)
}

const click = (code: number): Array<[number, number]> => [
  [code, 1],
  [code, 0],
]

describe('MouseTranslator', () => {
  it('turns one notch up or down into one click and swallows the wheel', () => {
    for (const value of [1, -1]) {
      const t = new MouseTranslator(false)
      expect(t.input(wheel(value), 'left', 1000)).toEqual([])
      expect(drain(t, 1000)).toEqual(click(BTN_LEFT))
    }
  })

  it('counts a hi-res notch once although both axes report it', () => {
    const t = new MouseTranslator(true)
    expect(t.input(hiRes(120), 'left', 1000)).toEqual([])
    expect(t.input(wheel(1), 'left', 1000)).toEqual([])
    expect(drain(t, 1000)).toEqual(click(BTN_LEFT))
  })

  it('clicks once per notch of accumulated hi-res fractions', () => {
    const t = new MouseTranslator(true)
    for (let i = 0; i < 8; i++) t.input(hiRes(30), 'left', 1000 + i)
    expect(drain(t, 1010)).toEqual([...click(BTN_LEFT), ...click(BTN_LEFT)])
  })

  it('never makes more than one click from one event', () => {
    const t = new MouseTranslator(false)
    t.input(wheel(5), 'left', 1000)
    expect(drain(t, 1000)).toEqual(click(BTN_LEFT))
  })

  it('spaces quick notches into separate clicks', () => {
    const t = new MouseTranslator(false)
    t.input(wheel(1), 'left', 1000)
    t.input(wheel(1), 'left', 1001)
    expect(keys(t.tick(1001))).toEqual([[BTN_LEFT, 1]])
    expect(t.tick(1001 + HOLD_MS - 1)).toEqual([])
    expect(keys(t.tick(1001 + HOLD_MS))).toEqual([[BTN_LEFT, 0]])
    expect(t.tick(1001 + HOLD_MS + GAP_MS - 1)).toEqual([])
    expect(keys(t.tick(1001 + HOLD_MS + GAP_MS))).toEqual([[BTN_LEFT, 1]])
  })

  it('can right click', () => {
    const t = new MouseTranslator(false)
    t.input(wheel(1), 'right', 1000)
    expect(drain(t, 1000)).toEqual(click(BTN_RIGHT))
  })

  it('clicks left for up and right for down in split mode', () => {
    const t = new MouseTranslator(false)
    t.input(wheel(1), 'split', 1000)
    t.input(wheel(-1), 'split', 1001)
    expect(drain(t, 1001)).toEqual([...click(BTN_LEFT), ...click(BTN_RIGHT)])
  })

  it('forwards everything that is not the vertical wheel', () => {
    const t = new MouseTranslator(false)
    const move = { type: EV_REL, code: 0, value: 4 }
    expect(t.input(move, 'left', 0)).toEqual([move])
    expect(t.input(button(BTN_RIGHT, 1), 'left', 0)).toEqual([button(BTN_RIGHT, 1)])
  })

  it('does not release a button the user is holding', () => {
    const t = new MouseTranslator(false)
    t.input(button(BTN_LEFT, 1), 'left', 1000)
    t.input(wheel(1), 'left', 1001)
    expect(drain(t, 1001)).toEqual([])
  })

  it('ends its own press before forwarding the user press of the same button', () => {
    const t = new MouseTranslator(false)
    t.input(wheel(1), 'left', 1000)
    t.tick(1000)
    expect(keys(t.input(button(BTN_LEFT, 1), 'left', 1001))).toEqual(click(BTN_LEFT).reverse())
    expect(drain(t, 1001)).toEqual([])
  })

  it('lifts held buttons and drops queued clicks on release', () => {
    const t = new MouseTranslator(false)
    t.input(wheel(1), 'left', 1000)
    t.tick(1000)
    t.input(wheel(1), 'left', 1001)
    t.input(button(BTN_RIGHT, 1), 'left', 1002)
    expect(keys(t.release()).sort()).toEqual([
      [BTN_LEFT, 0],
      [BTN_RIGHT, 0],
    ])
    expect(t.busy).toBe(false)
  })
})
