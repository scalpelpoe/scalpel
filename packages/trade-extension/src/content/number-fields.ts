import { scrubAccumulate, snapToStep } from '@renderer/components/primitives/scrub-math'

/** Every numeric box in the search form: min and max, and the PoE1 socket colors (see test/fixtures). */
const FIELD = 'input[type="number"].form-control'
/** On <html>: the look in number-fields.css. */
const SCRUB_ATTR = 'data-st-scrub'
/** While dragging. */
export const SCRUBBING_ATTR = 'data-st-scrubbing'

/** Properties with decimal rolls. The site doesn't mark them, and other languages fall back to the typed precision. */
const DECIMAL_TITLES = new Set(['Attacks per Second', 'Critical Chance', 'Reload Time'])

/** Less mouse movement than this is a click. */
const DRAG_PX = 3
/** Trackpads send many small deltas, a mouse notch sends one big one. */
const WHEEL_PX = 30
/** Wheel events closer together than this belong to one scroll. */
const WHEEL_GAP_MS = 200

const numberField = (e: Event): HTMLInputElement | null => {
  const el = e.target as Element | null
  if (!el?.matches?.(FIELD)) return null
  const input = el as HTMLInputElement
  return input.disabled || input.readOnly ? null : input
}

const numberOf = (el: HTMLInputElement): number | null => (el.value === '' ? null : Number(el.value))
const decimalsOf = (el: HTMLInputElement): number => el.value.split('.')[1]?.length ?? 0

/** The min and max boxes of the filter `el` is in, in that order. */
export const minMax = (el: HTMLInputElement): HTMLInputElement[] => [
  ...(el.parentElement?.querySelectorAll<HTMLInputElement>(':scope > input.minmax') ?? []),
]

/** Like the price check: the precision of the numbers already there. */
function precision(el: HTMLInputElement): number {
  const title = el.closest('.filter')?.querySelector('.filter-title')?.textContent?.trim() ?? ''
  return Math.max(DECIMAL_TITLES.has(title) ? 2 : 0, decimalsOf(el), ...minMax(el).map(decimalsOf))
}

function clamp(el: HTMLInputElement, value: number): number {
  // Only stat filters can be negative.
  const low = el.min !== '' ? Number(el.min) : el.closest('.filter-property') ? 0 : -Infinity
  const high = el.max !== '' ? Number(el.max) : Infinity
  return Math.min(high, Math.max(low, value))
}

