import { beforeEach, expect, it, vi } from 'vitest'
import type { XcbSession } from './xcb'

const ATOMS = ['_NET_CLIENT_LIST', '_NET_WM_NAME', 'UTF8_STRING', '_NET_SUPPORTING_WM_CHECK']
const server = vi.hoisted(() => ({ wmName: 'wlroots wm', writes: [] as unknown[][] }))
const windowList = (windows: number[]) => Buffer.from(new Uint32Array(windows).buffer)
vi.mock('./xcb', () => ({
  XCB_ATOM_WINDOW: 33,
  XCB_ATOM_WM_HINTS: 35,
  XCB_ATOM_WM_TRANSIENT_FOR: 68,
  withXcb: <T>(use: (session: XcbSession) => T): T => {
    const session: Pick<XcbSession, 'root' | 'atom' | 'read' | 'write'> = {
      root: 1,
      atom: (name) => ATOMS.indexOf(name),
      read: (window, property) => {
        if (ATOMS[property] === '_NET_CLIENT_LIST') return windowList([GAME, PAD])
        if (ATOMS[property] === '_NET_SUPPORTING_WM_CHECK') return windowList([WM])
        return Buffer.from(window === WM ? server.wmName : window === GAME ? 'Path of Exile' : 'Scalpel')
      },
      write: (...args) => {
        server.writes.push(args)
        return true
      },
    }
    return use(session as XcbSession)
  },
}))
import { linkX11Transient } from './transient'

const GAME = 0x400001
const PAD = 0x600002
const WM = 0xa00004
const LINK = [PAD, 68, 33, [GAME]]
const NO_INPUT = [PAD, 35, 35, [1, 0, 0, 0, 0, 0, 0, 0, 0]]

beforeEach(() => {
  server.writes = []
})

it.each([
  ['a pointer-only overlay on wlroots', 'wlroots wm', true, [NO_INPUT, LINK]],
  ['an overlay with text fields on wlroots', 'wlroots wm', false, [LINK]],
  ['a pointer-only overlay under another window manager', 'KWin', true, [LINK]],
])('links %s to the game', (_, wmName, pointerOnly, writes) => {
  server.wmName = wmName
  expect(linkX11Transient(windowList([PAD]), 'Path of Exile', pointerOnly)).toBe(true)
  expect(server.writes).toEqual(writes)
})
