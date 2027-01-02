// "Wheel click": while toggled on and Path of Exile is focused, each
// scroll-wheel notch becomes a click (and the scroll itself is swallowed), for
// fast Ctrl+click stash sorting. Windows and Linux, opt-in.
//
// Toggled by one of: Caps Lock, Scroll Lock, or a custom hotkey.
//
// The input side lives in a worker_thread (wheel-click-worker.ts on Windows,
// wheel-click-linux-worker.ts on Linux); this side starts/stops it, keeps the
// shared gate current.
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { Key, platform } from '@scalpel/platform'
import { guardNativeListener, recordMainBreadcrumb, recordMainDiagnostic } from './diagnostics'
import { capsLockOn } from './wheel-click-lock'
import {
  DEFAULT_TOGGLE_KEY,
  SLOT,
  SLOT_COUNT,
  STATUS,
  OUTPUTS,
  type WheelClickOutput,
  type WheelClickToggleKey,
  normalizeOutput,
  normalizeToggleKey,
  toggleKeyVk,
} from './wheel-click-shared'

/** How often the toggle state is re-read while running. */
const POLL_MS = 50
/** Hyprland answers inputAllowed() by spawning a process, so ask less often. */
const INPUT_ALLOWED_TTL_MS = 500

interface Running {
  worker: Worker
  state: Int32Array
}

let enabled = false
let toggleKey: WheelClickToggleKey = DEFAULT_TOGGLE_KEY
let output: WheelClickOutput = 'split'
/** Toggle state of the custom-hotkey mode. */
let hotkeyOn = false
/** Linux only: Scroll Lock has no lock state there, so presses are counted. */
let scrollLockOn = false
let scrollLockHeld = false
let allowed = false
let allowedAt = Number.NEGATIVE_INFINITY
let running: Running | null = null
let timer: ReturnType<typeof setInterval> | null = null
let listenersAttached = false
let lastError: string | null = null

function supported(): boolean {
  return process.platform === 'win32' || process.platform === 'linux'
}

const linux = (): boolean => process.platform === 'linux'

function inputAllowed(): boolean {
  const now = Date.now()
  if (now - allowedAt >= INPUT_ALLOWED_TTL_MS) {
    allowed = platform().windowTracker.inputAllowed()
    allowedAt = now
  }
  return allowed
}

function linuxToggleOn(): boolean {
  if (toggleKey === 'Hotkey') return hotkeyOn
  if (toggleKey === 'ScrollLock') return scrollLockOn
  return capsLockOn()
}

/** Push the current gate into the shared buffer the worker reads. Cheap; called
 *  on every focus/geometry change and on each poll. */
function syncGate(): void {
  if (!running) return
  const { state } = running
  Atomics.store(state, SLOT.TOGGLE_VK, toggleKeyVk(toggleKey))
  Atomics.store(state, SLOT.HOTKEY_ON, hotkeyOn ? 1 : 0)
  Atomics.store(state, SLOT.BUTTON, OUTPUTS.indexOf(output))
  const { windowTracker } = platform()
  const focused = enabled && windowTracker.targetHasFocus
  if (linux()) {
    const on = focused && linuxToggleOn()
    Atomics.store(state, SLOT.TOGGLE_ON, on ? 1 : 0)
    Atomics.store(state, SLOT.ACTIVE, on && inputAllowed() ? 1 : 0)
    return
  }
  const tb = windowTracker.targetBounds
  if (tb) {
    Atomics.store(state, SLOT.X, Math.round(tb.x))
    Atomics.store(state, SLOT.Y, Math.round(tb.y))
    Atomics.store(state, SLOT.W, Math.round(tb.width))
    Atomics.store(state, SLOT.H, Math.round(tb.height))
  }
  Atomics.store(state, SLOT.ACTIVE, focused && !!tb?.width ? 1 : 0)
}

function attachListeners(): void {
  if (listenersAttached) return
  listenersAttached = true
  const sync = guardNativeListener('wheel-click-sync', () => {
    allowedAt = Number.NEGATIVE_INFINITY
    syncGate()
  })
  for (const event of ['focus', 'blur', 'attach', 'detach', 'moveresize'] as const) {
    platform().windowTracker.events.on(event, sync)
  }
}

function onWorkerError(detail: string): void {
  lastError = detail
  recordMainDiagnostic('wheel-click-hook', new Error(detail))
}

