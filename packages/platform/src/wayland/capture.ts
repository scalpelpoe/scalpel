import { desktopCapturer, screen } from 'electron'
import { OverlayController, type waylandNative } from 'electron-overlay-window'
import { matchGameWindowSource } from '../native/window-source'
import type { CaptureFailure, CaptureOptions, CaptureResult, GameCapture } from '../types'
import { captureKWinArea } from './kwin-capture'

const MAX_CAPTURE_HEIGHT = 1080

function fail(failure: CaptureFailure): CaptureResult {
  if (process.env.SCALPEL_DEBUG_LOG) console.error('[screen-capture] no frame:', failure)
  return { frame: null, failure }
}

export function createWaylandCapture(
  native: Pick<typeof waylandNative, 'canCapture' | 'capture'>,
  kde: boolean,
  titles: () => readonly string[],
): GameCapture {
  return {
    async captureGame(opts?: CaptureOptions): Promise<CaptureResult> {
      if (!opts?.skipFocusGate && !OverlayController.targetHasFocus) return fail('focus')
      const tb = OverlayController.targetBounds
      if (!tb?.width || !tb.height) return fail('bounds')
      if (native.canCapture()) {
        const shot = await native.capture({ x: tb.x, y: tb.y, width: tb.width, height: tb.height })
        if (!shot) return fail('error')
        const gameSize = { width: tb.width, height: tb.height }
        return {
          frame: { data: shot.data, width: shot.width, height: shot.height, gameSize, scale: shot.width / tb.width },
        }
      }
      if (kde) {
        const frame = await captureKWinArea(tb, OverlayController.targetHasFocus)
        if (!frame) return fail('no-source')
        if (!opts?.skipFocusGate && !OverlayController.targetHasFocus) return fail('focus')
        return { frame }
      }

      try {
        const display = screen.getDisplayNearestPoint({ x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 })
        const capScale = Math.min(1, MAX_CAPTURE_HEIGHT / (tb.height * display.scaleFactor))
        const sources = await desktopCapturer.getSources({
          types: ['window'],
          thumbnailSize: {
            width: Math.round(tb.width * display.scaleFactor * capScale),
            height: Math.round(tb.height * display.scaleFactor * capScale),
          },
        })
        let sourceId: string | null = null
        for (const title of titles()) {
          sourceId = matchGameWindowSource(sources, title)
          if (sourceId) break
        }
        const source = sources.find((s) => s.id === sourceId)
        if (!source) return fail('no-source')

        const img = source.thumbnail
        const { width, height } = img.getSize()
        if (width === 0 || height === 0) return fail('empty-frame')
        const gameSize = { width: tb.width, height: tb.height }
        return { frame: { data: img.toBitmap(), width, height, gameSize, scale: width / gameSize.width } }
      } catch (err) {
        if (process.env.SCALPEL_DEBUG_LOG) console.error('[screen-capture] capture failed', err)
        return fail('error')
      }
    },

    async gameWindowSource(title: string) {
      if (kde) return null
      const tb = OverlayController.targetBounds
      if (!tb?.width || !tb.height) return null
      try {
        const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } })
        const sourceId = matchGameWindowSource(sources, title)
        if (!sourceId) return null
        return { sourceId, gameSize: { w: tb.width, h: tb.height } }
      } catch {
        return null
      }
    },
  }
}
