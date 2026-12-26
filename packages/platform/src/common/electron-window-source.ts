import { desktopCapturer, screen } from 'electron'
import { OverlayController } from 'electron-overlay-window'
import { screenRecordingAllowed } from '../macos/native'
import { trackerScale } from './tracker-space'
import { reportBreadcrumb } from './diagnostics'
import type { GameWindowSource } from '../types'

type CapturerSource = { id: string; name: string }

/** Pick the desktopCapturer window source whose title matches the active game.
 *  Capture sources carry only a title, so the rule stays strict: a browser tab
 *  about the game (`poe.ninja - Google Chrome`) must never be streamed as the
 *  game. Exact match wins (so PoE1's "Path of Exile" never grabs PoE2's "Path of
 *  Exile 2"); falls back to a prefix match for windows with trailing whitespace. */
export function matchGameWindowSource(sources: readonly CapturerSource[], title: string): string | null {
  const exact = sources.find((source) => source.name === title)
  if (exact) return exact.id
  const prefix = sources.find((source) => source.name.startsWith(title) && !source.name.slice(title.length).trim())
  return prefix?.id ?? null
}

/** Source picker for callers that have no active title: the first known game
 *  title with a matching source. */
export function matchBestGameWindowSource(
  sources: readonly CapturerSource[],
  titles: readonly string[],
): string | null {
  for (const title of titles) {
    const id = matchGameWindowSource(sources, title)
    if (id) return id
  }
  return null
}

export async function electronGameWindowSource(title: string): Promise<GameWindowSource | null> {
  const tb = OverlayController.targetBounds
  if (!tb?.width || !tb.height || !screenRecordingAllowed()) return null
  try {
    // 1x1 thumbnail: we only need the source id, not its pixels (the renderer
    // opens the live stream from the id). This keeps getSources cheap.
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } })
    const sourceId = matchGameWindowSource(sources, title)
    reportBreadcrumb(`screen-source title="${title}" resolved=${sourceId ?? '-'} of ${sources.length}`, 'debug')
    if (!sourceId) return null
    const display = screen.getDisplayNearestPoint({ x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 })
    const sf = trackerScale(display)
    return { sourceId, gameSize: { w: Math.round(tb.width / sf), h: Math.round(tb.height / sf) } }
  } catch (err) {
    reportBreadcrumb(`screen-source resolve failed error=${String(err)}`, 'debug')
    return null
  }
}
