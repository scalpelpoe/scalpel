import type { StoreApi } from 'zustand/vanilla'
import { logoUrl } from '../asset-url'
import { type MessageKey, t } from '../messages'
import type { LayoutState, SidebarPage } from '../sidebar/layout-state'
import { RAIL_ICONS, type RailIconName } from './rail-icons'

const SVG = 'http://www.w3.org/2000/svg'

export const RAIL_NAV: ReadonlyArray<{ id: SidebarPage; label: MessageKey; icon: RailIconName }> = [
  { id: 'bookmarks', label: 'nav_bookmarks', icon: 'bookmark' },
  { id: 'history', label: 'nav_history', icon: 'history' },
  { id: 'live', label: 'nav_live', icon: 'lightning' },
  { id: 'sellers', label: 'nav_sellers', icon: 'shop' },
  { id: 'pinned', label: 'nav_pinned', icon: 'pin' },
  { id: 'settings', label: 'nav_settings', icon: 'settingTwo' },
]

export interface SidebarShell {
  /** Where the React panel mounts. Hidden while collapsed. */
  panel: HTMLElement
  /** Marks the rail when the sidebar bundle failed to load (null clears). */
  setFailure(message: string | null): void
  /** Puts the moving ring around the Sellers button, or takes it away. */
  setSellersCue(on: boolean): void
  dispose(): void
}

function drawIcon(doc: Document, name: RailIconName): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 48 48')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('aria-hidden', 'true')
  for (const [tag, attrs] of RAIL_ICONS[name]) {
    const el = doc.createElementNS(SVG, tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    svg.appendChild(el)
  }
  return svg
}

/** Opens the sidebar on `page`, or closes it when that page is already open. */
function pageButton(
  doc: Document,
  layout: StoreApi<LayoutState>,
  page: SidebarPage,
  label: string,
  className: string,
): HTMLButtonElement {
  const b = doc.createElement('button')
  b.type = 'button'
  b.className = className
  b.title = label
  b.setAttribute('aria-label', label)
  b.dataset.page = page
  b.addEventListener('click', () => {
    const now = layout.getState()
    now.set(!now.collapsed && now.page === page ? { collapsed: true } : { page, collapsed: false })
  })
  return b
}

/**
 * The sidebar's frame in plain DOM: the icon rail on the screen edge and an empty panel slot.
 * It renders without React, so a collapsed sidebar (the default) costs no React load (R22);
 * the React panel mounts into `panel` the first time the sidebar opens.
 */
export function buildSidebarShell(doc: Document, parent: Node, layout: StoreApi<LayoutState>): SidebarShell {
  const shell = doc.createElement('div')
  shell.className = 'st-shell'

  const rail = doc.createElement('nav')
  rail.className = 'st-rail'
  rail.setAttribute('aria-label', t('sidebar_title'))

  // The logo opens About. It looks like a logo and not like the buttons under it.
  const brand = pageButton(doc, layout, 'about', t('nav_about'), 'st-rail-logo')
  const logo = logoUrl()
  if (logo) {
    const img = doc.createElement('img')
    img.src = logo
    img.alt = ''
    img.draggable = false
    brand.appendChild(img)
  }
  rail.appendChild(brand)

  const sep = doc.createElement('div')
  sep.className = 'st-rail-sep'
  sep.setAttribute('aria-hidden', 'true')
  rail.appendChild(sep)

  const navButtons = RAIL_NAV.map(({ id, label, icon }) => {
    const b = pageButton(doc, layout, id, t(label), 'st-rail-btn')
    b.appendChild(drawIcon(doc, icon))
    if (id === 'sellers') {
      const ring = doc.createElement('span')
      ring.className = 'st-rail-ring'
      ring.setAttribute('aria-hidden', 'true')
      b.appendChild(ring)
    }
    rail.appendChild(b)
    return b
  })

  const panel = doc.createElement('div')
  panel.className = 'st-panel'

  shell.append(rail, panel)
  parent.appendChild(shell)

  let failure: string | null = null

  const render = () => {
    const { side, collapsed, page } = layout.getState()
    shell.dataset.side = side
    shell.dataset.collapsed = String(collapsed)
    panel.hidden = collapsed
    brand.title = failure ? t('sidebar_load_failed', { error: failure }) : t('nav_about')
    brand.toggleAttribute('data-failed', failure !== null)
    for (const b of [brand, ...navButtons]) {
      const open = !collapsed && b.dataset.page === page
      b.setAttribute('aria-expanded', String(open))
      if (open) b.setAttribute('aria-current', 'page')
      else b.removeAttribute('aria-current')
    }
  }

  const off = layout.subscribe(render)
  render()

  return {
    panel,
    setFailure(message) {
      failure = message
      render()
    },
    setSellersCue(on) {
      const b = navButtons.find((n) => n.dataset.page === 'sellers')
      if (!b) return
      const label = t(on ? 'nav_sellers_cue' : 'nav_sellers')
      b.toggleAttribute('data-cue', on)
      b.title = label
      b.setAttribute('aria-label', label)
    },
    dispose() {
      off()
      shell.remove()
    },
  }
}
