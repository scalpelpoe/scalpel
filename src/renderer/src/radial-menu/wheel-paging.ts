import { isMac } from '@renderer/shared/is-mac'

/** A pause this long ends a scroll, so the next one turns a page at once. */
export const SCROLL_IDLE_MS = 200

export interface WheelPager {
  /** Direction of the current scroll; 0 before the first one. */
  direction: number
  /** Part of a notch carried over from earlier events, always below 1. */
  carry: number
  lastAt: number
}

export function newWheelPager(): WheelPager {
  return { direction: 0, carry: 0, lastAt: 0 }
}

/** Size of one wheel event in mouse-wheel notches. wheelDeltaY is 120 per notch
 *  whatever the "lines per notch" setting. A Mac trackpad inflates it to three
 *  times the scrolled pixels, so there 100px counts as a notch. */
export function wheelNotches(e: { deltaY: number; wheelDeltaY?: number }): number {
  const px = Math.abs(e.deltaY) / 100
  return isMac() || !e.wheelDeltaY ? px : Math.abs(e.wheelDeltaY) / 120
}

/** Fold one wheel event into `pager` and return the page step: -1, 0 or 1.
 *  A new scroll or a change of direction steps at once. The rest of that scroll
 *  steps once per full notch, since hi-res wheels and trackpads split a single
 *  movement into many small events. */
export function stepPage(pager: WheelPager, deltaY: number, notches: number, now: number): number {
  const direction = Math.sign(deltaY)
  if (!direction) return 0
  const fresh = direction !== pager.direction || now - pager.lastAt > SCROLL_IDLE_MS
  pager.direction = direction
  pager.lastAt = now
  if (fresh) {
    pager.carry = 0
    return direction
  }
  const total = pager.carry + notches
  pager.carry = total % 1
  return total >= 1 ? direction : 0
}
