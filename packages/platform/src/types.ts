import type { BrowserWindow, BrowserWindowConstructorOptions, NativeImage, Point, Rectangle } from 'electron'

/** The desktop integration selected for this process. */
export type BackendId = 'windows' | 'macos' | 'x11' | 'hyprland'

/** Process facts backend selection depends on. */
export interface PlatformEnv {
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
  argv: readonly string[]
}

export interface Traits {
  /** The compositor, rather than the overlay window library, owns overlay
   *  focus, stacking and visibility. Overlays hide by unmapping, focus moves
   *  through compositor requests, and pointer hit tests read
   *  `cursor.trackerPoint()` because hook coordinates are unreliable. */
  readonly compositorFocus: boolean
  /** The tracker and input hook report positions in Electron DIP, not physical
   *  pixels, so nothing may divide them by a display's scale factor. */
  readonly dipCoordinates: boolean
  /** Scalpel's own hotkeys and pasting in the game use Command; the game's other
   *  shortcuts, such as item copy, still use Control.
   *  Injected keys also carry only the modifiers this process pressed, never the
   *  ones the user is holding. */
  readonly commandKey: boolean
}

export interface InputKeyEvent {
  keycode: number
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
}

/** Pointer positions are in the window tracker's coordinate space, the same
 *  space as `windowTracker.targetBounds`. */
export interface InputMouseEvent {
  x: number
  y: number
  button: unknown
}

