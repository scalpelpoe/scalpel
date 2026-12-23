import type { BrowserWindow } from 'electron'

/** The title every Scalpel overlay window carries.
 *
 *  Compositors identify our windows by title: under niri every X11 client
 *  reports the XWayland host's pid, so the pid cannot tell our windows from
 *  the game's or from another application's. The process id is part of the
 *  name so that two instances of the app cannot claim each other's windows. */
export const OVERLAY_TITLE_PREFIX = 'Scalpel Overlay'

/** The title an overlay window carries, which is how the compositor's window
 *  is found. The process id keeps two instances of the app apart. */
export function overlayWindowTitle(windowId: number): string {
  return `${OVERLAY_TITLE_PREFIX} ${process.pid}-${windowId}`
}

/** Whether a compositor window title names one of this process's overlays. */
export function isOwnOverlayTitle(title: string): boolean {
  return title.startsWith(`${OVERLAY_TITLE_PREFIX} ${process.pid}-`)
}

/** Name an overlay window so the compositor can pick it out.
 *
 *  Several plugin windows load the same HTML title, so the window's identity
 *  is part of the name. */
export function nameOverlayWindow(win: BrowserWindow): void {
  const titlePrefix = overlayWindowTitle(win.id)
  win.setTitle(titlePrefix)
  win.on('page-title-updated', (event, title) => {
    event.preventDefault()
    win.setTitle(`${titlePrefix}: ${title}`)
  })
}
