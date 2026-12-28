import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  exec: vi.fn(),
  image: vi.fn(),
  targetHasFocus: true,
  bounds: { x: 0, y: 0, width: 1280, height: 720 } as { x: number; y: number; width: number; height: number },
  displayScale: 1,
  frameWidth: 1280,
  frameHeight: 720,
  windows: [] as unknown[],
  workspaces: [] as unknown[],
  outputs: {} as Record<string, unknown>,
}))

vi.mock('node:child_process', () => ({ execFile: vi.fn() }))
vi.mock('node:util', () => ({ promisify: () => mock.exec }))
vi.mock('electron', () => ({
  nativeImage: { createFromBuffer: mock.image },
  screen: {
    getDisplayNearestPoint: () => ({ scaleFactor: mock.displayScale }),
    getAllDisplays: () => [
      { label: 'DP-2', scaleFactor: mock.displayScale },
      { label: 'DP-1', scaleFactor: mock.displayScale },
    ],
  },
}))
vi.mock('electron-overlay-window', () => ({
  OverlayController: {
    get targetHasFocus() {
      return mock.targetHasFocus
    },
    get targetBounds() {
      return mock.bounds
    },
  },
}))

import { captureNiriGame, setNiriTargetTitles } from './capture'

const output = (name: string, x: number, scale: number, width = 1280, height = 720) => ({
  name,
  make: 'Dell Inc.',
  model: 'DELL S2721DGF',
  modes: [{ width: Math.round(width * scale), height: Math.round(height * scale), refresh_rate: 60000 }],
  current_mode: 0,
  vrr_supported: true,
  logical: { x, y: 0, width, height, scale, transform: 'Normal' },
})

const workspace = (id: number, outputName: string) => ({
  id,
  idx: 1,
  name: null,
  output: outputName,
  is_urgent: false,
  is_active: true,
  is_focused: true,
  active_window_id: null,
})

const window = (id: number, title: string, workspaceId: number, isFocused: boolean, width = 1280, height = 720) => ({
  id,
  title,
  app_id: 'steam_app_238960',
  pid: 2186,
  workspace_id: workspaceId,
  is_focused: isFocused,
  is_floating: false,
  is_urgent: false,
  layout: {
    pos_in_scrolling_layout: [1, 1],
    tile_size: [width, height],
    window_size: [width, height],
    tile_pos_in_workspace_view: null,
    window_offset_in_tile: [0, 0],
  },
})

