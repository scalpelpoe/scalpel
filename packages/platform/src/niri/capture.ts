import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { nativeImage, screen } from 'electron'
import { OverlayController } from 'electron-overlay-window'
import type { CaptureFailure, CaptureOptions, CaptureResult } from '../types'
import { locateTracked, toPhysical } from './geometry'
import { niriFocusedWindow, niriOutputs, niriWindows, niriWorkspaces } from './ipc'
import { isNiriGameContext, matchNiriWindow, type NiriWindow } from './policy'
import { getNiriGameTitles } from './tracker'

const exec = promisify(execFile)

/** Longest captured side. Captures retain up to 2160 pixels of vertical
 *  resolution for OCR; anything taller is scaled down rather than dropped. */
const MAX_CAPTURE_HEIGHT = 2160

/** One-shot compositor capture of the game window.
 *
 *  niri's IPC only reports window positions relative to its scrolling layout,
 *  so the absolute rectangle comes from the X11 tracker - the same source the
 *  overlay is positioned by, which keeps the captured pixels and the overlay
 *  in one coordinate space. niri contributes what X11 cannot answer under a
 *  Wayland compositor: which window is the game, whether it holds the focus,
 *  and which workspace is on screen.
 *
 *  The tracker counts the X root's pixels and niri its logical ones, so the
 *  two only describe the same window when the tracker and the compositor
 *  agree on the game's size. That agreement is the check: a stale tracker
 *  rect fails it instead of grabbing whatever happens to sit at those
 *  coordinates, and it also says which space the grab has to be made in.
 *
 *  Never fall back to the portal on failure: ambient callers also use this
 *  API, and the portal picker steals input from a fullscreen game. */
export async function captureNiriGame(opts?: CaptureOptions): Promise<CaptureResult> {
  const tb = OverlayController.targetBounds
  if (!tb?.width || !tb.height) return fail('bounds')

  try {
    const windows = await niriWindows()
    const game = findGame(windows)
    if (!game) return fail('no-source')

    // The game's workspace has to be the one on screen: a window can hold the
    // focus while its workspace stays in the background, and then the pixels
    // at the game's rectangle belong to whatever the user is looking at.
    const workspace = (await niriWorkspaces()).find((w) => w.id === game.workspaceId)
    if (!workspace?.isActive) return fail('focus')

    const allowed = (focused: NiriWindow | null): boolean =>
      opts?.skipFocusGate ? isNiriGameContext(focused, game) : focused?.id === game.id
    if (!allowed(await niriFocusedWindow())) return fail('focus')

    const outputs = await niriOutputs()
    const located = locateTracked(tb, game.size.width, outputs)
    if (!located) return fail('geometry')
    // grim takes the output's own pixels, which are not the tracker's.
    const region = toPhysical(located.output, tb, located.space)
    const centerX = tb.x + tb.width / 2
    const centerY = tb.y + tb.height / 2
    // The region is in pixels already, so the grab is only ever scaled down.
    const scale = Math.min(1, MAX_CAPTURE_HEIGHT / region.height)

    const { stdout } = await exec(
      'grim',
      ['-g', `${region.x},${region.y} ${region.width}x${region.height}`, '-s', String(scale), '-l', '1', '-'],
      { encoding: 'buffer', timeout: 5000, maxBuffer: 64 * 1024 * 1024 },
    )
    const img = nativeImage.createFromBuffer(stdout)
    if (img.isEmpty()) return fail('empty-frame')
    const { width, height } = img.getSize()
    if (Math.abs(width - region.width * scale) > 2 || Math.abs(height - region.height * scale) > 2) {
      return fail('geometry')
    }

    // A focus change during the grab means the pixels may belong to another
    // application; discard the frame instead of handing it to a plugin.
    if (!allowed(await niriFocusedWindow())) return fail('focus')

    // The output names the display, the way the compositor and X11 both name
    // it; the fallback is the display nearest the game.
    const display =
      screen.getAllDisplays().find((d) => d.label === located.output.name) ??
      screen.getDisplayNearestPoint({ x: centerX, y: centerY })
    const scaleFactor = display.scaleFactor || 1
    const gameSize = { width: Math.round(region.width / scaleFactor), height: Math.round(region.height / scaleFactor) }
    if (gameSize.width <= 0 || gameSize.height <= 0) return fail('geometry')
    return {
      frame: {
        data: img.toBitmap(),
        width,
        height,
        gameSize,
        scale: width / gameSize.width,
      },
    }
  } catch (error) {
    if (process.env.SCALPEL_DEBUG_LOG) {
      console.error('[screen-capture] niri capture failed (requires grim and the niri CLI):', error)
    }
    return fail('error')
  }
}

/** The game among the tracked titles, in the order they were attached. */
function findGame(windows: NiriWindow[]): NiriWindow | null {
  for (const title of getNiriGameTitles()) {
    const match = matchNiriWindow(windows, title)
    if (match) return match
  }
  return null
}

/** Every abandoned grab goes through here so none of them can go back to being
 *  a bare `null` with no way to tell it from the other five. */
function fail(failure: CaptureFailure): CaptureResult {
  if (process.env.SCALPEL_DEBUG_LOG) console.error('[screen-capture] no frame:', failure)
  return { frame: null, failure }
}
