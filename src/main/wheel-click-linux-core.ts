// Pure event translation for the Linux wheel-click worker: what to forward to
// the virtual mouse, and when to press and release the synthetic click. Free of
// koffi and I/O so it can be unit tested.
import {
  type NotchAccumulator,
  WHEEL_DELTA,
  type WheelClickButton,
  type WheelClickOutput,
  buttonForOutput,
  takeNotches,
} from './wheel-click-shared'

export const EV_SYN = 0x00
export const EV_KEY = 0x01
export const EV_REL = 0x02
export const SYN_REPORT = 0x00
export const SYN_DROPPED = 0x03
export const REL_WHEEL = 0x08
export const REL_WHEEL_HI_RES = 0x0b
export const BTN_LEFT = 0x110
export const BTN_RIGHT = 0x111

/** How long the synthetic button stays down, and the pause before the next
 *  press. Back-to-back edges get merged by libinput's debouncing, and a game
 *  can miss a press shorter than a frame. */
export const HOLD_MS = 15
export const GAP_MS = 15
/** Clicks waiting their turn. Bounds how long clicking can trail the wheel. */
export const MAX_PENDING = 20

export interface InputEvent {
  type: number
  code: number
  value: number
}

const syn: InputEvent = { type: EV_SYN, code: SYN_REPORT, value: 0 }
const key = (code: number, value: number): InputEvent => ({ type: EV_KEY, code, value })

/** State for one grabbed mouse and its virtual clone. */
export class MouseTranslator {
  private acc: NotchAccumulator = { carry: 0, button: 'left', lastAt: 0 }
  /** Button codes of the clicks waiting their turn. */
  private pending: number[] = []
  /** Button code of the synthetic press in flight, or null. */
  private down: number | null = null
  private releaseAt = 0
  private nextPressAt = 0
  /** Buttons and keys the user is holding, as forwarded to the clone. */
  private held = new Set<number>()

  /** `hiRes`: the device reports REL_WHEEL_HI_RES alongside REL_WHEEL. */
  constructor(private readonly hiRes: boolean) {}

  get busy(): boolean {
    return this.down !== null || this.pending.length > 0
  }

  /** Feed one event from the real mouse; returns what to write to the clone. */
  input(event: InputEvent, output: WheelClickOutput, now: number): InputEvent[] {
    const { type, code, value } = event
    if (type === EV_REL && (code === REL_WHEEL || code === REL_WHEEL_HI_RES)) {
      // Count only one of the two axes, or each notch would click twice.
      if (code === (this.hiRes ? REL_WHEEL_HI_RES : REL_WHEEL)) {
        const delta = this.hiRes ? value : value * WHEEL_DELTA
        const clicks = takeNotches(this.acc, delta, now)
        const target = buttonCode(buttonForOutput(output, delta))
        // While the user holds that button, a synthetic release would drop
        // their drag, so the notch is swallowed without a click.
        if (clicks > 0 && !this.held.has(target) && this.pending.length < MAX_PENDING) this.pending.push(target)
      }
      return []
    }
    if (type === EV_SYN && code === SYN_DROPPED) return this.release()
    if (type === EV_KEY) {
      const out: InputEvent[] = []
      if (value === 1) {
        this.held.add(code)
        if (this.down === code) {
          // The user pressed the button we are holding: end ours first.
          out.push(key(code, 0), syn)
          this.down = null
        }
      } else if (value === 0) {
        this.held.delete(code)
      }
      out.push(event)
      return out
    }
    return [event]
  }

  /** Advance the click queue; returns what to write to the clone now. */
  tick(now: number): InputEvent[] {
    if (this.down !== null) {
      if (now < this.releaseAt) return []
      const code = this.down
      this.down = null
      this.nextPressAt = now + GAP_MS
      return [key(code, 0), syn]
    }
    if (now < this.nextPressAt) return []
    const code = this.pending.shift()
    if (code === undefined || this.held.has(code)) return []
    this.down = code
    this.releaseAt = now + HOLD_MS
    return [key(code, 1), syn]
  }

  /** Lift everything and forget queued clicks, before the grab is dropped. */
  release(): InputEvent[] {
    const codes = new Set(this.held)
    if (this.down !== null) codes.add(this.down)
    this.held.clear()
    this.down = null
    this.pending = []
    this.acc = { carry: 0, button: 'left', lastAt: 0 }
    return codes.size ? [...[...codes].map((code) => key(code, 0)), syn] : []
  }
}

export function buttonCode(button: WheelClickButton): number {
  return button === 'right' ? BTN_RIGHT : BTN_LEFT
}
