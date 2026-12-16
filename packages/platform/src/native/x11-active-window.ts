import { withXcb, XCB_ATOM_WINDOW, type XcbSession } from './xcb'

export interface ActiveWindowHandoff {
  /** Publishes `overlay` as the active window while a window titled with one
   *  of `gameTitles` is active. */
  toOverlay(overlay: number, gameTitles: readonly string[]): void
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

/** Wine, including Proton 10, keeps a game in the foreground for as long as
 *  the root `_NET_ACTIVE_WINDOW` names it, and a foreground game that covers the
 *  whole screen holds an X pointer grab for its cursor clip. Giving the
 *  override-redirect overlay input focus does not change that property,
 *  because no window manager manages the overlay, so the grab keeps sending
 *  every click to the game. Publishing the overlay as active ends the grab. */
export function activeWindowHandoff(): ActiveWindowHandoff {
  let replaced: { overlay: number; game: number } | null = null
  return {
    toOverlay: (overlay, gameTitles) => {
      withXcb((session) => {
        const property = session.atom('_NET_ACTIVE_WINDOW')
        const [active = 0] = rootWindows(session, property) ?? []
        if (active === 0 || active === overlay) return
        const title = session.read(active, session.atom('_NET_WM_NAME'), session.atom('UTF8_STRING'))
        if (!title || !gameTitles.includes(title.toString('utf8'))) return
        if (session.write(session.root, property, XCB_ATOM_WINDOW, [overlay])) replaced = { overlay, game: active }
      })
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
