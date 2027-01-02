import { createButton } from '../enhancers/row-ui'
import { t } from '../messages'
import type { ItemModsView } from './item-mods'
import { createShadowHost } from './shadow'

/** On the box while the chip shows: the site's input makes room for it, see item-mods.css. */
const BOX_ATTR = 'data-st-item-mods'
const ROOM = '--st-item-mods-room'
/** Also in item-mods-chip.css. */
const CHIP_ID = 'st-item-mods-chip'
const ALL_ID = 'st-item-mods-all'

/** By the site's rarity options. A value that is not here goes unsaid. */
const ON_BY_RARITY = new Map([
  ['normal', 'item_mods_on_normal'],
  ['magic', 'item_mods_on_magic'],
  ['rare', 'item_mods_on_rare'],
  ['nonunique', 'item_mods_on_nonunique'],
  ['unique', 'item_mods_on_unique'],
  ['uniquefoil', 'item_mods_on_unique'],
] as const)

const unmark = (box: HTMLElement) => {
  box.removeAttribute(BOX_ATTR)
  box.style.removeProperty(ROOM)
}

/** Removes everything that any copy of the chip has put in the page. */
export function removeItemModsMarks(doc: Document): void {
  for (const host of doc.querySelectorAll(`#${CHIP_ID}, #${ALL_ID}`)) host.remove()
  for (const box of doc.querySelectorAll<HTMLElement>(`[${BOX_ATTR}]`)) unmark(box)
}

export interface ItemModsChip {
  render(view: ItemModsView): void
  remove(): void
}

/**
 * What the chip says; null for no chip. Where the filter should work and steps aside, it always says why: the full list
 * would look like a filtered one. The rest only answers a user who asked for the filter.
 */
function textOf({ state, label, rarity, asked }: ItemModsView): string | null {
  switch (state) {
    case 'filtered':
      // `get` takes any string, and the type of the keys says otherwise
      return t(ON_BY_RARITY.get(rarity as 'rare') ?? 'item_mods_on', { item: label })
    case 'no-data':
      return t('item_mods_no_data', { item: label })
    case 'behind':
      return t('item_mods_behind')
    case 'no-item':
      return asked ? t('item_mods_no_item') : null
    case 'unavailable':
      return asked ? t('item_mods_unavailable') : null
    case 'off':
      return null
  }
}

/** Appends only when needed: moving a host that is in place would make it flicker. */
const putLast = (parent: Element, host: HTMLElement) => {
  if (parent.lastElementChild !== host) parent.append(host)
}

/** Shows on the open stat box that its list is filtered, and the ways to see all of it. */
export function createItemModsChip(doc: Document, { onShowAll }: { onShowAll(): void }): ItemModsChip {
  let box: HTMLElement | null = null
  let chip: { host: HTMLElement; pill: HTMLElement; text: HTMLElement; close: HTMLElement } | null = null
  let all: HTMLElement | null = null

  /** A host the box doesn't notice: a press on it leaves the focus in the input, a click on it picks nothing. */
  const createHost = (id: string) => {
    const made = createShadowHost(doc, id, 'item-mods')
    made.host.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    made.host.addEventListener('click', (e) => e.stopPropagation())
    return made
  }

  const showAllButton = (text: string) => {
    const button = createButton(doc, text, '')
    // Tab goes from the input to what follows the box, as without us.
    button.tabIndex = -1
    button.addEventListener('click', (e) => {
      if (e.button === 0) onShowAll()
    })
    return button
  }

  const createChip = () => {
    const { host, root } = createHost(CHIP_ID)
    const pill = doc.createElement('span')
    pill.className = 'st-chip'
    const text = doc.createElement('span')
    text.className = 'st-text'
    const close = showAllButton('×')
    close.className = 'st-x'
    close.title = t('item_mods_show_all')
    close.setAttribute('aria-label', t('item_mods_show_all'))
    root.append(pill)
    return { host, pill, text, close }
  }

  const createAll = () => {
    const { host, root } = createHost(ALL_ID)
    root.append(showAllButton(t('item_mods_show_all')))
    return host
  }

  const leaveBox = () => {
    if (box) unmark(box)
    box = null
  }

  const remove = () => {
    leaveBox()
    chip?.host.remove()
    chip = null
    all?.remove()
    all = null
  }

  /**
   * Left of the site's arrow, with the input's text ending where the chip starts. The box of a stat that is already in
   * the search ends before its min and max, and the arrow is behind those. `right` counts from the row, not the box.
   */
  const fit = (open: HTMLElement, host: HTMLElement) => {
    const row = (host.offsetParent ?? open).getBoundingClientRect()
    const box = open.getBoundingClientRect()
    const arrow = open.querySelector('.multiselect__select')?.getBoundingClientRect()
    const end = arrow?.width ? Math.min(arrow.left, box.right) : box.right
    host.style.right = `${row.right - end}px`
    const inputRight = open.querySelector('input')?.getBoundingClientRect().right ?? 0
    const covered = inputRight - host.getBoundingClientRect().left
    open.style.setProperty(ROOM, `${Math.max(0, Math.ceil(covered) + 4)}px`)
  }

  return {
    render(view) {
      const { open } = view
      const text = textOf(view)
      if (!open || text === null) return remove()
      if (box !== open) leaveBox()
      box = open
      const filtered = view.state === 'filtered'

      chip ??= createChip()
      chip.text.textContent = text
      chip.pill.title = text
      chip.pill.toggleAttribute('data-filtered', filtered)
      chip.pill.replaceChildren(chip.text, ...(filtered ? [chip.close] : []))
      putLast(open, chip.host)
      open.setAttribute(BOX_ATTR, '')
      fit(open, chip.host)

      const list = filtered ? open.querySelector('.multiselect__content-wrapper') : null
      if (list) putLast(list, (all ??= createAll()))
      else {
        all?.remove()
        all = null
      }
    },
    remove,
  }
}
