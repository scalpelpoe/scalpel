import type { Enhancer } from '../content/enhancers'
import { createShadowHost } from '../content/shadow'
import { type ExternalLink, listingExternalLinks } from '../site/external-links'
import { removeHosts } from './row-ui'

const ATTR = 'data-st-external-links'
const SVG_NS = 'http://www.w3.org/2000/svg'

function svgEl(doc: Document, tag: string, attrs: Record<string, string>): SVGElement {
  const el = doc.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  return el
}

function linkIcon(doc: Document, target: ExternalLink['target']): SVGElement {
  const isWiki = target === 'wiki'
  const svg = svgEl(doc, 'svg', {
    viewBox: '0 0 24 24',
    width: '24',
    height: '24',
    fill: 'currentColor',
    'aria-hidden': 'true',
    ...(isWiki ? {} : { 'shape-rendering': 'geometricPrecision' }),
  })
  if (isWiki) {
    const label = svgEl(doc, 'text', {
      x: '12',
      y: '19',
      'text-anchor': 'middle',
      fill: 'currentColor',
      'font-family': "Georgia, 'Times New Roman', serif",
      'font-size': '19',
      'font-weight': '700',
    })
    label.textContent = 'W'
    svg.append(label)
  } else {
    svg.append(
      svgEl(doc, 'ellipse', { cx: '12', cy: '5', rx: '8', ry: '3' }),
      svgEl(doc, 'path', { d: 'M4 7 A8 3 0 0 0 20 7 V11 A8 3 0 0 1 4 11 Z' }),
      svgEl(doc, 'path', { d: 'M4 13 A8 3 0 0 0 20 13 V17 A8 3 0 0 1 4 17 Z' }),
    )
  }
  return svg
}

/** Wiki and PoEDB icon links beside the bottom-left corner icon in `.left`. */
export const externalLinks: Enhancer = {
  name: 'externalLinks',
  apply(row, listing, ctx) {
    removeHosts(row, ATTR)
    const anchor = row.querySelector<HTMLElement>('.left')
    if (!anchor) return
    const links = listingExternalLinks(listing.item, ctx.location.game)
    if (links.length === 0) return

    const { host, root } = createShadowHost(row.ownerDocument)
    host.setAttribute(ATTR, '')
    host.style.position = 'absolute'
    host.style.bottom = '10px'
    host.style.left = '34px'
    host.style.zIndex = '1'

    const wrap = row.ownerDocument.createElement('div')
    wrap.className = 'st-ext-links'
    for (const link of links) {
      const a = row.ownerDocument.createElement('a')
      a.className = 'st-ext-link'
      a.href = link.url
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.title = link.title
      a.setAttribute('aria-label', link.title)
      a.append(linkIcon(row.ownerDocument, link.target))
      a.addEventListener('click', (ev) => ev.stopPropagation())
      wrap.append(a)
    }
    root.append(wrap)
    anchor.append(host)
  },
  cleanup(row) {
    removeHosts(row, ATTR)
  },
}