const respond = async (cmd: string, args: string[]) => {
  if (cmd === 'grim') return { stdout: Buffer.from('png') }
  if (cmd === 'niri' && args[2] === 'windows') return { stdout: JSON.stringify(mock.windows) }
  if (cmd === 'niri' && args[2] === 'workspaces') return { stdout: JSON.stringify(mock.workspaces) }
  if (cmd === 'niri' && args[2] === 'outputs') return { stdout: JSON.stringify(mock.outputs) }
  throw new Error(`unexpected command: ${cmd} ${args.join(' ')}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  mock.targetHasFocus = true
  mock.bounds = { x: 0, y: 0, width: 1280, height: 720 }
  mock.displayScale = 1
  mock.frameWidth = 1280
  mock.frameHeight = 720
  mock.outputs = { 'DP-2': output('DP-2', 0, 1) }
  mock.workspaces = [workspace(71, 'DP-2')]
  mock.windows = [window(1232, 'Path of Exile', 71, true)]
  setNiriTargetTitles(['Path of Exile'])
  mock.exec.mockImplementation(respond)
  mock.image.mockReturnValue({
    isEmpty: () => false,
    getSize: () => ({ width: mock.frameWidth, height: mock.frameHeight }),
    toBitmap: () => Buffer.from('bgra'),
  })
})

describe('niri game capture', () => {
  it('captures the game region with grim on the logical rectangle', async () => {
    expect(await captureNiriGame()).toEqual({
      frame: {
        data: Buffer.from('bgra'),
        width: 1280,
        height: 720,
        gameSize: { width: 1280, height: 720 },
        scale: 1,
      },
    })
    expect(mock.exec).toHaveBeenCalledWith(
      'grim',
      ['-g', '0,0 1280x720', '-s', '1', '-l', '1', '-'],
      expect.objectContaining({ encoding: 'buffer', timeout: 5000 }),
    )
  })

  it('passes whole logical coordinates to grim on a scaled output', async () => {
    mock.outputs = { 'DP-2': output('DP-2', 0, 2) }
    mock.bounds = { x: 0, y: 0, width: 2560, height: 1440 }
    mock.displayScale = 2
    mock.frameWidth = 2560
    mock.frameHeight = 1440

    expect(await captureNiriGame()).toEqual({
      frame: {
        data: Buffer.from('bgra'),
        width: 2560,
        height: 1440,
        gameSize: { width: 1280, height: 720 },
        scale: 2,
      },
    })
    expect(mock.exec).toHaveBeenCalledWith(
      'grim',
      ['-g', '0,0 1280x720', '-s', '2', '-l', '1', '-'],
      expect.objectContaining({ encoding: 'buffer', timeout: 5000 }),
    )
  })

  it('also accepts a logical tracker on a scaled output', async () => {
    mock.outputs = { 'DP-2': output('DP-2', 0, 2) }
    mock.displayScale = 2
    mock.frameWidth = 2560
    mock.frameHeight = 1440

    expect((await captureNiriGame()).frame).toMatchObject({ width: 2560, height: 1440, scale: 2 })
    expect(mock.exec).toHaveBeenCalledWith('grim', expect.arrayContaining(['-g', '0,0 1280x720']), expect.anything())
  })

  it('caps the capture at 2160 physical pixels of vertical resolution', async () => {
    mock.outputs = { 'DP-2': output('DP-2', 0, 2, 1280, 1440) }
    mock.windows = [window(1232, 'Path of Exile', 71, true, 1280, 1440)]
    mock.bounds = { x: 0, y: 0, width: 1280, height: 1440 }
    mock.displayScale = 2
    mock.frameWidth = 1920
    mock.frameHeight = 2160

    expect((await captureNiriGame()).frame).toMatchObject({ width: 1920, height: 2160, scale: 1.5 })
    expect(mock.exec).toHaveBeenCalledWith('grim', expect.arrayContaining(['-s', '1.5']), expect.anything())
  })

  it('takes the output from the workspace when the tracker sits at the corner', async () => {
    mock.outputs = { 'DP-1': output('DP-1', 0, 1), 'DP-2': output('DP-2', 1280, 1) }
    mock.workspaces = [workspace(71, 'DP-2')]
    mock.bounds = { x: 0, y: 0, width: 1280, height: 720 }

    expect((await captureNiriGame()).frame).not.toBeNull()
    expect(mock.exec).toHaveBeenCalledWith(
      'grim',
      ['-g', '1280,0 1280x720', '-s', '1', '-l', '1', '-'],
      expect.anything(),
    )
  })

  it('refuses tiled or floating games that do not fill the output', async () => {
    mock.windows = [window(1232, 'Path of Exile', 71, true, 1200, 700)]
    mock.bounds = { x: 0, y: 0, width: 1200, height: 700 }

    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'geometry' })
    expect(mock.exec).not.toHaveBeenCalledWith('grim', expect.anything(), expect.anything())
  })

  it('prefers the focused game in multi-title mode', async () => {
    mock.outputs = { 'DP-1': output('DP-1', 0, 1), 'DP-2': output('DP-2', 1280, 1) }
    mock.workspaces = [workspace(71, 'DP-2'), workspace(72, 'DP-1')]
    mock.windows = [window(1, 'Path of Exile', 71, false), window(2, 'Path of Exile 2', 72, true)]
    setNiriTargetTitles(['Path of Exile', 'Path of Exile 2'])

    expect((await captureNiriGame()).frame).not.toBeNull()
    expect(mock.exec).toHaveBeenCalledWith('grim', ['-g', '0,0 1280x720', '-s', '1', '-l', '1', '-'], expect.anything())
  })

  it('refuses to start a grab while the game does not have focus', async () => {
    mock.targetHasFocus = false
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'focus' })
    expect(mock.exec).not.toHaveBeenCalled()
  })

  it('allows an explicit skipFocusGate caller', async () => {
    mock.targetHasFocus = false
    expect((await captureNiriGame({ skipFocusGate: true })).frame).not.toBeNull()
  })

  it('rejects a tracker rectangle that does not match the niri game window', async () => {
    mock.bounds = { x: 0, y: 0, width: 999, height: 720 }
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'geometry' })
    expect(mock.exec).not.toHaveBeenCalledWith('grim', expect.anything(), expect.anything())
  })

  it('rejects a missing game window or unknown workspace/output', async () => {
    mock.windows = [window(1232, 'Alacritty', 71, false)]
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'no-source' })

    mock.windows = [window(1232, 'Path of Exile', 999, true)]
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'geometry' })
    expect(mock.exec).not.toHaveBeenCalledWith('grim', expect.anything(), expect.anything())
  })

  it('discards a frame when focus changes during the grab', async () => {
    const base = mock.exec.getMockImplementation()!
    mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
      if (cmd === 'grim') {
        mock.targetHasFocus = false
        return { stdout: Buffer.from('png') }
      }
      return base(cmd, args)
    })
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'focus' })
    expect(mock.image).not.toHaveBeenCalled()
  })

  it('discards a frame when the tracker moves during the grab', async () => {
    const base = mock.exec.getMockImplementation()!
    mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
      if (cmd === 'grim') {
        mock.bounds = { x: 10, y: 0, width: 1280, height: 720 }
        return { stdout: Buffer.from('png') }
      }
      return base(cmd, args)
    })
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'geometry' })
    expect(mock.image).not.toHaveBeenCalled()
  })

  it('rejects an empty image and a frame of the wrong size', async () => {
    mock.image.mockReturnValueOnce({ isEmpty: () => true })
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'empty-frame' })

    mock.frameWidth = 640
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'geometry' })
  })

  it('reports a missing grim without opening a portal picker', async () => {
    const base = mock.exec.getMockImplementation()!
    mock.exec.mockImplementation(async (cmd: string, args: string[]) => {
      if (cmd === 'grim') throw Object.assign(new Error('missing grim'), { code: 'ENOENT' })
      return base(cmd, args)
    })
    expect(await captureNiriGame()).toEqual({ frame: null, failure: 'error' })
  })
})
