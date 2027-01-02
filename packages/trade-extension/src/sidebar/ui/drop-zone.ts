/**
 * Where a row held by a ReorderList can go besides its own list. The page marks each folder with `zoneProps`, its
 * header row with `ZONE_HEAD`, and its list and rows through ReorderList. The mark of the place is an attribute that
 * React doesn't know about, so a render during the drag leaves it alone.
 */
const ZONE = 'data-drop-zone'
const TAKES = 'data-drop-takes'
const HEAD = 'data-drop-head'
const LIST = 'data-drop-list'
const ITEM = 'data-drop-id'
const MARK = 'data-drop-mark'

/** What a list holds. A zone can have a list of each. */
export type DropKind = 'search' | 'folder'

export const zoneProps = (id: string, takes: DropKind[]) => ({ [ZONE]: id, [TAKES]: takes.join(' ') })
export const ZONE_HEAD = { [HEAD]: '' }
const listKey = (kind: DropKind, zone: string) => `${kind}:${zone}`
export const zoneListProps = (to: { kind: DropKind; zone: string } | undefined) =>
  to ? { [LIST]: listKey(to.kind, to.zone) } : {}
export const zoneItemProps = (id: string) => ({ [ITEM]: id })

export interface DropPlace {
  zone: string
  /** The item it goes before, or null for the end. */
  before: string | null
  /** The element that shows the place, and how. */
  el: Element
  mark: 'into' | 'before' | 'after'
  /** The pointer is on the header. */
  onHead: boolean
}

/** Rows are 2px apart: without this the place would blink on the way from one to the next. */
const SLACK_PX = 1

const contains = (el: Element, y: number) => {
  const r = el.getBoundingClientRect()
  return y >= r.top - SLACK_PX && y <= r.bottom + SLACK_PX
}

/** The place under the pointer, or null when that is the item's own zone or none. */
export function dropPlaceAt(scope: ParentNode, y: number, kind: DropKind, ownZone: string): DropPlace | null {
  // A zone in another one comes after it in the page, and wins.
  const zone = [...scope.querySelectorAll(`[${ZONE}][${TAKES}~="${kind}"]`)].filter((el) => contains(el, y)).at(-1)
  const id = zone?.getAttribute(ZONE)
  const head = zone?.querySelector(`[${HEAD}]`)
  if (!zone || !head || id == null || id === ownZone) return null
  const onHead = contains(head, y)
  const list = [...zone.querySelectorAll(`[${LIST}]`)].find((el) => el.getAttribute(LIST) === listKey(kind, id))
  const items = onHead || !list ? [] : [...list.children].filter((el) => el.hasAttribute(ITEM))
  const last = items.at(-1)
  if (!last) return { zone: id, before: null, el: head, mark: 'into', onHead }
  const next = items.find((el) => {
    const r = el.getBoundingClientRect()
    return y < r.top + r.height / 2
  })
  return next
    ? { zone: id, before: next.getAttribute(ITEM), el: next, mark: 'before', onHead }
    : { zone: id, before: null, el: last, mark: 'after', onHead }
}

export function markPlace(from: DropPlace | null, to: DropPlace | null): void {
  if (from?.el === to?.el && from?.mark === to?.mark) return
  from?.el.removeAttribute(MARK)
  to?.el.setAttribute(MARK, to.mark)
}
