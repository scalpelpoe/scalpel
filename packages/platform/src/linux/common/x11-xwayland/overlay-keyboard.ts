import koffi, { type TypeObject } from 'koffi'
import { openXcb, type XcbConnection } from './xcb'

const KEY_PRESS = 2
const KEY_RELEASE = 3
const EVENT_SIZE = 32
const GRAB_MODE_ASYNC = 1
const XKB_USE_CORE_KEYBOARD = 0x100
/** DetectableAutoRepeat, so a held key repeats without a release each time, plus
 *  GrabsUseXKBState and LookupStateWhenGrabbed, so grabbed events name the
 *  active layout like ungrabbed ones do. */
const XKB_CLIENT_FLAGS = 0x1 | 0x2 | 0x8
const POLL_MS = 8

/** Keyboard access for an overlay the window manager never focuses. */
export interface OverlayKeyboard {
  /** Sends every key to `overlay` instead of the focused window until
   *  `release`. Retries while another client holds the keyboard. */
  capture(overlay: number): void
  /** Returns the keyboard. The server also does so if this process dies. */
  release(): void
}

let bindings: ReturnType<typeof bind> | undefined

function bind() {
  const lib = koffi.load('libxcb.so.1')
  const cookie = koffi.struct({ sequence: 'uint32_t' })
  return {
    grab: lib.func('xcb_grab_keyboard', cookie, ['void *', 'uint8_t', 'uint32_t', 'uint32_t', 'uint8_t', 'uint8_t']),
    grabReply: lib.func('xcb_grab_keyboard_reply', 'void *', ['void *', cookie, 'void *']),
    ungrab: lib.func('xcb_ungrab_keyboard_checked', cookie, ['void *', 'uint32_t']),
    check: lib.func('xcb_request_check', 'void *', ['void *', cookie]),
    send: lib.func('xcb_send_event_checked', cookie, ['void *', 'uint8_t', 'uint32_t', 'uint32_t', 'uint8_t *']),
    poll: lib.func('void *xcb_poll_for_event(void *connection)'),
    connectionError: lib.func('int xcb_connection_has_error(void *connection)'),
    xkb: bindXkb(cookie),
  }
}

function bindXkb(cookie: TypeObject) {
  try {
    const lib = koffi.load('libxcb-xkb.so.1')
    return {
      use: lib.func('xcb_xkb_use_extension', cookie, ['void *', 'uint16_t', 'uint16_t']),
      useReply: lib.func('xcb_xkb_use_extension_reply', 'void *', ['void *', cookie, 'void *']),
      flags: lib.func('xcb_xkb_per_client_flags', cookie, [
        'void *',
        'uint16_t',
        'uint32_t',
        'uint32_t',
        'uint32_t',
        'uint32_t',
        'uint32_t',
      ]),
      flagsReply: lib.func('xcb_xkb_per_client_flags_reply', 'void *', ['void *', cookie, 'void *']),
    }
  } catch {
    return null
  }
}

export function overlayKeyboard(): OverlayKeyboard {
  let connection: XcbConnection | null = null
  let grabbed = false
  let timer: ReturnType<typeof setInterval> | null = null

  /** Delivers `event` to the client that created `overlay`: that is what an
   *  empty event mask means. */
  const send = (to: XcbConnection, overlay: number, event: Buffer) => {
    bindings ??= bind()
    const error = bindings.check(to.handle, bindings.send(to.handle, 0, overlay, 0, event))
    if (error) koffi.free(error)
  }

  const grab = (to: XcbConnection, overlay: number): boolean => {
    bindings ??= bind()
    const cookie = bindings.grab(to.handle, 0, overlay, 0, GRAB_MODE_ASYNC, GRAB_MODE_ASYNC)
    const reply = bindings.grabReply(to.handle, cookie, null)
    if (!reply) return false
    try {
      return koffi.decode(reply, 1, 'uint8_t') === 0
    } finally {
      koffi.free(reply)
    }
  }

  const followLayout = (to: XcbConnection) => {
    bindings ??= bind()
    const { xkb } = bindings
    if (!xkb) return
    const used = xkb.useReply(to.handle, xkb.use(to.handle, 1, 0), null)
    if (used) koffi.free(used)
    const flags = xkb.flags(to.handle, XKB_USE_CORE_KEYBOARD, XKB_CLIENT_FLAGS, XKB_CLIENT_FLAGS, 0, 0, 0)
    const reply = xkb.flagsReply(to.handle, flags, null)
    if (reply) koffi.free(reply)
  }

  const release = () => {
    if (timer) clearInterval(timer)
    timer = null
    grabbed = false
    const closing = connection
    connection = null
    if (!closing) return
    try {
      // Wait for the server, so keys the app injects next reach the game.
      const error = bindings?.check(closing.handle, bindings.ungrab(closing.handle, 0))
      if (error) koffi.free(error)
    } finally {
      closing.close()
    }
  }

  const pump = (overlay: number) => {
    if (!connection || !bindings) return
    if (bindings.connectionError(connection.handle)) {
      release()
      return
    }
    if (!grabbed) {
      grabbed = grab(connection, overlay)
      return
    }
    for (let event = bindings.poll(connection.handle); event; event = bindings.poll(connection.handle)) {
      let copy: Buffer
      try {
        copy = Buffer.from(koffi.decode(event, 'uint8_t', EVENT_SIZE))
      } finally {
        koffi.free(event)
      }
      const type = copy[0] & 0x7f
      if (type === KEY_PRESS || type === KEY_RELEASE) send(connection, overlay, copy)
    }
  }

  return {
    capture: (overlay) => {
      if (connection) return
      connection = openXcb()
      if (!connection) return
      try {
        followLayout(connection)
        grabbed = grab(connection, overlay)
      } catch (error) {
        release()
        throw error
      }
      timer = setInterval(() => {
        try {
          pump(overlay)
        } catch {
          release()
        }
      }, POLL_MS)
    },
    release,
  }
}
