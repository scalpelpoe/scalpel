import type { AffixesRequest } from '../background/mod-tiers'
import type { ItemRef } from '../mod-pools/resolve'
import { STAT_OPTION } from '../page/messages'
import { field } from '../page/vue'
import type { Game } from '../site/location'
import { knownFields } from './item-mods'
import { askStatFields, askStatOptions, type StatFields, type StatFieldsWatch, watchStatFields } from './stat-fields'
import { STAT_INPUT } from './stat-prefix'
import { MIN_MAX } from './tier-entry'

/** On the site's own "explicit" chip, which it hides. The value is an `Affix`. The look is in affix-chips.css. */
const ATTR = 'data-st-affix'
const CHIP = '.mutate-type-explicit'
const EXPLICIT = 'explicit.'
const STAT_BOX = '.multiselect'

export interface AffixChipsDeps {
  /** The setting, on a trade page. */
  on(): boolean
  /** Null off trade pages. */
  game(): Game | null
  /** Asks the background which mods are prefixes and which are suffixes on an item. */
  request(m: AffixesRequest): Promise<unknown>
}

/** Removes what any copy of this has put in the page. */
export function removeAffixChips(doc: Document): void {
  for (const chip of doc.querySelectorAll(`[${ATTR}]`)) chip.removeAttribute(ATTR)
}

/**
 * Says in front of each explicit mod whether it is a prefix or a suffix on the selected item: in the list of "+ Add Stat
 * Filter" and on the filters. The site has a hidden chip there, so nothing is added to the page that its app could trip
 * over.
 */
export function startAffixChips(win: Window, deps: AffixChipsDeps): StatFieldsWatch {
  const doc = win.document
  /** What the background said of the item that was asked for last. Null until it did. */
  let known: { key: string; affixes: unknown } | null = null
  let list: Element | null = null

  /** The answer for the item, or null while there is none. `again` runs when it comes. */
  const affixesOf = (item: ItemRef, again: () => void): unknown => {
    const game = deps.game()
    if (!game) return null
    const request: AffixesRequest = { type: 'affixes', game, item: knownFields(item) }
    const key = JSON.stringify(request)
    if (known?.key === key) return known.affixes
    const mine = { key, affixes: null as unknown }
    known = mine
    void deps
      .request(request)
      .catch(() => null)
      .then((affixes) => {
        if (known !== mine) return
        mine.affixes = affixes
        // The next look asks again.
        if (!affixes) known = null
        else if (deps.on()) again()
      })
    return null
  }

  const mark = (chip: Element | null | undefined, statId: unknown, affixes: unknown) => {
    if (!chip) return
    const isExplicit = typeof statId === 'string' && statId.startsWith(EXPLICIT) && chip.matches(CHIP)
    const affix = isExplicit ? field(affixes, statId.slice(EXPLICIT.length)) : null
    if (affix !== 'p' && affix !== 's' && affix !== 'ps') chip.removeAttribute(ATTR)
    else if (chip.getAttribute(ATTR) !== affix) chip.setAttribute(ATTR, affix)
  }

  const markAll = (
    answer: StatFields | null,
    places: Element[],
    chipOf: (el: Element) => Element | null | undefined,
  ) => {
    const affixes = answer && affixesOf(answer.item, look)
    const stats = answer?.stats.length === places.length ? answer.stats : []
    places.forEach((place, i) => mark(chipOf(place), stats[i], affixes))
  }

  const markFilters = () =>
    markAll(askStatFields(doc), [...doc.querySelectorAll(MIN_MAX)], (box) =>
      box.closest('.filter')?.querySelector('.filter-title .mutate-type'),
    )

  const markList = () => {
    if (!list || !deps.on()) return
    markAll(askStatOptions(doc), [...list.querySelectorAll(STAT_OPTION)], (row) => row.querySelector('.mutate-type'))
  }

  const look = () => {
    markFilters()
    markList()
  }

  // The site uses a row again for another mod as you type. This runs before the browser draws that.
  const changes = new MutationObserver(markList)

  const onFocusIn = (e: FocusEvent) => {
    const input = e.target as Element | null
    if (!deps.on() || !input?.matches?.(STAT_INPUT)) return
    const box = input.closest(STAT_BOX)
    if (!box) return
    changes.disconnect()
    list = box
    changes.observe(box, { childList: true, characterData: true, subtree: true })
    markList()
  }
  // The site drops the focus while the window loses it, and then the browser sends `blur` but no `focusout`.
  const onBlur = (e: FocusEvent) => {
    if (!list?.contains(e.target as Node) || list.contains(e.relatedTarget as Node | null)) return
    changes.disconnect()
    list = null
  }

  const form = watchStatFields(win, {
    on: deps.on,
    look,
    off() {
      changes.disconnect()
      list = null
      known = null
      removeAffixChips(doc)
    },
  })
  doc.addEventListener('focusin', onFocusIn, true)
  doc.addEventListener('blur', onBlur, true)

  return {
    sync: form.sync,
    stop() {
      form.stop()
      doc.removeEventListener('focusin', onFocusIn, true)
      doc.removeEventListener('blur', onBlur, true)
    },
  }
}
