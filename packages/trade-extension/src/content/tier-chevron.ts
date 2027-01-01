import type { ItemRef } from '../mod-pools/resolve'
import { askStatFields, type StatFieldsWatch, watchStatFields } from './stat-fields'
import { canBeOurs, MIN_MAX } from './tier-entry'

/** On a box that has tiers. `over` while the mouse is on its chevron. The look is in tier-chevron.css. */
const ATTR = 'data-st-tiers'
/** From the start of the box: the chevron and a bit. */
const CHEVRON_PX = 18

export interface TierChevronsDeps {
  /** The setting, on a trade page. */
  on(): boolean
  /** Whether a stat has tiers on an item. */
  has(statId: string, item: ItemRef): Promise<boolean>
  /** A press on the chevron of a box. */
  press(box: HTMLInputElement): void
}

export type TierChevrons = StatFieldsWatch

/** Removes what any copy of this has put in the page. */
export function removeTierChevrons(doc: Document): void {
  for (const box of doc.querySelectorAll(`[${ATTR}]`)) box.removeAttribute(ATTR)
}

/**
 * A chevron in every min and max box of a stat that has tiers, so that nobody has to know about typing `t`. It is only a
 * background of the site's own box: nothing is added to the page that the site's app could trip over.
 */
export function startTierChevrons(win: Window, deps: TierChevronsDeps): TierChevrons {
  const doc = win.document
  /** Counts the looks at the form. A reply for an earlier one is late. */
  let round = 0

  const mark = () => {
    const mine = ++round
    const answer = askStatFields(doc)
    const boxes = [...doc.querySelectorAll<HTMLInputElement>(MIN_MAX)]
    boxes.forEach((box, i) => {
      const statId = answer?.stats.length === boxes.length ? answer.stats[i] : null
      if (!answer || typeof statId !== 'string' || !canBeOurs(box)) return box.removeAttribute(ATTR)
      // Until the reply it keeps what it has: most changes of the form don't change it.
      void deps.has(statId, answer.item).then((has) => {
        if (mine !== round) return
        if (!has) box.removeAttribute(ATTR)
        else if (!box.hasAttribute(ATTR)) box.setAttribute(ATTR, '')
      })
    })
  }

  // --- The mouse ---

  const chevronAt = (e: MouseEvent): HTMLInputElement | null => {
    const box = e.target as HTMLInputElement | null
    if (!box?.hasAttribute?.(ATTR) || box.disabled) return null
    return e.clientX - box.getBoundingClientRect().left < CHEVRON_PX ? box : null
  }

  const onMove = (e: MouseEvent) => {
    const box = e.currentTarget as HTMLElement
    if (box.hasAttribute(ATTR)) box.setAttribute(ATTR, chevronAt(e) ? 'over' : '')
  }
  const onOut = (e: MouseEvent) => {
    const box = e.currentTarget as HTMLElement
    box.removeEventListener('mousemove', onMove)
    box.removeEventListener('mouseout', onOut)
    if (box.hasAttribute(ATTR)) box.setAttribute(ATTR, '')
  }
  /** Only the box under the mouse hears of every move. */
  const onOver = (e: MouseEvent) => {
    const box = e.target as HTMLElement | null
    if (!box?.hasAttribute?.(ATTR)) return
    box.addEventListener('mousemove', onMove)
    box.addEventListener('mouseout', onOut)
  }

  /** On the window, to be ahead of number-fields.ts: a press here is no drag. */
  const onDown = (e: MouseEvent) => {
    const box = e.button === 0 ? chevronAt(e) : null
    if (!box || !deps.on()) return
    e.preventDefault()
    e.stopImmediatePropagation()
    deps.press(box)
  }

  const form = watchStatFields(win, {
    on: deps.on,
    look: mark,
    off() {
      round++
      removeTierChevrons(doc)
    },
  })
  doc.addEventListener('mouseover', onOver, true)
  win.addEventListener('mousedown', onDown, true)

  return {
    sync: form.sync,
    stop() {
      form.stop()
      doc.removeEventListener('mouseover', onOver, true)
      win.removeEventListener('mousedown', onDown, true)
    },
  }
}
