import { describe, expect, it } from 'vitest'
import { matchNiriWindow, parseNiriOutput, parseNiriWindow, parseNiriWorkspace } from './policy'

describe('niri IPC parsing', () => {
  it('parses a real window reply', () => {
    expect(
      parseNiriWindow({
        id: 1232,
        title: 'Path of Exile',
        app_id: 'steam_app_238960',
        pid: 2186,
        workspace_id: 71,
        is_focused: true,
        is_floating: false,
        is_urgent: false,
        layout: {
          pos_in_scrolling_layout: [1, 1],
          tile_size: [2560.0, 1080.0],
          window_size: [2560, 1080],
          tile_pos_in_workspace_view: null,
          window_offset_in_tile: [0.0, 0.0],
        },
        focus_timestamp: { secs: 368142, nanos: 148201176 },
      }),
    ).toEqual({
      title: 'Path of Exile',
      workspaceId: 71,
      isFocused: true,
      size: { width: 2560, height: 1080 },
    })
  })

  it('drops windows without a workspace or usable layout size', () => {
    expect(parseNiriWindow({ title: 'Path of Exile', layout: { window_size: [2560, 1080] } })).toBeNull()
    expect(parseNiriWindow({ title: 'Path of Exile', workspace_id: 71, layout: {} })).toBeNull()
    expect(
      parseNiriWindow({ title: 'Path of Exile', workspace_id: 71, layout: { window_size: [2560, null] } }),
    ).toBeNull()
    expect(parseNiriWindow(null)).toBeNull()
  })

  it('parses a real workspace reply', () => {
    expect(
      parseNiriWorkspace({
        id: 71,
        idx: 1,
        name: null,
        output: 'DP-2',
        is_urgent: false,
        is_active: true,
        is_focused: true,
        active_window_id: 1232,
      }),
    ).toEqual({ id: 71, output: 'DP-2' })
  })

  it('drops workspaces without an output', () => {
    expect(parseNiriWorkspace({ id: 71, output: null })).toBeNull()
    expect(parseNiriWorkspace({ output: 'DP-2' })).toBeNull()
  })

  it('parses a real output reply without inventing a physical field', () => {
    const parsed = parseNiriOutput({
      name: 'DP-2',
      make: 'Dell Inc.',
      model: 'DELL S2721DGF',
      serial: '7J5B4H3',
      physical_size: [600, 340],
      modes: [{ width: 2560, height: 1440, refresh_rate: 59951, is_preferred: true }],
      current_mode: 1,
      is_custom_mode: false,
      vrr_supported: true,
      vrr_enabled: false,
      logical: { x: 2560, y: 0, width: 2560, height: 1440, scale: 1.0, transform: 'Normal' },
    })
    expect(parsed).toEqual({
      name: 'DP-2',
      logical: { x: 2560, y: 0, width: 2560, height: 1440, scale: 1 },
    })
  })

  it('rejects outputs without a complete logical rectangle', () => {
    expect(parseNiriOutput({ name: 'DP-1', logical: { x: 0, y: 0, width: 1280, height: 720 } })).toBeNull()
    expect(parseNiriOutput({ name: 'DP-1', logical: { x: 0, y: 0, width: 1280, height: 720, scale: 0 } })).toBeNull()
  })
})

describe('niri window matching', () => {
  const windows = [
    { title: 'Path of Exile 2', workspaceId: 2, isFocused: false, size: { width: 1920, height: 1080 } },
    { title: 'Path of Exile', workspaceId: 1, isFocused: true, size: { width: 2560, height: 1440 } },
  ]

  it('matches an exact title', () => {
    expect(matchNiriWindow(windows, 'Path of Exile')).toEqual(windows[1])
  })

  it('matches a title with trailing whitespace', () => {
    expect(
      matchNiriWindow(
        [{ title: 'Path of Exile ', workspaceId: 1, isFocused: true, size: { width: 1, height: 1 } }],
        'Path of Exile',
      ),
    ).toEqual({ title: 'Path of Exile ', workspaceId: 1, isFocused: true, size: { width: 1, height: 1 } })
  })

  it('does not match a longer title that merely starts with the game name', () => {
    expect(matchNiriWindow(windows, 'Path of Ex')).toBeNull()
  })
})
