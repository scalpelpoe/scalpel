// A healthy close paints within a few hundred ms. Past this the panel is visibly stuck.
const STALL_MS = 2000

/** How far the renderer has got with a close: it ran the hide handler, then
 *  produced a frame without the panel. */
export type OverlayCloseStage = 'received' | 'painted'

export interface OverlayCloseWatch {
  start(): void
  report(stage: OverlayCloseStage): void
  /** Stop watching a close that can no longer finish (reopened, window unmapped). */
  cancel(why: string): void
}

/** Times each overlay close and logs the ones that stall. Closing depends on the
 *  renderer processing 'overlay-hide' and painting the panel away, and Chromium's
 *  own 'unresponsive' event can't see a failure there: it needs an unanswered input
 *  event, and a closing overlay is already click-through. The last stage reached
 *  separates a blocked renderer from one that is running but can't get a frame out. */
export function createOverlayCloseWatch(log: (line: string) => void): OverlayCloseWatch {
  let active: { startedAt: number; receivedAt: number | null; stalled: boolean; timer: NodeJS.Timeout } | null = null

  const elapsed = (startedAt: number): number => Date.now() - startedAt

  const cancel = (why: string): void => {
    if (!active) return
    clearTimeout(active.timer)
    if (active.stalled) log(`overlay close abandoned after ${elapsed(active.startedAt)}ms: ${why}`)
    active = null
  }

  return {
    cancel,
    start() {
      cancel('closed again')
      const startedAt = Date.now()
      const timer = setTimeout(() => {
        if (!active) return
        active.stalled = true
        // The measured time, not STALL_MS: a much larger value means the main process was blocked too.
        const state =
          active.receivedAt === null
            ? 'renderer has not responded'
            : `renderer responded at ${active.receivedAt}ms, not painted`
        log(`overlay close stalled after ${elapsed(startedAt)}ms: ${state}`)
      }, STALL_MS)
      active = { startedAt, receivedAt: null, stalled: false, timer }
    },
    report(stage) {
      if (!active) return
      const at = elapsed(active.startedAt)
      if (stage === 'received') {
        active.receivedAt = at
        return
      }
      clearTimeout(active.timer)
      if (active.stalled) {
        log(`overlay close finished late: renderer responded at ${active.receivedAt}ms, painted at ${at}ms`)
      }
      active = null
    },
  }
}
