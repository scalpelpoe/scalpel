import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { nativeImage, screen } from 'electron'
import { OverlayController } from 'electron-overlay-window'
import type { CaptureFailure, CaptureOptions, CaptureResult } from '@platform/types'
import { SIZE_TOLERANCE_PX, trackerSpace } from './geometry'
import { niriOutputs, niriWindows, niriWorkspaces } from './ipc'
import { matchNiriWindow, type NiriWindow } from './policy'

const exec = promisify(execFile)

/** Maximum captured height. Captures retain up to 2160 pixels of vertical
 *  resolution for OCR; anything taller is scaled down rather than dropped. */
const MAX_CAPTURE_HEIGHT = 2160

let titles: string[] = []

export function setNiriTargetTitles(next: string[]): void {
  titles = next
}

/** One-shot compositor capture of the game window inside a niri session.
 *
 *  The X11 tracker supplies the focus and verifies its rectangle describes the
 *  same window, but niri's workspace IPC names the output and the game window
 *  must fill it: xwayland-satellite reports the game at the output corner, so
 *  a tiled or floating game would otherwise grab whatever sits beside it.
 *  `grim -g` takes whole logical pixels, so the rectangle uses niri's window
 *  size rather than a scaled mapping of the tracker's pixels. Never fall back
 *  to the portal on failure: the picker steals input from a fullscreen game. */
export async function captureNiriGame(opts?: CaptureOptions): Promise<CaptureResult> {
  if (!opts?.skipFocusGate && !OverlayController.targetHasFocus) return fail('focus')
  const tb = OverlayController.targetBounds
  if (!tb?.width || !tb.height) return fail('bounds')
  const bounds = { x: tb.x, y: tb.y, width: tb.width, height: tb.height }

  try {
    const [windows, workspaces, outputs] = await Promise.all([niriWindows(), niriWorkspaces(), niriOutputs()])
    const game = findGame(windows)
    if (!game) return fail('no-source')

    const workspace = workspaces.find((w) => w.id === game.workspaceId)
    if (!workspace) return fail('geometry')
    const output = outputs.find((o) => o.name === workspace.output)
    if (!output) return fail('geometry')

    const width = Math.round(game.size.width)
    const height = Math.round(game.size.height)
    if (width <= 0 || height <= 0) return fail('geometry')
    if (
      Math.abs(width - output.logical.width) > SIZE_TOLERANCE_PX ||
      Math.abs(height - output.logical.height) > SIZE_TOLERANCE_PX
    ) {
      return fail('geometry')
    }
    if (!trackerSpace(bounds.width, width, output.logical.scale)) return fail('geometry')

    const logical = { x: Math.round(output.logical.x), y: Math.round(output.logical.y), width, height }
    const outputScale = output.logical.scale
    const scale = Math.min(outputScale, MAX_CAPTURE_HEIGHT / logical.height)
    if (!(scale > 0)) return fail('geometry')

    const { stdout } = await exec(
      'grim',
      ['-g', `${logical.x},${logical.y} ${logical.width}x${logical.height}`, '-s', String(scale), '-l', '1', '-'],
      { encoding: 'buffer', timeout: 5000, maxBuffer: 64 * 1024 * 1024 },
    )

    // A focus change or move during the grab means the pixels may belong to
    // another application or another region; discard the frame.
    if (!opts?.skipFocusGate && !OverlayController.targetHasFocus) return fail('focus')
    const after = OverlayController.targetBounds
    if (
      !after ||
      after.x !== bounds.x ||
      after.y !== bounds.y ||
      after.width !== bounds.width ||
      after.height !== bounds.height
    ) {
      return fail('geometry')
    }

    const img = nativeImage.createFromBuffer(stdout)
    if (img.isEmpty()) return fail('empty-frame')
    const { width: frameWidth, height: frameHeight } = img.getSize()
    if (Math.abs(frameWidth - logical.width * scale) > 2 || Math.abs(frameHeight - logical.height * scale) > 2) {
      return fail('geometry')
    }

    const centerX = bounds.x + bounds.width / 2
    const centerY = bounds.y + bounds.height / 2
    const display =
      screen.getAllDisplays().find((d) => d.label === output.name) ??
      screen.getDisplayNearestPoint({ x: centerX, y: centerY })
    const scaleFactor = display.scaleFactor || 1
    const gameSize = {
      width: Math.round((logical.width * outputScale) / scaleFactor),
      height: Math.round((logical.height * outputScale) / scaleFactor),
    }
    if (gameSize.width <= 0 || gameSize.height <= 0) return fail('geometry')

    return {
      frame: {
        data: img.toBitmap(),
        width: frameWidth,
        height: frameHeight,
        gameSize,
        scale: frameWidth / gameSize.width,
      },
    }
  } catch (error) {
    if (process.env.SCALPEL_DEBUG_LOG) {
      console.error('[screen-capture] niri capture failed (requires grim and the niri CLI):', error)
    }
    return fail('error')
  }
}

function findGame(windows: NiriWindow[]): NiriWindow | null {
  const matches: NiriWindow[] = []
  for (const title of titles) {
    const match = matchNiriWindow(windows, title)
    if (match) matches.push(match)
  }
  return matches.find((w) => w.isFocused) ?? matches[0] ?? null
}

function fail(failure: CaptureFailure): CaptureResult {
  if (process.env.SCALPEL_DEBUG_LOG) console.error('[screen-capture] no frame:', failure)
  return { frame: null, failure }
}
