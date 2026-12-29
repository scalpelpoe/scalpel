import { isWlrootsSession } from './active-window'
import { withXcb, XCB_ATOM_WINDOW, XCB_ATOM_WM_HINTS, XCB_ATOM_WM_TRANSIENT_FOR } from './xcb'

/** `WM_HINTS` with only `InputHint` set, and `input` false. */
const NO_INPUT_HINTS = [1, 0, 0, 0, 0, 0, 0, 0, 0]

/** Link a managed overlay to the game without moving keyboard focus. KWin
 * keeps transients above their parent even when that parent is fullscreen.
 *
 * On wlroots a `pointerOnly` overlay also declines keyboard focus. The XWM
 * there gives focus to whatever window opens or is clicked and refuses to let
 * us hand it back to another process, so the game would never regain it. */
export function linkX11Transient(handle: Buffer, title: string, pointerOnly = false): boolean {
  return (
    withXcb((session) => {
      const { root, atom, read, write } = session
      const clients = read(root, atom('_NET_CLIENT_LIST'), XCB_ATOM_WINDOW) ?? Buffer.alloc(0)
      const name = atom('_NET_WM_NAME')
      const utf8 = atom('UTF8_STRING')
      const overlayId = handle.readUInt32LE(0)
      for (let offset = 0; offset + 4 <= clients.length; offset += 4) {
        const id = clients.readUInt32LE(offset)
        if (id === overlayId || read(id, name, utf8)?.toString('utf8') !== title) continue
        if (pointerOnly && isWlrootsSession(session))
          write(overlayId, XCB_ATOM_WM_HINTS, XCB_ATOM_WM_HINTS, NO_INPUT_HINTS)
        return write(overlayId, XCB_ATOM_WM_TRANSIENT_FOR, XCB_ATOM_WINDOW, [id])
      }
      return false
    }) ?? false
  )
}
