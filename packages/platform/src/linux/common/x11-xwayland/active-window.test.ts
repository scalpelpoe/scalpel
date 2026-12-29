import { beforeEach, expect, it, vi } from 'vitest'
import type { XcbSession } from './xcb'

const ATOMS = ['_NET_ACTIVE_WINDOW', '_NET_WM_NAME', 'UTF8_STRING', '_NET_SUPPORTING_WM_CHECK']
const server = vi.hoisted(() => ({
  active: 0,
  wm: 0,
  titles: new Map<number, string>(),
  writes: 0,
  failReads: false,
  failWrites: false,
}))
const windowList = (windows: number[]) => {
  const value = Buffer.alloc(windows.length * 4)
  windows.forEach((window, i) => value.writeUInt32LE(window, i * 4))
  return value
}
vi.mock('./xcb', () => ({
  XCB_ATOM_WINDOW: 33,
  withXcb: <T>(use: (session: XcbSession) => T): T =>
    use({
      root: 1,
      atom: (name) => ATOMS.indexOf(name),
      read: (window, property) => {
        if (server.failReads) return null
        if (ATOMS[property] === '_NET_WM_NAME') {
          const title = server.titles.get(window)
          return title === undefined ? null : Buffer.from(title)
        }
        if (ATOMS[property] === '_NET_SUPPORTING_WM_CHECK') return windowList(server.wm ? [server.wm] : [])
        // Other root properties are unset: xwayland-satellite has no `_NET_CLIENT_LIST`.
        return windowList(ATOMS[property] === '_NET_ACTIVE_WINDOW' ? [server.active] : [])
      },
      write: (_window, _property, _type, [window]) => {
        if (server.failWrites) return false
        server.active = window
        server.writes++
        return true
      },
      pointer: () => null,
    }),
}))
import { activeWindowHandoff } from './active-window'

const GAME = 0x400001
const OVERLAY = 0x600002
const BROWSER = 0x800003
const WM = 0xa00004
const TITLES = ['Path of Exile']

beforeEach(() => {
  server.active = GAME
  server.wm = 0
  server.titles = new Map([
    [GAME, 'Path of Exile'],
    [BROWSER, 'Firefox'],
  ])
  server.writes = 0
  server.failReads = false
  server.failWrites = false
})

it('publishes the overlay and gives the game back its active window', () => {
  const handoff = activeWindowHandoff()
  expect(handoff.toOverlay(OVERLAY, TITLES)).toBe(true)
  expect(server.active).toBe(OVERLAY)
  expect(handoff.ownsActiveWindow()).toBe(true)
  handoff.toGame()
  expect(server.active).toBe(GAME)
  expect(handoff.ownsActiveWindow()).toBe(false)
})

it('detects wlroots from _NET_SUPPORTING_WM_CHECK and still publishes the overlay', () => {
  server.wm = WM
  server.titles.set(WM, 'wlroots wm')
  const handoff = activeWindowHandoff()
  expect(handoff.isWlroots()).toBe(true)
  expect(handoff.toOverlay(OVERLAY, TITLES)).toBe(true)
  expect(server.active).toBe(OVERLAY)
  handoff.toGame()
  expect(server.active).toBe(GAME)
})

it.each([
  ['another name', 'KWin'],
  ['no name', undefined],
])('reports non-wlroots under a window manager with %s', (_, name) => {
  server.wm = WM
  if (name) server.titles.set(WM, name)
  const handoff = activeWindowHandoff()
  expect(handoff.isWlroots()).toBe(false)
  expect(handoff.toOverlay(OVERLAY, TITLES)).toBe(true)
  expect(server.active).toBe(OVERLAY)
})

it('remembers the game across repeated overlay activations', () => {
  const handoff = activeWindowHandoff()
  expect(handoff.toOverlay(OVERLAY, TITLES)).toBe(true)
  expect(handoff.toOverlay(OVERLAY, TITLES)).toBe(true)
  handoff.toGame()
  expect(server.active).toBe(GAME)
})

it('leaves another active application alone', () => {
  server.active = BROWSER
  activeWindowHandoff().toOverlay(OVERLAY, TITLES)
  expect(server.writes).toBe(0)
})

it('keeps a window the window manager activated after the overlay', () => {
  const handoff = activeWindowHandoff()
  handoff.toOverlay(OVERLAY, TITLES)
  server.active = BROWSER
  expect(handoff.ownsActiveWindow()).toBe(false)
  handoff.toGame()
  expect(server.active).toBe(BROWSER)
})

it('clears the active window instead of naming a game that exited', () => {
  const handoff = activeWindowHandoff()
  handoff.toOverlay(OVERLAY, TITLES)
  server.titles.delete(GAME)
  handoff.toGame()
  expect(server.active).toBe(0)
})

it.each([
  ['read', 'failReads'],
  ['write', 'failWrites'],
] as const)('retries the restore after a failed %s', (_, failure) => {
  const handoff = activeWindowHandoff()
  handoff.toOverlay(OVERLAY, TITLES)
  server[failure] = true
  handoff.toGame()
  server[failure] = false
  expect(server.active).toBe(OVERLAY)
  handoff.toGame()
  expect(server.active).toBe(GAME)
})

it('leaves the property alone without an active window or a prior handoff', () => {
  const handoff = activeWindowHandoff()
  handoff.toGame()
  server.active = 0
  handoff.toOverlay(OVERLAY, TITLES)
  expect(server.writes).toBe(0)
})
