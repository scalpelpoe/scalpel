import { t } from '../messages'
import type { TierGroup, TierSection } from '../mod-tiers/resolve'
import { minMax } from './number-fields'
import { createShadowHost } from './shadow'
import type { PickerRow, PickerView } from './tier-picker'

/** Also in tier-list.css. */
const LIST_ID = 'st-tier-list'
/** Fits the longest texts of the common mods. */
const WIDTH = 300

/** Removes the list of any copy of the content script. */
export function removeTierLists(doc: Document): void {
  for (const host of doc.querySelectorAll(`#${LIST_ID}`)) host.remove()
}

export interface TierList {
  /** Shows the list, or a note in its place, under the row of `box`. What was typed goes over the box. */
  render(
    box: HTMLInputElement,
    content: { groups: TierGroup[]; view: PickerView } | { note: string; typed?: string } | null,
  ): void
  remove(): void
}

function sectionTitle({ affix, with: mods, source }: TierSection): string {
  const kind = source
    ? t(affix === 'prefix' ? 'tier_list_prefix_from' : 'tier_list_suffix_from', { source })
    : t(affix === 'prefix' ? 'tier_list_prefix' : 'tier_list_suffix')
  return mods ? t('tier_list_with', { affix: kind, mods }) : kind
}

/** Brings an option into view. `scrollIntoView` would scroll the page too. */
function reveal(list: HTMLElement, option: HTMLElement): void {
  // The first tier of a section brings the header along.
  const isFirst = option.previousElementSibling?.getAttribute('role') !== 'option'
  const top = (isFirst ? (option.parentElement as HTMLElement) : option).offsetTop
  const bottom = option.offsetTop + option.offsetHeight
  if (top < list.scrollTop) list.scrollTop = top
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
}

/**
 * The look of the tier picker. The host sits in the site's own row, as the site's dropdowns do, so it scrolls with it
 * and goes with it.
 */
export function createTierList(doc: Document, { onPick }: { onPick(row: PickerRow): void }): TierList {
  const win = doc.defaultView as Window
  let made: { host: HTMLElement; body: HTMLElement; typed: HTMLElement } | null = null
  /** The list on screen, and the rows it was made from: a new highlight needs no new list. */
  let built: { rows: PickerRow[]; list: HTMLElement; options: HTMLElement[] } | null = null

  /** Chosen when it opens, and once more when the list takes the place of a note. Then fewer tiers don't move it. */
  let side: { row: Element; forNote: boolean; above: boolean } | null = null

  const element = (className: string, text = '') => {
    const el = doc.createElement('div')
    el.className = className
    el.textContent = text
    return el
  }
  const header = (className: string, text: string) => {
    const el = element(className, text)
    // It may be cut off.
    el.title = text
    return el
  }
  const note = (text: string) => {
    const el = element('st-note', text)
    el.setAttribute('role', 'status')
    return el
  }

  const create = () => {
    const { host, root } = createShadowHost(doc, LIST_ID, 'tier-list')
    // The focus stays in the box, and the site's row notices nothing.
    host.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    host.addEventListener('click', (e) => e.stopPropagation())
    const body = doc.createElement('div')
    root.append(body)
    return { host, body, typed: element('st-typed') }
  }

  const option = (row: PickerRow) => {
    const { tier, name, ilvl, text } = row.tier
    const el = element('st-tier')
    el.setAttribute('role', 'option')
    const cells = { number: `T${tier}`, name, ilvl: t('tier_list_ilvl', { level: ilvl }), text }
    for (const [key, value] of Object.entries(cells)) {
      const cell = doc.createElement('span')
      cell.className = `st-${key}`
      cell.textContent = value
      el.append(cell)
    }
    el.addEventListener('click', (e) => {
      if (e.button === 0) onPick(row)
    })
    return el
  }

  const build = (groups: TierGroup[], rows: PickerRow[]) => {
    const list = element('st-list')
    list.setAttribute('role', 'listbox')
    let section: HTMLElement | null = null
    let last: PickerRow | null = null
    const options = rows.map((row) => {
      if (!section || last?.group !== row.group || last.section !== row.section) {
        const { label, sections } = groups[row.group]
        const isNewLabel = label !== null && label !== (last && groups[last.group].label)
        const title = sectionTitle(sections[row.section])
        section = doc.createElement('div')
        section.setAttribute('role', 'group')
        section.setAttribute('aria-label', label === null ? title : `${label}: ${title}`)
        if (isNewLabel) section.append(header('st-group', label))
        section.append(header('st-section', title))
        list.append(section)
      }
      last = row
      const el = option(row)
      section.append(el)
      return el
    })
    return { rows, list, options }
  }

  /** Measured from where the host lands at 0, 0: which element the site positions it by doesn't matter then. */
  const place = (host: HTMLElement, typed: HTMLElement, row: Element, box: HTMLInputElement, forNote: boolean) => {
    const by = row.getBoundingClientRect()
    const over = box.getBoundingClientRect()
    host.style.left = host.style.top = '0px'
    // First, as a narrow list wraps its headers and is higher.
    const width = Math.min(WIDTH, by.width)
    host.style.width = `${width}px`
    const from = host.getBoundingClientRect()
    if (side?.row !== row || side.forNote !== forNote) {
      const under = win.innerHeight - by.bottom
      side = { row, forNote, above: from.height > under && by.top > under }
    }
    const top = side.above ? by.top - from.height : by.bottom
    // Its end is where the boxes end, so it stays put from min to max.
    const end = Math.max(...minMax(box).map((el) => el.getBoundingClientRect().right))
    const left = Math.max(by.left, end - width)
    host.style.left = `${left - from.left}px`
    host.style.top = `${top - from.top}px`
    typed.style.left = `${over.left - left}px`
    typed.style.top = `${over.top - top}px`
    typed.style.width = `${over.width}px`
    typed.style.height = `${over.height}px`
  }

  const remove = () => {
    made?.host.remove()
    made = null
    built = null
    side = null
  }

  return {
    render(box, content) {
      const row = box.closest('.filter')
      if (!content || !row) return remove()
      made ??= create()
      const { host, body, typed } = made
      // Not at the end: the site draws the last button of a row 1px narrower, and the boxes would move.
      if (host.parentElement !== row) row.insertBefore(host, row.lastElementChild)

      if ('note' in content) {
        built = null
        typed.textContent = content.typed ?? ''
        body.replaceChildren(note(content.note), ...(content.typed ? [typed] : []))
        return place(host, typed, row, box, true)
      }

      const { groups, view } = content
      typed.textContent = view.typed
      typed.hidden = !view.typed
      if (built?.rows !== view.rows) {
        built = build(groups, view.rows)
        const none = note(t('tier_entry_no_such', { tier: view.typed.toUpperCase() }))
        body.replaceChildren(view.rows.length ? built.list : none, typed)
      }
      built.options.forEach((el, i) => el.setAttribute('aria-selected', String(i === view.active)))
      place(host, typed, row, box, false)
      const active = built.options[view.active]
      if (active) reveal(built.list, active)
    },
    remove,
  }
}
