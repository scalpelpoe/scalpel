import type { ItemRef } from '../mod-pools/resolve'
import { isItemRef } from '../mod-pools/resolve'
import { STAT_FIELDS_ASK_EVENT, STAT_FIELDS_CHANGED_EVENT, STAT_FIELDS_EVENT } from '../page/messages'
import { field } from '../page/vue'
import { canBeOurs, MIN_MAX } from './tier-entry'

/** On a box that has tiers. `over` while the mouse is on its chevron. The look is in tier-chevron.css. */
const ATTR = 'data-st-tiers'
/** From the start of the box: the chevron and a bit. */
const CHEVRON_PX = 18
/** The site's search form. The results are outside of it. */
const FORM = '.search-panel'
/** One change of the form is many changes of the page. */
const SETTLE_MS = 50

export interface TierChevronsDeps {
  /** The setting, on a trade page. */
  on(): boolean
  /** Whether a stat has tiers on an item. */
  has(statId: string, item: ItemRef): Promise<boolean>
  /** A press on the chevron of a box. */
  press(box: HTMLInputElement): void
}

export interface TierChevrons {
  /** Call when the setting or the route changes. */
  sync(): void
  stop(): void
}

/** Removes what any copy of this has put in the page. */
export function removeTierChevrons(doc: Document): void {
  for (const box of doc.querySelectorAll(`[${ATTR}]`)) box.removeAttribute(ATTR)
}

/** What the page script says of every box. The page can forge it. */
function askPage(doc: Document): { item: ItemRef; stats: unknown[] } | null {
  let answer: { item: ItemRef; stats: unknown[] } | null = null
  const onAnswer = (event: Event) => {
    try {
      const data: unknown = JSON.parse((event as CustomEvent<string>).detail)
      const item = field(data, 'item')
      const stats = field(data, 'stats')
      if (isItemRef(item) && Array.isArray(stats)) answer = { item, stats }
    } catch {
      // the page can send anything
    }
  }
  doc.addEventListener(STAT_FIELDS_EVENT, onAnswer)
  try {
    doc.dispatchEvent(new CustomEvent(STAT_FIELDS_ASK_EVENT))
  } finally {
    doc.removeEventListener(STAT_FIELDS_EVENT, onAnswer)
  }
  return answer
}

/**
 * A chevron in every min and max box of a stat that has tiers, so that nobody has to know about typing `t`. It is only a
 * background of the site's own box: nothing is added to the page that the site's app could trip over.
 */
export function startTierChevrons(win: Window, deps: TierChevronsDeps): TierChevrons {
  const doc = win.document
  let timer: ReturnType<typeof setTimeout> | null = null
  /** Counts the looks at the form. A reply for an earlier one is late. */
  let round = 0
  let form: Element | null = null

  const mark = () => {
    const mine = ++round
    const answer = askPage(doc)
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

  /** Not put off by further changes: a page that never rests gets its chevrons too. */
  const soon = () => {
    if (!deps.on()) return
    timer ??= setTimeout(() => {
      timer = null
      if (!deps.on()) return
      watch()
      mark()
    }, SETTLE_MS)
  }

  const changes = new MutationObserver(() => {
    // The whole page is watched only until the form is there.
    if (form || doc.querySelector(FORM)) soon()
  })

  const watch = () => {
    const found = doc.querySelector(FORM)
    if (found && found === form) return
    form = found
    changes.disconnect()
    changes.observe(found ?? doc.documentElement, { childList: true, subtree: true })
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

  const sync = () => {
    if (deps.on()) {
      watch()
      return soon()
    }
    round++
    form = null
    changes.disconnect()
    removeTierChevrons(doc)
  }

  doc.addEventListener(STAT_FIELDS_CHANGED_EVENT, soon)
  doc.addEventListener('mouseover', onOver, true)
  win.addEventListener('mousedown', onDown, true)
  sync()

  return {
    sync,
    stop() {
      if (timer !== null) clearTimeout(timer)
      timer = null
      round++
      changes.disconnect()
      doc.removeEventListener(STAT_FIELDS_CHANGED_EVENT, soon)
      doc.removeEventListener('mouseover', onOver, true)
      win.removeEventListener('mousedown', onDown, true)
      removeTierChevrons(doc)
    },
  }
}
