import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  windows: [] as Array<{
    destroyed: boolean
    show: ReturnType<typeof vi.fn>
    setBounds: ReturnType<typeof vi.fn>
    webContents: { emit: (event: string, ...args: unknown[]) => boolean }
  }>,
}))
vi.mock('electron', () => ({
  BrowserWindow: class {
    destroyed = false
    show = vi.fn()
    setBounds = vi.fn()
    setAlwaysOnTop = vi.fn()
    setIgnoreMouseEvents = vi.fn()
    loadFile = vi.fn()
    loadURL = vi.fn()
    webContents = Object.assign(new EventEmitter(), { ipc: new EventEmitter(), send: vi.fn() })
    constructor() {
      mock.windows.push(this)
    }
    isDestroyed(): boolean {
      return this.destroyed
    }
    destroy(): void {
      this.destroyed = true
    }
  },
  screen: { getPrimaryDisplay: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
}))
vi.mock('../desktop', () => ({ desktop: { getGameBounds: () => null } }))
vi.mock('../game-state', () => ({ getPoeVersion: () => 1 }))
vi.mock('@scalpel/platform', () => ({
  OVERLAY_WINDOW_OPTS: {},
  platform: () => ({ windowTracker: { overlayWindowOptions: () => ({}), adoptOverlay: vi.fn() } }),
}))

import { setSnapGhost } from './snap-canvas'

it('sizes and shows a replacement canvas after the first one fails', () => {
  const rect = { x: 1, y: 1, width: 1, height: 1 }
  setSnapGhost(rect)
  mock.windows[0].webContents.emit('render-process-gone', {}, { reason: 'crashed' })
  expect(mock.windows[0].destroyed).toBe(true)

  setSnapGhost(rect)
  expect(mock.windows).toHaveLength(2)
  expect(mock.windows[1].setBounds).toHaveBeenCalled()
  expect(mock.windows[1].show).toHaveBeenCalledOnce()
})
