// Windows only lets the foreground process hand focus to another one. Scalpel has
// focus when the user opens a search, so it waives that right for the browser
// that opens the search, and the browser window can come to the front.

/** Any process may set the foreground window. */
const ASFW_ANY = 0xffffffff

type AllowFn = (processId: number) => number

/** Undefined until the first call, null once loading failed (we don't try again). */
let allow: AllowFn | null | undefined

function load(): AllowFn | null {
  try {
    // Loaded on first use, so a native module that fails to load can't take main down at startup.
    const koffi = require('koffi') as typeof import('koffi')
    const user32 = koffi.load('user32.dll')
    return user32.func('int AllowSetForegroundWindow(uint32 dwProcessId)') as AllowFn
  } catch (err) {
    console.error('[trade-link] could not load AllowSetForegroundWindow', err)
    return null
  }
}

/** AllowSetForegroundWindow(ASFW_ANY). Does nothing off Windows and never throws. */
export function allowForeground(): void {
  if (process.platform !== 'win32') return
  if (allow === undefined) allow = load()
  try {
    allow?.(ASFW_ANY)
  } catch (err) {
    console.error('[trade-link] AllowSetForegroundWindow failed', err)
  }
}
