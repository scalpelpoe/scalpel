import koffi from 'koffi'

/** XCB_CW_OVERRIDE_REDIRECT - the same bit the native overlay tracker sets on
 *  the main overlay window. */
const XCB_CW_OVERRIDE_REDIRECT = 1 << 9

let bindings: ReturnType<typeof bind> | undefined

function bind() {
  const lib = koffi.load('libxcb.so.1')
  return {
    connect: lib.func('void *xcb_connect(const char *displayname, int *screenp)'),
    disconnect: lib.func('int xcb_disconnect(void *connection)'),
    connectionError: lib.func('int xcb_connection_has_error(void *connection)'),
    changeAttributes: lib.func('xcb_change_window_attributes', 'uint32_t', [
      'void *',
      'uint32_t',
      'uint32_t',
      'void *',
    ]),
    // xcb_request_check returns the error reply as a pointer, or NULL when the
    // request went through. Declaring it as an int would truncate the pointer
    // and free() would abort the process on the error path.
    check: lib.func('xcb_request_check', 'void *', ['void *', 'uint32_t']),
  }
}

/** Mark a window as override-redirect, so the window manager leaves it alone.
 *
 *  An ordinary X11 client is a client the compositor manages: niri tiles it
 *  like any other window, so an overlay ends up wherever the layout puts it
 *  instead of where the app asked. Override-redirect windows are unmanaged:
 *  they are mapped exactly where the client asks and never steal the focus.
 *
 *  This has to happen before the window is first mapped, the same way the
 *  native overlay tracker does it for the main overlay window. */
export function makeOverrideRedirect(handle: Buffer): boolean {
  try {
    bindings ??= bind()
    const xcb = bindings
    const connection = xcb.connect(null, null)
    if (!connection) return false
    try {
      if (xcb.connectionError(connection)) return false
      const windowId = handle.readUInt32LE(0)
      const values = Buffer.alloc(4)
      values.writeUInt32LE(1, 0)
      const error = xcb.check(connection, xcb.changeAttributes(connection, windowId, XCB_CW_OVERRIDE_REDIRECT, values))
      if (error) {
        koffi.free(error)
        return false
      }
      return true
    } finally {
      xcb.disconnect(connection)
    }
  } catch {
    return false
  }
}
