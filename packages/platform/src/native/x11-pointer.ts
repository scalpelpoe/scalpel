import koffi from 'koffi'

let bindings: ReturnType<typeof bind> | undefined

function bind() {
  const lib = koffi.load('libX11.so.6')
  return {
    openDisplay: lib.func('XOpenDisplay', 'void *', ['const char *']),
    closeDisplay: lib.func('XCloseDisplay', 'int', ['void *']),
    defaultRootWindow: lib.func('XDefaultRootWindow', 'uint32_t', ['void *']),
    queryPointer: lib.func('XQueryPointer', 'int', [
      'void *',
      'uint32_t',
      'void *',
      'void *',
      'void *',
      'void *',
      'void *',
      'void *',
      'void *',
    ]),
  }
}

/** The pointer position in X11 root coordinates, or null when the query fails.
 *
 *  Chromium's own cursor read only moves when the pointer passes over one of
 *  our windows: the game is an X11 client of its own, so Chromium never sees
 *  the motion and its cached position goes stale exactly where the app needs
 *  it - over the game. The X server's own answer is live everywhere, which is
 *  what a radial menu opening under the cursor has to be built on. */
export function x11PointerRoot(): { x: number; y: number } | null {
  if (process.platform !== 'linux') return null
  try {
    bindings ??= bind()
    const x11 = bindings
    const display = x11.openDisplay(null)
    if (!display) return null
    try {
      const root = x11.defaultRootWindow(display)
      const rootWindow = Buffer.alloc(4)
      const child = Buffer.alloc(4)
      const rootX = Buffer.alloc(4)
      const rootY = Buffer.alloc(4)
      const winX = Buffer.alloc(4)
      const winY = Buffer.alloc(4)
      const mask = Buffer.alloc(4)
      if (x11.queryPointer(display, root, rootWindow, child, rootX, rootY, winX, winY, mask) === 0) return null
      return { x: rootX.readInt32LE(0), y: rootY.readInt32LE(0) }
    } finally {
      x11.closeDisplay(display)
    }
  } catch {
    return null
  }
}
