// Layout-aware keycodes for physically-bound hotkeys on Windows.
//
// libuiohook's Windows hook does not report the key's position. It reports
// keycode_scancode_table[vkCode]: the US-layout scancode of whatever virtual key
// the active layout produced. Layouts put the OEM virtual keys on different
// keys, so the same physical key reports different keycodes per layout. The
// French AZERTY "²" key (US "`" position, scancode 0x29) produces VK_OEM_7 and
// arrives as Quote (0x28), not Backquote. A hotkey stored by position therefore
// has to be translated through the foreground window's layout before it can be
// compared with what uiohook reports.
//
// macOS and X11 hooks already report positions, so this is Windows-only.
// Native Windows implementation; other platforms use the identity.
import koffi from 'koffi'
import { UiohookKey as Key } from 'uiohook-napi'

// libuiohook's VK -> keycode rows for every virtual key a layout can put on a
// physically-routed key: letters, digits and the OEM keys. Copied from
// libuiohook/src/windows/input_helper.c (keycode_scancode_table).
const VK_OEM_1 = 0xba
const VK_OEM_PLUS = 0xbb
const VK_OEM_COMMA = 0xbc
const VK_OEM_MINUS = 0xbd
const VK_OEM_PERIOD = 0xbe
const VK_OEM_2 = 0xbf
const VK_OEM_3 = 0xc0
const VK_OEM_4 = 0xdb
const VK_OEM_5 = 0xdc
const VK_OEM_6 = 0xdd
const VK_OEM_7 = 0xde
const VK_OEM_8 = 0xdf
const VK_OEM_102 = 0xe2
const VC_YEN = 0x007d
const VC_LESSER_GREATER = 0x0e46

const VK_TO_UIOHOOK: ReadonlyMap<number, number> = new Map<number, number>([
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c): [number, number] => [c.charCodeAt(0), Key[c as keyof typeof Key]]),
  ...'0123456789'.split('').map((d): [number, number] => [d.charCodeAt(0), Key[d as keyof typeof Key]]),
  [VK_OEM_1, Key.Semicolon],
  [VK_OEM_PLUS, Key.Equal],
  [VK_OEM_COMMA, Key.Comma],
  [VK_OEM_MINUS, Key.Minus],
  [VK_OEM_PERIOD, Key.Period],
  [VK_OEM_2, Key.Slash],
  [VK_OEM_3, Key.Backquote],
  [VK_OEM_4, Key.BracketLeft],
  [VK_OEM_5, Key.Backslash],
  [VK_OEM_6, Key.BracketRight],
  [VK_OEM_7, Key.Quote],
  [VK_OEM_8, VC_YEN],
  [VK_OEM_102, VC_LESSER_GREATER],
])

/** The keycode libuiohook reports for a virtual key, or null when it is not one
 *  a layout puts on a physically-routed key. */
export function uiohookKeycodeForVk(vk: number): number | null {
  return VK_TO_UIOHOOK.get(vk) ?? null
}

/** A keyboard layout handle (HKL). koffi returns intptr_t as a number, or a
 *  bigint past 2^53, and both work as Map keys. */
export type LayoutHandle = number | bigint

export interface LayoutDeps {
  /** The layout of the foreground window's thread, or null when unknown. */
  foregroundLayout(): LayoutHandle | null
  /** MapVirtualKeyEx(scancode, MAPVK_VSC_TO_VK, layout): 0 when unmapped. */
  scancodeToVk(scancode: number, layout: LayoutHandle): number
}

/**
 * Build `layoutKeycode`: the keycode uiohook reports, under the foreground
 * layout, for the key at a US-layout position. uiohook's keycodes for the
 * physically-routed keys equal their set-1 scancodes, so the position goes
 * straight into MapVirtualKeyEx. Falls back to the input when the layout or the
 * virtual key is unknown, which is the US behavior. Results are cached per
 * layout because a layout's mapping never changes.
 */
export function createLayoutKeycode(deps: LayoutDeps): (positionKeycode: number) => number {
  const cache = new Map<LayoutHandle, Map<number, number>>()
  return (positionKeycode) => {
    const layout = deps.foregroundLayout()
    if (layout == null) return positionKeycode
    let perLayout = cache.get(layout)
    if (!perLayout) {
      perLayout = new Map()
      cache.set(layout, perLayout)
    }
    const cached = perLayout.get(positionKeycode)
    if (cached != null) return cached
    const vk = deps.scancodeToVk(positionKeycode, layout)
    const resolved = uiohookKeycodeForVk(vk) ?? positionKeycode
    perLayout.set(positionKeycode, resolved)
    return resolved
  }
}

const MAPVK_VSC_TO_VK = 1

function loadWindowsDeps(): LayoutDeps | null {
  if (process.platform !== 'win32') return null
  try {
    const user32 = koffi.load('user32.dll')
    const getForegroundWindow = user32.func('void *GetForegroundWindow()') as () => unknown
    const getWindowThreadProcessId = user32.func('uint32_t GetWindowThreadProcessId(void *hwnd, void *pid)') as (
      hwnd: unknown,
      pid: null,
    ) => number
    const getKeyboardLayout = user32.func('intptr_t GetKeyboardLayout(uint32_t thread)') as (
      thread: number,
    ) => LayoutHandle
    const mapVirtualKeyEx = user32.func('uint32_t MapVirtualKeyExW(uint32_t code, uint32_t type, intptr_t hkl)') as (
      code: number,
      type: number,
      hkl: LayoutHandle,
    ) => number
    return {
      foregroundLayout: () => {
        const hwnd = getForegroundWindow()
        // No foreground window (e.g. during a desktop switch): thread 0 asks
        // for the calling thread's layout, which is the best remaining guess.
        const thread = hwnd ? getWindowThreadProcessId(hwnd, null) : 0
        const layout = getKeyboardLayout(thread)
        return layout ? layout : null
      },
      scancodeToVk: (scancode, layout) => mapVirtualKeyEx(scancode, MAPVK_VSC_TO_VK, layout),
    }
  } catch {
    return null
  }
}

const windowsDeps = loadWindowsDeps()
const windowsLayoutKeycode = windowsDeps ? createLayoutKeycode(windowsDeps) : null

/** `InputHook.layoutKeycode` for uiohook: translated through the foreground
 *  layout on Windows, the identity elsewhere. Never throws. */
export function layoutKeycode(positionKeycode: number): number {
  if (!windowsLayoutKeycode) return positionKeycode
  try {
    return windowsLayoutKeycode(positionKeycode)
  } catch {
    return positionKeycode
  }
}