export interface InputWheelEvent {
  x: number
  y: number
  rotation: number
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export interface InputEvents {
  keydown: (event: InputKeyEvent) => void
  keyup: (event: InputKeyEvent) => void
  mousedown: (event: InputMouseEvent) => void
  mouseup: (event: InputMouseEvent) => void
  mousemove: (event: InputMouseEvent) => void
  wheel: (event: InputWheelEvent) => void
}

/** Global key and mouse hooks plus key injection. Key codes are `Key` values. */
export interface InputHook {
  on<K extends keyof InputEvents>(event: K, listener: InputEvents[K]): void
  start(): void
  stop(): void
  keyTap(key: number, modifiers?: number[]): void
  keyToggle(key: number, state: 'down' | 'up'): void
  /** Whether listeners also receive the keys this process injects. */
  readonly seesInjectedKeys: boolean
  /** Whether the user physically holds `key`, or null when injected keys make
   *  that unknowable. */
  physicallyHeld(key: number): boolean | null
  /** Whether mouse events come from polling because the hook delivers none.
   *  Wheel events are missing while this is true. */
  mousePolled(): boolean
  /** The keycode this hook reports, under the keyboard layout now active, for
   *  the key at the US-layout position `positionKeycode` (a `Key` value). The
   *  identity where the hook already reports positions; on Windows uiohook
   *  reports the layout's virtual key instead, so the result can differ. */
  layoutKeycode(positionKeycode: number): number
}

/** OS-level shortcuts that fire while another application has focus. */
export interface GlobalShortcuts {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
  unregisterAll(): void
  isRegistered(accelerator: string): boolean
}

export interface Clipboard {
  readText(): string
  readHTML(): string
  writeText(text: string): void
  write(data: { text?: string; html?: string }): void
  clear(): void
  read(format: string): string
  readBuffer(format: string): Buffer
  readImage(): NativeImage
}

/** A captured game-window frame. `data` is BGRA, row-major, (0,0) at the game
 *  window's top-left. `width`/`height` are the frame's px dimensions (downscaled
 *  from physical when the window is taller than the capture cap). `gameSize`
 *  is the full game window in CSS px; `scale` is captured-frame px per CSS px. */
export interface CaptureFrame {
  data: Buffer
  width: number
  height: number
  gameSize: { width: number; height: number }
  scale: number
}

/** Which gate closed on a grab that produced nothing. Every one of these used to
 *  be an indistinguishable `null`, which is exactly why the radial backdrop's
 *  intermittent failure took a developer panel to find. */
export type CaptureFailure = 'permission' | 'focus' | 'bounds' | 'no-source' | 'empty-frame' | 'geometry' | 'error'

export type CaptureResult = { frame: CaptureFrame } | { frame: null; failure: CaptureFailure }

export interface CaptureOptions {
  /** Skip the "is the game the foreground window" check.
   *
   *  ONLY for callers that have already established the game had focus at the
   *  moment the user asked for something, and are now racing their own overlay's
   *  show. `windowTracker.targetHasFocus` is derived from an event stream
   *  and flickers around overlay window show/hide - see the comment on
   *  getGameCursorPosition, which dropped this same gate for this same reason
   *  after it made cursor reads "intermittently and spuriously return null".
   *
   *  The privacy invariant the gate exists for is not weakened by that: the only
   *  user of this flag is the radial backdrop, whose capture can only be reached
   *  from inside a radial open, which only happens on a hotkey that the app
   *  macro dispatch already gated on the game being the active context. The
   *  frame is grabbed because the user just pressed a key into the game, not
   *  ambiently.
   *
   *  Every other caller - panel detection's polling, the plugin capture API -
   *  is ambient and must keep the gate. */
  skipFocusGate?: boolean
}

/** A capturable window source for a live stream of the game. */
export interface GameWindowSource {
  sourceId: string
  gameSize: { w: number; h: number }
}

export interface GameCapture {
  captureGame(opts?: CaptureOptions): Promise<CaptureResult>
  /** The window source whose title matches `title`, for a renderer-side stream. */
  gameWindowSource(title: string): Promise<GameWindowSource | null>
}

export interface Cursor {
  /** Pointer position in Electron DIP, or null when it cannot be read. */
  screenPoint(): Point | null
  /** Pointer position in the tracker's coordinate space for backends with
   *  `traits.compositorFocus`; null elsewhere, where hook events carry it. */
  trackerPoint(): Point | null
  /** Moves the pointer to a DIP point. A no-op where unsupported. */
  warpTo(point: Point): void
}

export interface AttachEvent {
  hasAccess?: boolean
  isFullscreen?: boolean
  titleIndex: number
  x: number
  y: number
  width: number
  height: number
}

export interface FullscreenEvent {
  isFullscreen: boolean
}

export interface MoveresizeEvent {
  x: number
  y: number
  width: number
  height: number
}

export interface TrackerEventMap {
  attach: (event: AttachEvent) => void
  detach: () => void
  focus: () => void
  blur: () => void
  fullscreen: (event: FullscreenEvent) => void
  moveresize: (event: MoveresizeEvent) => void
}

export interface TrackerEvents {
  on<K extends keyof TrackerEventMap>(event: K, listener: TrackerEventMap[K]): void
}

/** Rectangle, in Electron DIP and relative to the game window's top-left, that
 *  the main overlay actually draws into. Reported by the renderer, which is the
 *  only side that knows where the panel, its sister and any portalled menu landed. */
export interface OverlayViewport {
  x: number
  y: number
  width: number
  height: number
}

/** Finds the game window, follows its bounds and focus, and keeps the attached
 *  main overlay window over it. */
export interface WindowTracker {
  readonly events: TrackerEvents
  /** Game window bounds in the tracker's coordinate space (physical pixels on
   *  Windows and X11). Zero-sized before a game window is found. */
  readonly targetBounds: Rectangle
  readonly targetHasFocus: boolean
  /** True when the backend is holding `_NET_ACTIVE_WINDOW` on the overlay without
   *  native X input focus (wlroots), so focus checks treat the overlay as active. */
  overlayActive(): boolean
  /** Game window bounds in Electron DIP, or null without a game window. */
  gameBounds(win?: BrowserWindow | null): Rectangle | null
  /** Attaches the main overlay window to the first game window matching one of
   *  `titles`. Call once. `getViewport` returns the sub-rectangle of the game the
   *  overlay draws into, or null to cover the whole game; backends that cannot
   *  shrink the window ignore it. */
  attach(win: BrowserWindow, titles: string[], getViewport?: () => OverlayViewport | null): void
  /** Reconciles the main overlay's geometry now, after its viewport changed.
   *  Absent where the window always matches the game. */
  refreshOverlayGeometry?(): void
  setTargetTitles(titles: string[]): void
  focusTarget(): void
  /** Gives the attached main overlay window input focus. */
  activateOverlay(): void
  /** Lets a `pointerOnly` overlay under the cursor receive clicks that a
   *  fullscreen Wine game would otherwise grab, until `releasePointer()` or
   *  `focusTarget()`. Needed on wlroots only, and a no-op elsewhere. */
  takePointer(win: BrowserWindow): void
  /** Undoes `takePointer()`, unless the main overlay has been activated since. */
  releasePointer(): void
  /** Tells the backend whether the main overlay's page wants typed keys. Only a
   *  backend that cannot give the overlay input focus acts on it (wlroots). */
  captureKeyboard(wanted: boolean): void
  /** Gives a visible overlay window input focus. */
  focusOverlay(win: BrowserWindow): void
  /** Whether focus is still within the game context, so input may be sent. */
  inputAllowed(): boolean
  /** Constructor options for windows the backend manages as overlays. */
  overlayWindowOptions(): BrowserWindowConstructorOptions
  /** Prepares a newly constructed overlay window for the backend. */
  adoptOverlay(win: BrowserWindow): void
  /** Called right before an overlay window is shown over the game. A
   *  `pointerOnly` overlay takes clicks but never needs the keyboard. */
  beforeOverlayShow(win: BrowserWindow, gameTitle: string, pointerOnly?: boolean): void
}

export interface Platform {
  readonly id: BackendId
  readonly traits: Traits
  readonly input: InputHook
  readonly shortcuts: GlobalShortcuts
  readonly clipboard: Clipboard
  readonly capture: GameCapture
  readonly cursor: Cursor
  readonly windowTracker: WindowTracker
  /** Whether this process runs with administrator rights. */
  isElevated(): boolean
}

/** The parts of a platform that differ between backends. */
export type Backend = Pick<Platform, 'traits' | 'capture' | 'cursor' | 'windowTracker'>
