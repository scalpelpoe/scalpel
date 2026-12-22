import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let playChime: typeof import('./chime').playChime

const peaks: number[] = []
const contexts: FakeContext[] = []

class FakeContext {
  currentTime = 0
  destination = {}
  notes = 0
  resume = vi.fn(async () => {})
  close = vi.fn(async () => {})
  constructor() {
    contexts.push(this)
  }
  createOscillator() {
    this.notes++
    return { type: '', frequency: { value: 0 }, connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn() }
  }
  createGain() {
    const ramp = (v: number) => {
      if (v > 0.001) peaks.push(v)
    }
    return {
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: ramp, exponentialRampToValueAtTime: vi.fn() },
      connect: (n: unknown) => n,
    }
  }
}

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  peaks.length = 0
  contexts.length = 0
  ;({ playChime } = await import('./chime'))
})
afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('plays two notes, louder with the volume, then lets the audio device go', () => {
  playChime(50)
  vi.advanceTimersByTime(5000)
  expect(contexts[0].notes).toBe(2)
  expect(contexts[0].close).toHaveBeenCalledTimes(1)
  playChime(100)
  expect(peaks[2]).toBeCloseTo(peaks[0] * 2)
  vi.advanceTimersByTime(5000)
  playChime(900)
  expect(peaks[4]).toBeCloseTo(peaks[2])
})

it('is silent at volume 0', () => {
  playChime(0)
  expect(contexts).toHaveLength(0)
})

it("doesn't stack on a chime that still sounds", () => {
  playChime(50)
  playChime(50)
  expect(contexts).toHaveLength(1)
})