function startWorker(): void {
  if (running) return
  const state = new Int32Array(new SharedArrayBuffer(SLOT_COUNT * Int32Array.BYTES_PER_ELEMENT))
  const script = linux() ? 'wheel-click-linux-worker.js' : 'wheel-click-worker.js'
  let worker: Worker
  try {
    worker = new Worker(path.join(__dirname, script), { workerData: { buffer: state.buffer } })
  } catch (e) {
    lastError = String(e)
    recordMainDiagnostic('wheel-click-start', e)
    return
  }
  // The thread loops until told to stop; it must never hold the app open.
  worker.unref()
  const self: Running = { worker, state }
  running = self
  worker.on('message', (msg: { type: string; detail?: string }) => {
    if (msg?.type === 'error') onWorkerError(msg.detail ?? 'unknown')
  })
  worker.on('error', (e) => {
    lastError = String(e)
    recordMainDiagnostic('wheel-click-worker', e)
  })
  worker.on('exit', () => {
    if (running === self) running = null
  })
  syncGate()
  timer = setInterval(guardNativeListener('wheel-click-poll', syncGate), POLL_MS)
  timer.unref?.()
  recordMainBreadcrumb('wheel-click worker started')
}

function stopWorker(): void {
  if (timer) clearInterval(timer)
  timer = null
  if (!running) return
  const { state } = running
  // Gate off first so nothing is swallowed while the thread winds down (it
  // notices STOP on its next tick, <=100ms).
  Atomics.store(state, SLOT.ACTIVE, 0)
  Atomics.store(state, SLOT.STOP, 1)
  // A re-enable before it exits gets a fresh worker + buffer; the old one
  // passes everything through until it's gone.
  running = null
}

/** Software toggles start off again after any change of mode. */
function resetToggles(): void {
  hotkeyOn = false
  scrollLockOn = false
  scrollLockHeld = false
}

export function setWheelClickEnabled(on: boolean): void {
  enabled = on
  if (!supported()) return
  if (on) {
    attachListeners()
    startWorker()
    syncGate()
  } else {
    resetToggles()
    stopWorker()
  }
}

/** Choose what toggles the feature. Applies live to a running worker. */
export function setWheelClickToggleKey(key: unknown): void {
  const next = normalizeToggleKey(key)
  if (next !== toggleKey) resetToggles()
  toggleKey = next
  syncGate()
}

export function setWheelClickButton(value: unknown): void {
  output = normalizeOutput(value)
  syncGate()
}

/** Whether the custom hotkey should be bound at all. Otherwise it would be
 *  taken from the game while doing nothing. */
export function wheelClickUsesHotkey(): boolean {
  return supported() && enabled && toggleKey === 'Hotkey'
}

/** The custom hotkey was pressed. Ignored unless that mode is selected. */
export function toggleWheelClickHotkey(): void {
  if (!enabled || toggleKey !== 'Hotkey') return
  hotkeyOn = !hotkeyOn
  syncGate()
}

/** Raw key events from the input hook, for Scroll Lock on Linux. */
export function handleWheelClickKey(keycode: number, down: boolean): void {
  if (!linux() || keycode !== Key.ScrollLock) return
  if (!down) {
    scrollLockHeld = false
    return
  }
  // Auto-repeat sends more keydowns while the key is held.
  if (scrollLockHeld) return
  scrollLockHeld = true
  if (!enabled || toggleKey !== 'ScrollLock' || !platform().windowTracker.targetHasFocus) return
  scrollLockOn = !scrollLockOn
  syncGate()
}

export function stopWheelClick(): void {
  enabled = false
  stopWorker()
}

/** True when the worker is currently turning wheel events into clicks, so other
 *  wheel consumers (stash tab scrolling) should stand down.
 *  TOGGLE_ON is the toggle state as of the worker's last look. On Windows the
 *  hook is (re)installed on every focus gain, after uiohook's, so it runs first
 *  and has already refreshed TOGGLE_ON by the time uiohook sees the event. */
export function wheelClickOwnsWheel(): boolean {
  if (!running) return false
  const { state } = running
  return (
    Atomics.load(state, SLOT.ACTIVE) === 1 &&
    Atomics.load(state, SLOT.HOOKED) === 1 &&
    Atomics.load(state, SLOT.TOGGLE_ON) === 1
  )
}

export function getWheelClickDiagnostics(): Record<string, unknown> {
  const state = running?.state
  return {
    enabled,
    toggleKey,
    output,
    supported: supported(),
    running: !!running,
    status: state ? Atomics.load(state, SLOT.STATUS) : null,
    statusRunning: state ? Atomics.load(state, SLOT.STATUS) === STATUS.RUNNING : false,
    active: state ? Atomics.load(state, SLOT.ACTIVE) === 1 : false,
    hooked: state ? Atomics.load(state, SLOT.HOOKED) === 1 : false,
    converted: state ? Atomics.load(state, SLOT.CONVERTED) : 0,
    clicks: state ? Atomics.load(state, SLOT.CLICKS) : 0,
    lastError,
  }
}
