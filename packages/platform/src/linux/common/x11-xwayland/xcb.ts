import koffi from 'koffi'

export const XCB_ATOM_STRING = 31
export const XCB_ATOM_WINDOW = 33
export const XCB_ATOM_WM_HINTS = 35
export const XCB_ATOM_WM_CLASS = 67
export const XCB_ATOM_WM_TRANSIENT_FOR = 68

/** One connection to the X server named by `DISPLAY`. */
export interface XcbSession {
  readonly root: number
  atom(name: string): number
  /** The property's raw value, empty when it is unset, or null when the
   *  request fails. */
  read(window: number, property: number, type: number): Buffer | null
  /** Replaces a property with 32-bit values. False when the server rejects it. */
  write(window: number, property: number, type: number, values: number[]): boolean
  /** The pointer's position on the root window, or null when the request fails. */
  pointer(): { x: number; y: number } | null
}

/** A session that stays connected until `close`. */
export interface XcbConnection extends XcbSession {
  /** The `xcb_connection_t *`, for requests this module does not bind. */
  readonly handle: unknown
  close(): void
}

let bindings: ReturnType<typeof bind> | undefined

function bind() {
  const lib = koffi.load('libxcb.so.1')
  const cookie = koffi.struct({ sequence: 'uint32_t' })
  const iterator = koffi.struct({ data: 'void *', rem: 'int', index: 'int' })
  return {
    connect: lib.func('void *xcb_connect(const char *displayname, int *screenp)'),
    disconnect: lib.func('void xcb_disconnect(void *connection)'),
    connectionError: lib.func('int xcb_connection_has_error(void *connection)'),
    setup: lib.func('const void *xcb_get_setup(void *connection)'),
    roots: lib.func('xcb_setup_roots_iterator', iterator, ['void *']),
    intern: lib.func('xcb_intern_atom', cookie, ['void *', 'uint8_t', 'uint16_t', 'str']),
    internReply: lib.func('xcb_intern_atom_reply', 'void *', ['void *', cookie, 'void *']),
    property: lib.func('xcb_get_property', cookie, [
      'void *',
      'uint8_t',
      'uint32_t',
      'uint32_t',
      'uint32_t',
      'uint32_t',
      'uint32_t',
    ]),
    propertyReply: lib.func('xcb_get_property_reply', 'void *', ['void *', cookie, 'void *']),
    value: lib.func('void *xcb_get_property_value(const void *reply)'),
    length: lib.func('int xcb_get_property_value_length(const void *reply)'),
    change: lib.func('xcb_change_property_checked', cookie, [
      'void *',
      'uint8_t',
      'uint32_t',
      'uint32_t',
      'uint32_t',
      'uint8_t',
      'uint32_t',
      'uint32_t *',
    ]),
    check: lib.func('xcb_request_check', 'void *', ['void *', cookie]),
    pointer: lib.func('xcb_query_pointer', cookie, ['void *', 'uint32_t']),
    pointerReply: lib.func('xcb_query_pointer_reply', 'void *', ['void *', cookie, 'void *']),
  }
}

/** Connects to the X server, or returns null when it is unreachable. */
export function openXcb(): XcbConnection | null {
  bindings ??= bind()
  const xcb = bindings
  const connection = xcb.connect(null, null)
  if (!connection) return null
  let keep = false
  try {
    if (xcb.connectionError(connection)) return null
    const rootIterator = xcb.roots(xcb.setup(connection))
    if (!rootIterator.data || rootIterator.rem <= 0) return null
    const root = koffi.decode(rootIterator.data, 'uint32_t') as number
    const opened: XcbConnection = {
      handle: connection,
      close: () => xcb.disconnect(connection),
      root,
      atom: (name) => {
        const reply = xcb.internReply(connection, xcb.intern(connection, 0, name.length, name), null)
        if (!reply) return 0
        try {
          return koffi.decode(reply, 8, 'uint32_t') as number
        } finally {
          koffi.free(reply)
        }
      },
      read: (window, property, type) => {
        const reply = xcb.propertyReply(connection, xcb.property(connection, 0, window, property, type, 0, 4096), null)
        if (!reply) return null
        try {
          const size = xcb.length(reply)
          return size > 0 ? Buffer.from(koffi.decode(xcb.value(reply), 'uint8_t', size)) : Buffer.alloc(0)
        } finally {
          koffi.free(reply)
        }
      },
      write: (window, property, type, values) => {
        const error = xcb.check(
          connection,
          xcb.change(connection, 0, window, property, type, 32, values.length, values),
        )
        if (!error) return true
        koffi.free(error)
        return false
      },
      pointer: () => {
        const reply = xcb.pointerReply(connection, xcb.pointer(connection, root), null)
        if (!reply) return null
        try {
          return { x: koffi.decode(reply, 16, 'int16_t') as number, y: koffi.decode(reply, 18, 'int16_t') as number }
        } finally {
          koffi.free(reply)
        }
      },
    }
    keep = true
    return opened
  } finally {
    if (!keep) xcb.disconnect(connection)
  }
}

/** Runs `use` on a short-lived connection, or returns null when the X server
 *  is unreachable. */
export function withXcb<T>(use: (session: XcbSession) => T): T | null {
  const connection = openXcb()
  if (!connection) return null
  try {
    return use(connection)
  } finally {
    connection.close()
  }
}
