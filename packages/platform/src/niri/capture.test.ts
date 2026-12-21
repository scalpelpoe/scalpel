import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  exec: vi.fn(),
  image: vi.fn(),
  bounds: { x: 0, y: 0, width: 2560, height: 1080 } as { x: number; y: number; width: number; height: number },
  focusedId: 1232,
  workspaceActive: true,
  frameWidth: 2560,
  frameHeight: 1080,
  outputScale: 1,
  toBitmap: vi.fn(() => Buffer.from('bgra')),
}))

vi.mock('node:child_process', () => ({ execFile: vi.fn() }))
vi.mock('node:util', () => ({ promisify: () => mock.exec }))
vi.mock('electron', () => ({
  nativeImage: { createFromBuffer: mock.image },
  screen: {
    getDisplayNearestPoint: () => ({ scaleFactor: 1 }),
    getAllDisplays: () => [{ label: 'DP-2', scaleFactor: 1 }],
  },
}))
vi.mock('electron-overlay-window', () => ({
  OverlayController: {
    get targetBounds() {
      return mock.bounds
    },
  },
}))
vi.mock('./tracker', () => ({ getNiriGameTitles: () => ['Path of Exile'] }))

import { overlayWindowTitle } from '../overlay-identity'
import { captureNiriGame } from './capture'

const gameWindow = {
  id: 1232,
  title: 'Path of Exile',
  app_id: 'steam_app_238960',
  pid: 2186,
  workspace_id: 71,
  is_focused: true,
  is_floating: false,
  layout: {
    pos_in_scrolling_layout: [1, 1],
    tile_size: [2560, 1080],
    window_size: [2560, 1080],
    window_offset_in_tile: [0, 0],
    tile_pos_in_workspace_view: null,
  },
}

const otherWindow = { ...gameWindow, id: 999, title: 'Alacritty', app_id: 'Alacritty', pid: 4242, workspace_id: 10 }

const json = (value: unknown): string => JSON.stringify(value)

beforeEach(() => {
  vi.clearAllMocks()
  mock.bounds = { x: 0, y: 0, width: 2560, height: 1080 }
  mock.focusedId = 1232
  mock.workspaceActive = true
  mock.frameWidth = 2560
  mock.frameHeight = 1080
  mock.outputScale = 1
  mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
    if (cmd === 'grim') return { stdout: Buffer.from('png') }
    if (args[2] === 'windows') return { stdout: json([gameWindow, otherWindow]) }
    if (args[2] === 'focused-window') {
      return { stdout: json(mock.focusedId === gameWindow.id ? gameWindow : otherWindow) }
    }
    if (args[2] === 'workspaces') {
      return {
        stdout: json([
          { id: 71, output: 'DP-2', is_active: mock.workspaceActive, is_focused: true, active_window_id: 1232 },
        ]),
      }
    }
    return {
      stdout: json({
        'DP-2': {
          name: 'DP-2',
          physical: { x: 0, y: 0, width: 2560 * mock.outputScale, height: 1440 * mock.outputScale },
          logical: { x: 0, y: 0, width: 2560, height: 1440, scale: mock.outputScale },
        },
      }),
    }
  })
  mock.image.mockReturnValue({
    isEmpty: () => false,
    getSize: () => ({ width: mock.frameWidth, height: mock.frameHeight }),
    toBitmap: mock.toBitmap,
  })
})

