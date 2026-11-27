import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const controller = vi.hoisted(() => ({ events: null as unknown as EventEmitter }))
vi.mock('electron', () => ({
  BrowserWindow: {},
  desktopCapturer: {},
  screen: { getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1512, height: 982 } }) },
  systemPreferences: {},
}))
vi.mock('electron-overlay-window', () => ({ OverlayController: controller }))
import { contentBounds, gateOnAccessibility, trackContentBounds } from './native'
import { trackerScale } from '../common/tracker-space'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const display = { x: 0, y: 0, width: 1512, height: 982 }

it('drops the title bar from a windowed game', () => {
  expect(contentBounds({ x: 100, y: 60, width: 800, height: 628 }, display, 28, false)).toEqual({
    x: 100,
    y: 88,
    width: 800,
    height: 600,
  })
})

it('keeps the full bounds of a game that covers its display', () => {
  expect(contentBounds(display, display, 28, false)).toEqual(display)
})

it('reports the full bounds below a camera notch once the game goes fullscreen, after the library moves the overlay', () => {
  controller.events = new EventEmitter()
  const seen: unknown[] = []
  controller.events.on('attach', (event) => seen.push(event))
  controller.events.on('fullscreen', () => seen.push('library moves overlay'))
  controller.events.on('moveresize', (event) => seen.push(event))
  trackContentBounds(28)
  const belowNotch = { x: 0, y: 32, width: 1512, height: 950 }
  controller.events.emit('attach', { ...belowNotch, isFullscreen: false })
  controller.events.emit('fullscreen', { isFullscreen: true })
  controller.events.emit('fullscreen', { isFullscreen: false })
  const windowed = { x: 0, y: 60, width: 1512, height: 922 }
  expect(seen).toEqual([
    { ...windowed, isFullscreen: false },
    'library moves overlay',
    belowNotch,
    'library moves overlay',
    windowed,
  ])
  controller.events.emit('attach', { ...belowNotch, isFullscreen: true })
  expect(seen.at(-1)).toEqual({ ...belowNotch, isFullscreen: true })
})

it('replaces read-only native events, keeping their other fields', () => {
  controller.events = new EventEmitter()
  const seen: unknown[] = []
  controller.events.on('attach', (event) => seen.push(event))
  controller.events.on('focus', () => seen.push('focus'))
  trackContentBounds(28)
  controller.events.emit('attach', Object.freeze({ x: 100, y: 60, width: 800, height: 628, titleIndex: 1 }))
  controller.events.emit('focus')
  expect(seen).toEqual([{ x: 100, y: 88, width: 800, height: 600, titleIndex: 1 }, 'focus'])
})

it('treats macOS tracker positions as DIP', () => {
  expect(trackerScale({ scaleFactor: 2 }, 'darwin')).toBe(1)
  expect(trackerScale({ scaleFactor: 2 }, 'win32')).toBe(2)
})

it('starts the hook once Accessibility is granted, without a relaunch', () => {
  const hook = { start: vi.fn(), stop: vi.fn() }
  let trusted = false
  const gate = gateOnAccessibility(hook, () => trusted)
  gate.start()
  vi.advanceTimersByTime(10_000)
  expect(hook.start).not.toHaveBeenCalled()
  trusted = true
  vi.advanceTimersByTime(10_000)
  expect(hook.start).toHaveBeenCalledOnce()
  gate.stop()
  expect(hook.stop).toHaveBeenCalledOnce()
})

it('stops waiting when stopped, and never stops a hook that did not start', () => {
  const hook = { start: vi.fn(), stop: vi.fn() }
  let trusted = false
  const gate = gateOnAccessibility(hook, () => trusted)
  gate.start()
  gate.stop()
  trusted = true
  vi.advanceTimersByTime(10_000)
  expect(hook.start).not.toHaveBeenCalled()
  expect(hook.stop).not.toHaveBeenCalled()
})
