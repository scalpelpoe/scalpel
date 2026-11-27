export { OVERLAY_WINDOW_OPTS } from 'electron-overlay-window'
export { setBreadcrumbReporter, setDiagnosticReporter } from './common/diagnostics'
export { Key } from './input'
export { platform } from './platform'
export { currentEnv, relaunchArgs, selectBackend } from './select'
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
