import type { Enhancer } from '../content/enhancers'
import { t } from '../messages'
import { createButton, createDecoHost, detailsAnchor, removeHosts } from './row-ui'

const ATTR = 'data-st-one-line-toggle'
/** On the row: `closed` is the single line (one-line.css), `open` is the site's own layout. */
const STATE = 'data-st-one-line'

/** Shows each listing as one line. A click on the line, or its arrow, opens that listing in full. */
export function createOneLine(): Enhancer {
  /** The listing a row was opened for: it survives a re-apply, but not the row moving to another item. */
  const opened = new WeakMap<HTMLElement, string>()
  const stops = new WeakMap<HTMLElement, () => void>()

  const cleanup = (row: HTMLElement) => {
    stops.get(row)?.()
    stops.delete(row)
    removeHosts(row, ATTR)
    row.removeAttribute(STATE)
  }

  return {
    name: 'oneLine',
    apply(row, listing, ctx) {
      cleanup(row)
      const { host, root } = createDecoHost(row, ATTR)
      const button = createButton(row.ownerDocument, '', '')

      const paint = () => {
        const open = opened.get(row) === listing.id
        row.setAttribute(STATE, open ? 'open' : 'closed')
        button.textContent = open ? '▴' : '▾'
        button.title = open ? t('one_line_close') : t('one_line_open')
        button.setAttribute('aria-label', button.title)
        button.setAttribute('aria-expanded', String(open))
      }
      const toggle = () => {
        if (opened.get(row) === listing.id) opened.delete(row)
        else opened.set(row, listing.id)
        paint()
      }

      button.addEventListener('click', (ev) => {
        ev.stopPropagation()
        toggle()
      })
      const onClick = (ev: MouseEvent) => {
        const target = ev.target as Element
        // The site's controls and ours keep their own clicks. A click on the price or the listed time sorts.
        if (target.closest('a, button, input, [data-field], [data-st-host]')) return
        // In an open listing only the item's name closes it: the rest is there to read and copy.
        if (row.getAttribute(STATE) === 'open' && !target.closest(ctx.selectors.itemHeader)) return
        if (row.ownerDocument.getSelection()?.toString()) return
        toggle()
      }
      row.addEventListener('click', onClick)
      stops.set(row, () => row.removeEventListener('click', onClick))

      root.append(button)
      detailsAnchor(row, ctx).append(host)
      paint()
    },
    cleanup,
  }
}
