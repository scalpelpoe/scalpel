import { withXcb, XCB_ATOM_STRING, XCB_ATOM_WINDOW, XCB_ATOM_WM_CLASS, type XcbSession } from './xcb'

export interface ActiveWindowHandoff {
  /** Whether the current X11 window manager identifies itself as wlroots. */
  isWlroots(): boolean
  /** Publishes `overlay` as the active window while a window titled with one
   *  of `gameTitles` is active. Returns true when this handoff owns
   *  `_NET_ACTIVE_WINDOW`. */
  toOverlay(overlay: number, gameTitles: readonly string[]): boolean
  /** Whether this handoff still owns `_NET_ACTIVE_WINDOW`. Clears the recorded
   *  handoff when another window became active. */
  ownsActiveWindow(): boolean
  /** Restores the window `toOverlay` replaced, or none if it was destroyed,
   *  unless the window manager has activated another window since. */
  toGame(): void
}

/** Reads a root property that holds a list of windows, or null when the
 *  request fails. */
function rootWindows({ root, read }: XcbSession, property: number): number[] | null {
  const value = read(root, property, XCB_ATOM_WINDOW)
  return value && Array.from({ length: value.length >> 2 }, (_, i) => value.readUInt32LE(i * 4))
}

export interface X11ActiveWindow {
  readonly title: string
  readonly instance: string | null
  readonly className: string | null
}

/** The window the X server reports as active, or null when there is none. On
 *  Wayland that includes every moment a native Wayland window has focus. */
export function readX11ActiveWindow(): X11ActiveWindow | null {
  return withXcb((session) => {
    const [active = 0] = rootWindows(session, session.atom('_NET_ACTIVE_WINDOW')) ?? []
    if (active === 0) return null
    const title = session.read(active, session.atom('_NET_WM_NAME'), session.atom('UTF8_STRING'))
    if (!title) return null
    // WM_CLASS is `instance\0class\0`.
    const [instance, className] =
      session.read(active, XCB_ATOM_WM_CLASS, XCB_ATOM_STRING)?.toString('latin1').split('\0') ?? []
    return { title: title.toString('utf8'), instance: instance || null, className: className || null }
  })
}

/** wlroots rejects cross-PID `xcb_set_input_focus` and bounces focus back to
 *  the game, so the backend skips native input focus there and relies on the
 *  `_NET_ACTIVE_WINDOW` handoff alone to break Wine's fullscreen pointer grab. */
export function isWlrootsSession(session: XcbSession): boolean {
  const [wm = 0] = rootWindows(session, session.atom('_NET_SUPPORTING_WM_CHECK')) ?? []
  if (wm === 0) return false
  const name = session.read(wm, session.atom('_NET_WM_NAME'), session.atom('UTF8_STRING'))
  return name?.toString('utf8') === 'wlroots wm'
}

/** Wine, including Proton 10, keeps a game in the foreground for as long as
 *  the root `_NET_ACTIVE_WINDOW` names it, and a foreground game that covers the
 *  whole screen holds an X pointer grab for its cursor clip. Giving the
 *  override-redirect overlay input focus does not change that property,
 *  because no window manager manages the overlay, so the grab keeps sending
 *  every click to the game. Publishing the overlay as active ends the grab. */
export function activeWindowHandoff(): ActiveWindowHandoff {
  let replaced: { overlay: number; game: number } | null = null
  return {
    isWlroots: () => withXcb(isWlrootsSession) ?? false,
    toOverlay: (overlay, gameTitles) =>
      withXcb((session) => {
        const property = session.atom('_NET_ACTIVE_WINDOW')
        const [active = 0] = rootWindows(session, property) ?? []
        if (active === overlay) return replaced?.overlay === overlay
        if (active === 0) return false
        const title = session.read(active, session.atom('_NET_WM_NAME'), session.atom('UTF8_STRING'))
        if (!title || !gameTitles.includes(title.toString('utf8'))) return false
        if (!session.write(session.root, property, XCB_ATOM_WINDOW, [overlay])) return false
        replaced = { overlay, game: active }
        return true
      }) ?? false,
    ownsActiveWindow: () => {
      if (!replaced) return false
      const { overlay } = replaced
      const active = withXcb((session) => rootWindows(session, session.atom('_NET_ACTIVE_WINDOW')))
      if (!active) return true
      if (active[0] === overlay) return true
      replaced = null
      return false
    },
    toGame: () => {
      if (!replaced) return
      const { overlay, game } = replaced
      const settled = withXcb((session) => {
        const property = session.atom('_NET_ACTIVE_WINDOW')
        const active = rootWindows(session, property)
        if (!active) return false
        if (active[0] !== overlay) return true
        // Reading a destroyed window fails. `_NET_CLIENT_LIST` cannot tell,
        // because xwayland-satellite does not publish it.
        const exists = session.read(game, session.atom('_NET_WM_NAME'), session.atom('UTF8_STRING')) !== null
        return session.write(session.root, property, XCB_ATOM_WINDOW, [exists ? game : 0])
      })
      if (settled) replaced = null
    },
  }
}