describe('niri game capture', () => {
  it('captures the game region with grim instead of the portal picker', async () => {
    expect(await captureNiriGame()).toEqual({
      frame: {
        data: Buffer.from('bgra'),
        width: 2560,
        height: 1080,
        gameSize: { width: 2560, height: 1080 },
        scale: 1,
      },
    })
    expect(mock.exec).toHaveBeenCalledWith(
      'grim',
      ['-g', '0,0 2560x1080', '-s', '1', '-l', '1', '-'],
      expect.objectContaining({ encoding: 'buffer', timeout: 5000 }),
    )
  })

  it("grabs the output's own pixels on a scaled output", async () => {
    mock.outputScale = 2
    mock.frameWidth = 5120
    mock.frameHeight = 2160
    // The tracker counts logical pixels here, so the grab has to be twice as
    // large to cover the game - and the frame is the game's own size.
    expect((await captureNiriGame()).frame).toMatchObject({ width: 5120, height: 2160, scale: 1 })
    expect(mock.exec).toHaveBeenCalledWith('grim', expect.arrayContaining(['-g', '0,0 5120x2160']), expect.anything())
  })

  it('rejects another application holding the focus before the grab', async () => {
    mock.focusedId = 999
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'focus' })
    expect(mock.exec).not.toHaveBeenCalledWith('grim', expect.anything(), expect.anything())
  })

  it('rejects a game whose workspace is not the one on screen', async () => {
    mock.workspaceActive = false
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'focus' })
    expect(mock.exec).not.toHaveBeenCalledWith('grim', expect.anything(), expect.anything())
  })

  it('discards a frame when the focus changes during the grab', async () => {
    const original = mock.exec.getMockImplementation()!
    mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
      const result = await original(cmd, args)
      if (cmd === 'grim') mock.focusedId = 999
      return result
    })
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'focus' })
    expect(mock.toBitmap).not.toHaveBeenCalled()
  })

  it('rejects a tracked rectangle that does not match the window niri reports', async () => {
    mock.bounds = { x: 0, y: 0, width: 1920, height: 1080 }
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'geometry' })
    expect(mock.exec).not.toHaveBeenCalledWith('grim', expect.anything(), expect.anything())
  })

  it('rejects a rectangle that falls outside every output', async () => {
    mock.bounds = { x: 0, y: 0, width: 2560, height: 1080 }
    mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
      if (cmd === 'grim') return { stdout: Buffer.from('png') }
      if (args[2] === 'windows') return { stdout: json([gameWindow]) }
      if (args[2] === 'focused-window') return { stdout: json(gameWindow) }
      if (args[2] === 'workspaces') {
        return { stdout: json([{ id: 71, output: 'DP-2', is_active: true, is_focused: true }]) }
      }
      return { stdout: json({ 'DP-2': { name: 'DP-2', logical: { x: 0, y: 0, width: 1280, height: 720, scale: 1 } } }) }
    })
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'geometry' })
    expect(mock.exec).not.toHaveBeenCalledWith('grim', expect.anything(), expect.anything())
  })

  it('reports no source when niri does not know the game window', async () => {
    mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
      if (cmd === 'grim') return { stdout: Buffer.from('png') }
      if (args[2] === 'windows') return { stdout: json([otherWindow]) }
      if (args[2] === 'workspaces') {
        return { stdout: json([{ id: 71, output: 'DP-2', is_active: true, is_focused: true }]) }
      }
      return { stdout: json(otherWindow) }
    })
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'no-source' })
  })

  it('accepts our own overlay holding the focus for callers that vouch for it', async () => {
    mock.focusedId = 999
    mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
      if (cmd === 'grim') return { stdout: Buffer.from('png') }
      if (args[2] === 'windows') return { stdout: json([gameWindow]) }
      if (args[2] === 'focused-window') {
        return { stdout: json({ ...gameWindow, id: 5, title: overlayWindowTitle(7) }) }
      }
      if (args[2] === 'workspaces') {
        return { stdout: json([{ id: 71, output: 'DP-2', is_active: true, is_focused: true }]) }
      }
      return {
        stdout: json({ 'DP-2': { name: 'DP-2', logical: { x: 0, y: 0, width: 2560, height: 1440, scale: 1 } } }),
      }
    })
    expect((await captureNiriGame({ skipFocusGate: true })).frame).not.toBeNull()
  })

  it('reports an error when the compositor does not answer', async () => {
    mock.exec.mockRejectedValue(new Error('niri msg exploded'))
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'error' })
  })
})
