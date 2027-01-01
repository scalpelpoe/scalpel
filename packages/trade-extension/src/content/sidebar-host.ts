import type { MountSidebar, SidebarHost } from '../sidebar/contract'
import { applyPageOffset, clearPageOffset, offsetFor } from '../sidebar/layout'
import { featureHealth } from './health'
import { createShadowHost } from './shadow'
import { watchSellers } from './sellers-cue'
import { buildSidebarShell } from './sidebar-shell'

export const SIDEBAR_HOST_ID = 'scalpel-trade-sidebar'

export interface SidebarControllerDeps extends Omit<SidebarHost, 'root' | 'container'> {
  /** Loads the sidebar bundle (React and pages) and returns its mount function. */
  load(): Promise<MountSidebar>
  /** Space the page's scrollbar needs beside the sidebar on the right (Firefox). */
  scrollbarRoom?: number
}

export interface SidebarController {
  stop(): void
}

/**
 * When Firefox updates the extension, it kills the content script in an open tab and starts the new one there. Nothing
 * of the old one runs any more, so its sidebar stays on the page, dead. Call this before the new one adds its own.
 */
export function removeDeadSidebar(doc: Document): void {
  const dead = doc.querySelectorAll(`#${SIDEBAR_HOST_ID}`)
  if (dead.length === 0) return
  for (const host of dead) host.remove()
  clearPageOffset(doc)
}

/**
 * Owns the sidebar's host element, the plain-DOM shell (rail + panel slot) and the page
 * offset. The React panel is loaded only once the sidebar is (or starts) expanded.
 */
export function startSidebar(deps: SidebarControllerDeps): SidebarController {
  const doc = deps.win.document
  const { host, root } = createShadowHost(doc, SIDEBAR_HOST_ID, 'shell')
  // Typing in our inputs must not trigger the trade site's keyboard handlers.
  for (const type of ['keydown', 'keyup', 'keypress']) host.addEventListener(type, (e) => e.stopPropagation())
  doc.body.appendChild(host)
  const shell = buildSidebarShell(doc, root, deps.layout)
  const offSellers = watchSellers(deps.listings, deps.layout, shell.setSellersCue)

  let undoOffset: () => void = () => {}
  let unmount: (() => void) | null = null
  let loading: Promise<void> | null = null
  let frame = 0
  let stopped = false

  const place = () => {
    const { side, width, collapsed } = deps.layout.getState()
    const room = side === 'right' ? (deps.scrollbarRoom ?? 0) : 0
    undoOffset()
    undoOffset = applyPageOffset(doc, side, width, collapsed, room)
    const other = side === 'right' ? 'left' : 'right'
    host.setAttribute(
      'style',
      [
        'position: fixed',
        'top: 0',
        'bottom: 0',
        `${side}: 0`,
        `${other}: auto`,
        `width: ${offsetFor(width, collapsed) + room}px`,
        `--st-scrollbar-room: ${room}px`,
        'height: 100vh',
        'z-index: 2147483000',
        'display: block',
      ]
        .map((d) => `${d} !important`)
        .join('; '),
    )
  }

  const mount = () => {
    if (unmount || loading) return
    loading = deps
      .load()
      .then((fn) => {
        if (stopped) return
        const { load: _load, ...api } = deps
        unmount = fn({ ...api, root, container: shell.panel })
        shell.setFailure(null)
        featureHealth.getState().clear('sidebar')
      })
      .catch((e) => {
        featureHealth.getState().report('sidebar', e)
        // The rail stays usable: it shows the failure, and expanding again retries.
        shell.setFailure(e instanceof Error ? e.message : String(e))
        deps.layout.getState().set({ collapsed: true }, { persist: false })
      })
      .finally(() => {
        loading = null
      })
  }

  const sync = () => {
    frame = 0
    if (stopped) return
    place()
    if (!unmount && !deps.layout.getState().collapsed) mount()
  }

  const offLayout = deps.layout.subscribe((s, prev) => {
    // Page switches are the shell's and the panel's business; only geometry reflows the page.
    if (s.side === prev.side && s.width === prev.width && s.collapsed === prev.collapsed) return
    // A resize drag fires per pointer move; reflow the page at most once a frame.
    if (!frame) frame = deps.win.requestAnimationFrame(sync)
  })
  sync()

  return {
    stop() {
      stopped = true
      offLayout()
      offSellers()
      if (frame) deps.win.cancelAnimationFrame(frame)
      unmount?.()
      shell.dispose()
      undoOffset()
      host.remove()
    },
  }
}