/** Fills in a box as if the user had typed it, so that the site takes it over. */
export function setNumber(el: HTMLInputElement, text: string): void {
  if (el.value === text) return
  el.value = text
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

export interface NumberFields {
  /** Call when an option or the route changes. */
  sync(): void
  stop(): void
}

/**
 * Changes the site's number boxes with the scroll wheel, or by dragging them like Scalpel's ScrubInput.
 * Zero empties a box, as in the price check. It only fills in the form: searching stays with the user.
 */
export function startNumberFields(doc: Document, isOn: { wheel(): boolean; scrub(): boolean }): NumberFields {
  const win = doc.defaultView as Window
  const page = doc.documentElement
  /** Boxes that reached zero, so an empty max doesn't jump to its min halfway through. */
  const zeroed = new WeakSet<HTMLInputElement>()

  /** Where an empty box starts: a max from its min, anything else from 0. */
  const startOf = (el: HTMLInputElement): number => {
    const own = numberOf(el)
    if (own !== null) return own
    const [min, max] = minMax(el)
    return el === max && !zeroed.has(el) ? (numberOf(min) ?? 0) : 0
  }

  const write = (el: HTMLInputElement, value: number) => {
    if (value === 0) zeroed.add(el)
    else zeroed.delete(el)
    setNumber(el, value === 0 ? '' : String(value))
  }

  // --- Wheel ---

  let pageWheelAt = -Infinity
  let last = { el: null as HTMLInputElement | null, at: 0, sum: 0 }

  const onPageWheel = (e: WheelEvent) => {
    if (!numberField(e)) pageWheelAt = e.timeStamp
  }

  const onFieldWheel = (e: WheelEvent) => {
    const el = numberField(e)
    // Ctrl+wheel is the browser's zoom.
    if (!el || !isOn.wheel() || e.ctrlKey || e.deltaY === 0) return
    // The page was scrolling and this box moved under the pointer. Keep scrolling the page.
    if (doc.activeElement !== el && e.timeStamp - pageWheelAt < WHEEL_GAP_MS) {
      pageWheelAt = e.timeStamp
      return
    }
    e.preventDefault()
    const delta = e.deltaMode === 0 ? e.deltaY : e.deltaY * WHEEL_PX
    const same = last.el === el && e.timeStamp - last.at < WHEEL_GAP_MS && last.sum * delta >= 0
    last = { el, at: e.timeStamp, sum: (same ? last.sum : 0) + delta }
    if (Math.abs(last.sum) < WHEEL_PX) return
    last.sum = 0
    const decimals = precision(el)
    const next = startOf(el) + (delta < 0 ? 1 : -1) * (decimals > 0 ? 0.1 : 1)
    write(el, clamp(el, Number(next.toFixed(decimals))))
  }

  // A wheel listener that can cancel scrolling slows the scrolling of everything under it, so only the
  // boxes get one, and only once the pointer reaches them.
  const wired = new Set<WeakRef<HTMLInputElement>>()
  const seen = new WeakSet<HTMLInputElement>()
  const onOver = (e: Event) => {
    if (!isOn.wheel()) return
    const el = numberField(e)
    if (!el || seen.has(el)) return
    seen.add(el)
    wired.add(new WeakRef(el))
    el.addEventListener('wheel', onFieldWheel, { passive: false })
  }

  // --- Scrub ---

  let endDrag: (() => void) | null = null

  const onDown = (e: MouseEvent) => {
    if (e.button !== 0 || !isOn.scrub()) return
    const el = numberField(e)
    // A box being typed in keeps the normal mouse: placing the caret, selecting text.
    if (!el || doc.activeElement === el) return
    e.preventDefault()
    ;(doc.activeElement as HTMLElement | null)?.blur?.()
    endDrag?.()

    const decimals = precision(el)
    const step = 1 / 10 ** decimals
    const startX = e.clientX
    let lastX = startX
    let value = startOf(el)
    let moved = false

    const onMove = (me: MouseEvent) => {
      // The button came up where we couldn't see it.
      if (me.buttons === 0) return endDrag?.()
      value = clamp(el, scrubAccumulate(value, me.clientX - lastX, step))
      lastX = me.clientX
      if (!moved && Math.abs(me.clientX - startX) <= DRAG_PX) return
      moved = true
      page.setAttribute(SCRUBBING_ATTR, '')
      write(el, clamp(el, snapToStep(value, step, decimals)))
    }
    const onUp = () => {
      endDrag?.()
      if (!moved) {
        el.focus()
        el.select()
        return
      }
      // The browser follows a drag with a click on whatever is under the pointer.
      const swallow = (ce: MouseEvent) => {
        ce.stopPropagation()
        ce.preventDefault()
      }
      win.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => win.removeEventListener('click', swallow, true), 0)
    }
    endDrag = () => {
      endDrag = null
      page.removeAttribute(SCRUBBING_ATTR)
      win.removeEventListener('mousemove', onMove, true)
      win.removeEventListener('mouseup', onUp, true)
    }
    win.addEventListener('mousemove', onMove, true)
    win.addEventListener('mouseup', onUp, true)
  }

  const sync = () => {
    page.toggleAttribute(SCRUB_ATTR, isOn.scrub())
  }

  doc.addEventListener('wheel', onPageWheel, { capture: true, passive: true })
  doc.addEventListener('mouseover', onOver, true)
  doc.addEventListener('mousedown', onDown, true)
  sync()

  return {
    sync,
    stop() {
      endDrag?.()
      page.removeAttribute(SCRUB_ATTR)
      doc.removeEventListener('wheel', onPageWheel, true)
      doc.removeEventListener('mouseover', onOver, true)
      doc.removeEventListener('mousedown', onDown, true)
      for (const ref of wired) ref.deref()?.removeEventListener('wheel', onFieldWheel)
    },
  }
}
