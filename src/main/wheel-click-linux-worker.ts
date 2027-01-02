// worker_thread that turns scroll-wheel notches into clicks on Linux. Started
// and stopped by wheel-click.ts, coordinated through the same SharedArrayBuffer
// as the Windows worker.
//
// X11 and Wayland give clients no way to swallow the wheel globally, so this
// works below them: while ACTIVE it takes an exclusive evdev grab on each mouse
// and replays everything except the wheel through a uinput clone. That behaves
// the same on KWin, Niri and X11. The grab is dropped whenever ACTIVE is off,
// and the kernel drops it (and removes the clones) if the process dies.
//
// Needs read access to the mouse's /dev/input/event* node and write access to
// /dev/uinput. See packaging/linux/70-scalpel-wheel-click.rules.
import { readdirSync, realpathSync } from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'
import koffi from 'koffi'
import { EV_KEY, EV_REL, type InputEvent, MouseTranslator, REL_WHEEL, REL_WHEEL_HI_RES } from './wheel-click-linux-core'
import { OUTPUTS, SLOT, STATUS } from './wheel-click-shared'

const O_RDONLY = 0
const O_WRONLY = 1
const O_NONBLOCK = 0o4000
const O_CLOEXEC = 0o2000000
const EACCES = 13
const POLLIN = 0x1

const EV_ABS = 0x03
const EV_MSC = 0x04
const REL_X = 0x00
const ABS_X = 0x00
const BTN_LEFT = 0x110
const KEY_MAX = 0x2ff

// ioctl request numbers, from linux/input.h and linux/uinput.h.
const IOC_WRITE = 1
const IOC_READ = 2
const ioc = (dir: number, type: string, nr: number, size: number): number =>
  ((dir << 30) | (size << 16) | (type.charCodeAt(0) << 8) | nr) >>> 0
const EVIOCGID = ioc(IOC_READ, 'E', 0x02, 8)
const EVIOCGNAME = (len: number): number => ioc(IOC_READ, 'E', 0x06, len)
const EVIOCGPHYS = (len: number): number => ioc(IOC_READ, 'E', 0x07, len)
const EVIOCGPROP = (len: number): number => ioc(IOC_READ, 'E', 0x09, len)
const EVIOCGKEY = (len: number): number => ioc(IOC_READ, 'E', 0x18, len)
const EVIOCGBIT = (ev: number, len: number): number => ioc(IOC_READ, 'E', 0x20 + ev, len)
const EVIOCGRAB = ioc(IOC_WRITE, 'E', 0x90, 4)
const UI_DEV_CREATE = ioc(0, 'U', 1, 0)
const UI_DEV_DESTROY = ioc(0, 'U', 2, 0)
const UI_DEV_SETUP = ioc(IOC_WRITE, 'U', 3, 92)
const UI_SET_EVBIT = ioc(IOC_WRITE, 'U', 100, 4)
const UI_SET_KEYBIT = ioc(IOC_WRITE, 'U', 101, 4)
const UI_SET_RELBIT = ioc(IOC_WRITE, 'U', 102, 4)
const UI_SET_MSCBIT = ioc(IOC_WRITE, 'U', 104, 4)
const UI_SET_PHYS = ioc(IOC_WRITE, 'U', 108, 8)
const UI_SET_PROPBIT = ioc(IOC_WRITE, 'U', 110, 4)

/** Marks our clones so a rescan never grabs one of them. */
const CLONE_PHYS = 'scalpel-wheel-click'
/** struct input_event on 64-bit: 16 bytes of time, then type, code, value. */
const EVENT_SIZE = 24
const SCAN_MS = 2000
const IDLE_MS = 20
const BUSY_MS = 3

interface Mouse {
  path: string
  fd: number
  clone: number
  grabbed: boolean
  translator: MouseTranslator
}

const state = new Int32Array(workerData.buffer as SharedArrayBuffer)

function report(type: 'error' | 'stopped', detail?: string): void {
  try {
    parentPort?.postMessage({ type, detail })
  } catch {
    // Parent gone; nothing to tell.
  }
}

