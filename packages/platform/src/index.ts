import { relaunchArgs as selectRelaunchArgs } from './select'
import type { PlatformEnv } from './types'
import { waylandLayerShellSupported } from './wayland/backend'

export { OVERLAY_WINDOW_OPTS } from 'electron-overlay-window'
export { Key } from './input'
export { platform } from './platform'
export { currentEnv, selectBackend } from './select'

export function relaunchArgs(
  env: PlatformEnv,
  waylandSupported: () => boolean = () => waylandLayerShellSupported(env),
): string[] | null {
  return selectRelaunchArgs(env, waylandSupported)
}
export type {
  AttachEvent,
  BackendId,
  CaptureFailure,
  CaptureFrame,
  CaptureOptions,
  CaptureResult,
  Clipboard,
  Cursor,
  FullscreenEvent,
  GameCapture,
  GameWindowSource,
  GlobalShortcuts,
  InputEvents,
  InputHook,
  InputKeyEvent,
  InputMouseEvent,
  InputWheelEvent,
  MoveresizeEvent,
  Platform,
  PlatformEnv,
  TrackerEventMap,
  TrackerEvents,
  Traits,
  WindowTracker,
} from './types'
