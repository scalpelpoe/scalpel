import { isItemRef, type ItemRef } from '../mod-pools/resolve'
import { STAT_FIELDS_ASK_EVENT, STAT_FIELDS_CHANGED_EVENT, STAT_FIELDS_EVENT } from '../page/messages'
import { field } from '../page/vue'

/** The site's search form. The results are outside of it. */
const FORM = '.search-panel'
/** One change of the form is many changes of the page. */
const SETTLE_MS = 50

export interface StatFields {
  item: ItemRef
  /** For each `input.minmax` of the page, the id of its stat. */
  stats: unknown[]
}

/** What the page script says of every min and max box. The page can forge it. */
export function askStatFields(doc: Document): StatFields | null {
  let answer: StatFields | null = null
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

export interface StatFieldsWatch {
  /** Call when the setting or the route changes. */
  sync(): void
  stop(): void
}

/**
 * Calls `look` when the stats of the search form, or what they are for, may be others. `off` takes back what `look` did:
 * when the setting goes off, and on stop.
 */
export function watchStatFields(win: Window, deps: { on(): boolean; look(): void; off(): void }): StatFieldsWatch {
  const doc = win.document
  let timer: ReturnType<typeof setTimeout> | null = null
  let form: Element | null = null

  /** Not put off by further changes: a page that never rests gets its turn too. */
  const soon = () => {
    if (!deps.on()) return
    timer ??= setTimeout(() => {
      timer = null
      if (!deps.on()) return
      watch()
      deps.look()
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

  const sync = () => {
    if (deps.on()) {
      watch()
      return soon()
    }
    form = null
    changes.disconnect()
    deps.off()
  }

  doc.addEventListener(STAT_FIELDS_CHANGED_EVENT, soon)
  sync()

  return {
    sync,
    stop() {
      if (timer !== null) clearTimeout(timer)
      timer = null
      changes.disconnect()
      doc.removeEventListener(STAT_FIELDS_CHANGED_EVENT, soon)
      deps.off()
    },
  }
}
