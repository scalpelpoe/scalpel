import { describe, expect, it } from 'vitest'
import { overlayWindowTitle } from '../overlay-identity'
import { isNiriGameContext, matchNiriWindow, parseNiriOutput, parseNiriWindow, parseNiriWorkspace } from './policy'

const window = (over: Partial<ReturnType<typeof parseNiriWindow>> = {}) => ({
  id: 1,
  title: 'Path of Exile',
  appId: 'steam_app_238960',
  pid: 10,
  workspaceId: 7,
  isFocused: true,
  isFloating: false,
  size: { width: 2560, height: 1080 },
  ...over,
})

describe('niri IPC parsing', () => {
  it('keeps the window fields the capture path needs', () => {
    expect(
      parseNiriWindow({
        id: 1232,
        title: 'Path of Exile',
        app_id: 'steam_app_238960',
        pid: 2186,
        workspace_id: 71,
        is_focused: false,
        is_floating: false,
        layout: {
          pos_in_scrolling_layout: [1, 1],
          tile_size: [2560, 1080],
          window_size: [2560, 1080],
          window_offset_in_tile: [0, 0],
          tile_pos_in_workspace_view: null,
        },
      }),
    ).toEqual(window({ id: 1232, pid: 2186, workspaceId: 71, isFocused: false }))
  })

  it('drops entries the capture path cannot use', () => {
    expect(parseNiriWindow(null)).toBeNull()
    expect(parseNiriWindow({ id: 'x', pid: 1, workspace_id: 2, layout: { window_size: [1, 1] } })).toBeNull()
    expect(parseNiriWindow({ id: 1, pid: 1, workspace_id: 2, layout: {} })).toBeNull()
  })

  it('reads the logical geometry and scale of an output', () => {
    expect(
      parseNiriOutput({
        name: 'DP-2',
        logical: { x: 0, y: 0, width: 2560, height: 1440, scale: 1, transform: 'Normal' },
      }),
    ).toEqual({
      name: 'DP-2',
      logical: { x: 0, y: 0, width: 2560, height: 1440, scale: 1 },
      physical: { x: 0, y: 0, width: 2560, height: 1440 },
    })
    expect(parseNiriOutput({ name: 'DP-2', logical: { x: 0, y: 0, width: 2560 } })).toBeNull()
  })

  it('reads the pixels of an output, and derives them when they are not reported', () => {
    expect(
      parseNiriOutput({
        name: 'DP-2',
        physical: { x: 0, y: 0, width: 5120, height: 2880 },
        logical: { x: 0, y: 0, width: 2560, height: 1440, scale: 2 },
      }),
    ).toMatchObject({ physical: { x: 0, y: 0, width: 5120, height: 2880 } })
    expect(
      parseNiriOutput({ name: 'DP-2', logical: { x: 0, y: 0, width: 2560, height: 1440, scale: 2 } }),
    ).toMatchObject({ physical: { x: 0, y: 0, width: 5120, height: 2880 } })
  })

  it('reads whether a workspace is the one on screen', () => {
    expect(
      parseNiriWorkspace({ id: 71, output: 'DP-2', is_active: true, is_focused: false, active_window_id: 12 }),
    ).toEqual({
      id: 71,
      output: 'DP-2',
      isActive: true,
      isFocused: false,
      activeWindowId: 12,
    })
    expect(parseNiriWorkspace({ output: 'DP-2' })).toBeNull()
  })
})

describe('niri window matching', () => {
  it('prefers the exact title over a longer one', () => {
    const windows = [window({ id: 2, title: 'Path of Exile 2' }), window({ id: 1 })]
    expect(matchNiriWindow(windows, 'Path of Exile')?.id).toBe(1)
  })

  it('matches a title with trailing whitespace but not a different title', () => {
    expect(matchNiriWindow([window({ title: 'Path of Exile ' })], 'Path of Exile')?.title).toBe('Path of Exile ')
    expect(matchNiriWindow([window({ title: 'Path of Exile 2' })], 'Path of Exile')).toBeNull()
    expect(matchNiriWindow([window({ title: 'Path of Exile (32-bit)' })], 'Path of Exile')).toBeNull()
  })
})

describe('niri input ownership', () => {
  it('allows the focused game', () => {
    expect(isNiriGameContext(window(), window())).toBe(true)
  })

  it('allows our overlay on the game workspace', () => {
    const overlay = window({ id: 2, title: overlayWindowTitle(7) })
    expect(isNiriGameContext(overlay, window())).toBe(true)
  })

  it('rejects another instance of the app', () => {
    const overlay = window({ id: 2, title: `Scalpel Overlay ${process.pid + 1}-7` })
    expect(isNiriGameContext(overlay, window())).toBe(false)
  })

  it('rejects our overlay on another workspace', () => {
    const overlay = window({ id: 2, title: overlayWindowTitle(7), workspaceId: 3 })
    expect(isNiriGameContext(overlay, window())).toBe(false)
  })

  it('rejects other applications and missing compositor state', () => {
    expect(isNiriGameContext(window({ id: 5, pid: 99 }), window())).toBe(false)
    expect(isNiriGameContext(null, window())).toBe(false)
  })
})