function run(): void {
  const libc = koffi.load('libc.so.6')
  const open = libc.func('int open(const char *path, int flags)')
  const close = libc.func('int close(int fd)')
  const ioctl = libc.func('int ioctl(int fd, unsigned long request, ...)')
  const read = libc.func('long read(int fd, void *buf, size_t count)')
  const write = libc.func('long write(int fd, const void *buf, size_t count)')
  const poll = libc.func('int poll(void *fds, unsigned long nfds, int timeout)')

  const mice = new Map<string, Mouse>()
  const ignored = new Set<string>()
  const readBuffer = Buffer.alloc(EVENT_SIZE * 64)
  const reported = new Set<string>()

  function reportOnce(detail: string): void {
    if (reported.has(detail)) return
    reported.add(detail)
    report('error', detail)
  }

  /** Event nodes udev lists as mice. Keyboards are expected to be unreadable,
   *  so only a denial on one of these is worth telling the user about. */
  function mouseNodes(): Set<string> {
    const nodes = new Set<string>()
    for (const dir of ['/dev/input/by-id', '/dev/input/by-path']) {
      try {
        for (const name of readdirSync(dir)) {
          if (name.endsWith('-event-mouse')) nodes.add(realpathSync(`${dir}/${name}`))
        }
      } catch {
        // The directory only exists when something is listed in it.
      }
    }
    return nodes
  }

  const setInt = (fd: number, request: number, value: number): boolean =>
    (ioctl(fd, request, 'int', value) as number) >= 0

  function query(fd: number, request: number, size: number): Buffer | null {
    const out = Buffer.alloc(size)
    return (ioctl(fd, request, 'void *', out) as number) >= 0 ? out : null
  }

  const has = (bits: Buffer, bit: number): boolean => ((bits[bit >> 3] ?? 0) & (1 << (bit & 7))) !== 0
  const bitsOf = (bits: Buffer): number[] =>
    Array.from({ length: bits.length * 8 }, (_, i) => i).filter((i) => has(bits, i))
  const text = (b: Buffer | null): string => (b ? b.toString('utf8').replace(/\0[\s\S]*$/, '') : '')

  function createClone(source: number, keys: Buffer, rels: Buffer): number | null {
    const id = query(source, EVIOCGID, 8)
    const name = query(source, EVIOCGNAME(80), 80)
    if (!id || !name) return null
    const fd = open('/dev/uinput', O_WRONLY | O_NONBLOCK | O_CLOEXEC) as number
    if (fd < 0) {
      reportOnce(koffi.errno() === EACCES ? 'permission: /dev/uinput' : `uinput unavailable (errno ${koffi.errno()})`)
      return null
    }
    let ok = setInt(fd, UI_SET_EVBIT, EV_KEY) && setInt(fd, UI_SET_EVBIT, EV_REL)
    for (const code of bitsOf(keys)) ok &&= setInt(fd, UI_SET_KEYBIT, code)
    for (const code of bitsOf(rels)) ok &&= setInt(fd, UI_SET_RELBIT, code)
    const msc = query(source, EVIOCGBIT(EV_MSC, 1), 1)
    if (msc && bitsOf(msc).length) {
      ok &&= setInt(fd, UI_SET_EVBIT, EV_MSC)
      for (const code of bitsOf(msc)) ok &&= setInt(fd, UI_SET_MSCBIT, code)
    }
    for (const prop of bitsOf(query(source, EVIOCGPROP(4), 4) ?? Buffer.alloc(4))) setInt(fd, UI_SET_PROPBIT, prop)
    ok &&= (ioctl(fd, UI_SET_PHYS, 'void *', Buffer.from(`${CLONE_PHYS}\0`)) as number) >= 0
    // Same vendor, product and name as the real mouse, so per-device desktop
    // settings (sensitivity, acceleration, handedness) apply to the clone too.
    const setup = Buffer.alloc(92)
    id.copy(setup, 0)
    name.copy(setup, 8, 0, 79)
    ok &&= (ioctl(fd, UI_DEV_SETUP, 'void *', setup) as number) >= 0
    ok &&= setInt(fd, UI_DEV_CREATE, 0)
    if (!ok) {
      close(fd)
      reportOnce('could not create the virtual mouse')
      return null
    }
    return fd
  }

  function scan(): void {
    let names: string[] = []
    try {
      names = readdirSync('/dev/input').filter((n) => n.startsWith('event'))
    } catch (e) {
      reportOnce(String(e))
    }
    const present = new Set(names.map((n) => `/dev/input/${n}`))
    for (const path of ignored) if (!present.has(path)) ignored.delete(path)
    let denied = false
    let cloneFailed = false
    for (const path of present) {
      if (mice.has(path) || ignored.has(path)) continue
      const fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC) as number
      if (fd < 0) {
        // Not remembered: udev may still be applying permissions.
        if (koffi.errno() === EACCES && mouseNodes().has(path)) denied = true
        continue
      }
      const keys = query(fd, EVIOCGBIT(EV_KEY, (KEY_MAX + 1) / 8), (KEY_MAX + 1) / 8)
      const rels = query(fd, EVIOCGBIT(EV_REL, 2), 2)
      const abs = query(fd, EVIOCGBIT(EV_ABS, 8), 8)
      const isMouse =
        !!keys && !!rels && has(keys, BTN_LEFT) && has(rels, REL_X) && has(rels, REL_WHEEL) && !(abs && has(abs, ABS_X))
      if (!isMouse || text(query(fd, EVIOCGPHYS(64), 64)).startsWith(CLONE_PHYS)) {
        close(fd)
        ignored.add(path)
        continue
      }
      const clone = createClone(fd, keys, rels)
      if (clone === null) {
        close(fd)
        cloneFailed = true
        continue
      }
      mice.set(path, {
        path,
        fd,
        clone,
        grabbed: false,
        translator: new MouseTranslator(has(rels, REL_WHEEL_HI_RES)),
      })
    }
    if (mice.size === 0 && denied && !cloneFailed) reportOnce('permission: /dev/input')
  }

  function emit(mouse: Mouse, events: InputEvent[]): void {
    for (const { type, code, value } of events) {
      const b = Buffer.alloc(EVENT_SIZE)
      b.writeUInt16LE(type, 16)
      b.writeUInt16LE(code, 18)
      b.writeInt32LE(value, 20)
      write(mouse.clone, b, EVENT_SIZE)
    }
  }

  /** Returns false when the device is gone. */
  function drain(mouse: Mouse, forward: boolean): boolean {
    for (;;) {
      const n = Number(read(mouse.fd, readBuffer, readBuffer.length))
      if (n <= 0) return true
      if (!forward) continue
      const output = OUTPUTS[Atomics.load(state, SLOT.BUTTON)] ?? 'split'
      for (let at = 0; at + EVENT_SIZE <= n; at += EVENT_SIZE) {
        const event = {
          type: readBuffer.readUInt16LE(at + 16),
          code: readBuffer.readUInt16LE(at + 18),
          value: readBuffer.readInt32LE(at + 20),
        }
        emit(mouse, mouse.translator.input(event, output, Date.now()))
      }
    }
  }

  function ungrab(mouse: Mouse): void {
    if (!mouse.grabbed) return
    emit(mouse, mouse.translator.release())
    setInt(mouse.fd, EVIOCGRAB, 0)
    mouse.grabbed = false
  }

  function drop(mouse: Mouse): void {
    ungrab(mouse)
    setInt(mouse.clone, UI_DEV_DESTROY, 0)
    close(mouse.clone)
    close(mouse.fd)
    mice.delete(mouse.path)
  }

  function syncGrab(mouse: Mouse): void {
    const want = Atomics.load(state, SLOT.ACTIVE) === 1
    if (!want) return ungrab(mouse)
    if (mouse.grabbed) return
    // Events read before the grab already reached the desktop.
    drain(mouse, false)
    // Grabbing mid-press would leave that button stuck down for the desktop,
    // so wait until everything is up.
    const before = keysDown(mouse)
    if (before === null) return drop(mouse)
    if (before) return
    if (!setInt(mouse.fd, EVIOCGRAB, 1)) return reportOnce('another program has grabbed the mouse')
    // A press can land between the check and the grab. The desktop saw it, so
    // hand the device back and let it see the release too.
    if (keysDown(mouse) !== false) {
      setInt(mouse.fd, EVIOCGRAB, 0)
      return
    }
    mouse.grabbed = true
  }

  /** Whether anything on the device is held, or null if it cannot be read. */
  function keysDown(mouse: Mouse): boolean | null {
    const down = query(mouse.fd, EVIOCGKEY((KEY_MAX + 1) / 8), (KEY_MAX + 1) / 8)
    return down && down.some((byte) => byte !== 0)
  }

  let nextScan = 0
  try {
    Atomics.store(state, SLOT.STATUS, STATUS.RUNNING)
    while (Atomics.load(state, SLOT.STOP) !== 1) {
      if (Date.now() >= nextScan) {
        scan()
        nextScan = Date.now() + SCAN_MS
      }
      for (const mouse of [...mice.values()]) syncGrab(mouse)
      const grabbed = [...mice.values()].filter((m) => m.grabbed)
      Atomics.store(state, SLOT.HOOKED, grabbed.length ? 1 : 0)
      if (grabbed.length === 0) {
        Atomics.wait(state, SLOT.STOP, 0, IDLE_MS)
        continue
      }
      const fds = Buffer.alloc(grabbed.length * 8)
      grabbed.forEach((mouse, i) => {
        fds.writeInt32LE(mouse.fd, i * 8)
        fds.writeInt16LE(POLLIN, i * 8 + 4)
      })
      poll(fds, grabbed.length, grabbed.some((m) => m.translator.busy) ? BUSY_MS : IDLE_MS)
      grabbed.forEach((mouse, i) => {
        const revents = fds.readInt16LE(i * 8 + 6)
        if (revents & POLLIN) drain(mouse, true)
        // POLLERR / POLLHUP: unplugged.
        if (revents & 0x18) return drop(mouse)
        emit(mouse, mouse.translator.tick(Date.now()))
      })
    }
  } finally {
    // Descriptors belong to the process, not this thread: close them here.
    for (const mouse of [...mice.values()]) drop(mouse)
    Atomics.store(state, SLOT.HOOKED, 0)
  }
}

try {
  run()
  Atomics.store(state, SLOT.STATUS, STATUS.STOPPED)
  report('stopped')
} catch (e) {
  Atomics.store(state, SLOT.STATUS, STATUS.FAILED)
  report('error', String(e))
}
