import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOverlayCloseWatch } from './overlay-close-watch'

let lines: string[]
let watch: ReturnType<typeof createOverlayCloseWatch>

beforeEach(() => {
  vi.useFakeTimers()
  lines = []
  watch = createOverlayCloseWatch((line) => lines.push(line))
})
afterEach(() => vi.useRealTimers())

describe('overlay close watch', () => {
  it('logs nothing for a close that paints promptly', () => {
    watch.start()
    vi.advanceTimersByTime(20)
    watch.report('received')
    vi.advanceTimersByTime(180)
    watch.report('painted')
    vi.advanceTimersByTime(60_000)
    expect(lines).toEqual([])
  })

  it('blames the renderer when it never picks up the close', () => {
    watch.start()
    vi.advanceTimersByTime(60_000)
    expect(lines).toEqual(['overlay close stalled after 2000ms: renderer has not responded'])
  })

  it('blames painting when the renderer responded but no frame followed', () => {
    watch.start()
    vi.advanceTimersByTime(15)
    watch.report('received')
    vi.advanceTimersByTime(60_000)
    expect(lines).toEqual(['overlay close stalled after 2000ms: renderer responded at 15ms, not painted'])
  })

  it('logs both timings when a stalled close finally finishes', () => {
    watch.start()
    vi.advanceTimersByTime(12_000)
    watch.report('received')
    vi.advanceTimersByTime(200)
    watch.report('painted')
    expect(lines.slice(1)).toEqual(['overlay close finished late: renderer responded at 12000ms, painted at 12200ms'])
  })

  it('notes a stalled close that was reopened before it finished, and stops watching it', () => {
    watch.start()
    vi.advanceTimersByTime(5000)
    watch.cancel('reopened')
    watch.report('received')
    watch.report('painted')
    expect(lines.slice(1)).toEqual(['overlay close abandoned after 5000ms: reopened'])
  })

  it('stays quiet when a normal close is reopened quickly', () => {
    watch.start()
    vi.advanceTimersByTime(100)
    watch.cancel('reopened')
    vi.advanceTimersByTime(60_000)
    expect(lines).toEqual([])
  })

  it('ignores reports when no close is being watched', () => {
    watch.report('painted')
    expect(lines).toEqual([])
  })
})
