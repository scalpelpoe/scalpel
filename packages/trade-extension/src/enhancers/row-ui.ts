import { createShadowHost } from '../content/shadow'
import type { EnhancerContext } from '../content/enhancers'

/**
 * Small plain-DOM helpers for row decorations (no React, textContent only). Every decoration
 * is a shadow host carrying one marker attribute, so cleanup is "remove what carries it".
 */

/** The row's own inline style, kept so cleanup can put back exactly what the site had. */
const prevStyle = new WeakMap<Element, string | null>()

export function saveStyle(el: Element): void {
  if (!prevStyle.has(el)) prevStyle.set(el, el.getAttribute('style'))
}

export function restoreStyle(el: Element): void {
  if (!prevStyle.has(el)) return
  const prev = prevStyle.get(el) as string | null
  prevStyle.delete(el)
  if (prev === null) el.removeAttribute('style')
  else el.setAttribute('style', prev)
}

export function removeHosts(row: Element, attr: string): void {
  for (const el of row.querySelectorAll(`[${attr}]`)) el.remove()
}

/** A shadow host marked with `attr`, laid out inline so it sits beside the site's own controls. */
export function createDecoHost(row: Element, attr: string): { host: HTMLElement; root: ShadowRoot } {
  const made = createShadowHost(row.ownerDocument)
  // Inline styles beat the shared sheet's :host { all: initial }.
  made.host.style.display = 'inline-block'
  made.host.style.marginLeft = '6px'
  made.host.style.verticalAlign = 'middle'
  made.host.setAttribute(attr, '')
  return made
}

const CHIPS = 'data-st-chips'

/**
 * Puts a chip host in the row's one line of chips, under the price box (`first` keeps the price
 * conversion ahead of the rest). The line is made on demand. The host is `display: contents`, so its
 * chips lay out and wrap as items of that line.
 */
export function addChips(
  row: HTMLElement,
  ctx: EnhancerContext,
  attr: string,
  chips: HTMLElement[],
  opts: { first?: boolean } = {},
): void {
  let line = row.querySelector<HTMLElement>(`[${CHIPS}]`)
  if (!line) {
    line = row.ownerDocument.createElement('div')
    line.setAttribute(CHIPS, '')
    line.setAttribute('data-st-host', '')
    line.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;gap:4px;margin:8px 0 4px;'
    const price = row.querySelector(ctx.selectors.priceBlock)
    if (price) price.after(line)
    else row.append(line)
  }
  const { host, root } = createShadowHost(row.ownerDocument)
  host.style.display = 'contents'
  host.setAttribute(attr, '')
  root.append(...chips)
  if (opts.first) line.prepend(host)
  else line.append(host)
}

/** Removes one feature's chips, and the line with them once it is empty. */
export function removeChips(row: Element, attr: string): void {
  removeHosts(row, attr)
  const line = row.querySelector(`[${CHIPS}]`)
  if (line && line.childElementCount === 0) line.remove()
}

const ACTIONS = 'data-st-actions'

/**
 * Puts a host with our buttons in one line of their own under the site's buttons (`first` keeps Pin ahead
 * of the links). The line is made on demand. Null when the row has no place for buttons.
 */
export function addActions(
  row: HTMLElement,
  ctx: EnhancerContext,
  attr: string,
  buttons: HTMLElement[],
  opts: { first?: boolean } = {},
): HTMLElement | null {
  const anchor = row.querySelector<HTMLElement>(ctx.selectors.detailsButtons)
  if (!anchor) return null
  let line = anchor.querySelector<HTMLElement>(`[${ACTIONS}]`)
  if (!line) {
    line = row.ownerDocument.createElement('div')
    line.setAttribute(ACTIONS, '')
    line.setAttribute('data-st-host', '')
    line.style.cssText = 'display:flex;flex:0 0 100%;gap:4px;'
    anchor.append(line)
  }
  const { host, root } = createShadowHost(row.ownerDocument)
  host.style.display = 'flex'
  host.style.gap = '4px'
  host.setAttribute(attr, '')
  for (const b of buttons) b.classList.add('st-action')
  root.append(...buttons)
  if (opts.first) line.prepend(host)
  else line.append(host)
  return host
}

/** Removes one feature's buttons, and the line with them once it is empty. */
export function removeActions(row: Element, attr: string): void {
  removeHosts(row, attr)
  const line = row.querySelector(`[${ACTIONS}]`)
  if (line && line.childElementCount === 0) line.remove()
}

export function createBadge(doc: Document, text: string, title: string): HTMLElement {
  const span = doc.createElement('span')
  span.className = 'st-chip'
  span.textContent = text
  span.title = title
  return span
}

export function createButton(doc: Document, text: string, title: string): HTMLButtonElement {
  const b = doc.createElement('button')
  b.type = 'button'
  b.className = 'st-btn'
  b.textContent = text
  b.title = title
  return b
}

/** Where row-level decorations go: the details column (beside the price), else the row itself. */
export function detailsAnchor(row: HTMLElement, ctx: EnhancerContext): HTMLElement {
  return row.querySelector<HTMLElement>(ctx.selectors.priceBlock)?.parentElement ?? row
}
