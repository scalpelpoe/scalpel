import { clampLiveVolume } from '@shared/trade-link/live-volume'

/** Two rising notes: A5, then D6. */
const NOTES = [880, 1174.66]
const NOTE_S = 0.125
/** The loudest note at volume 100, well under clipping. */
const PEAK = 0.4
/** Long enough for a slow audio device to start and play both notes. */
const RELEASE_MS = 1000

let lastAt = Number.NEGATIVE_INFINITY

/** Electron pages may play sound without a click (`autoplayPolicy` defaults to no-user-gesture-required). */
export function playChime(volume0to100: number): void {
  const volume = clampLiveVolume(volume0to100) / 100
  const now = performance.now()
  // Two at the same moment would only be louder.
  if (volume === 0 || now - lastAt < NOTES.length * NOTE_S * 1000) return
  lastAt = now

  const ctx = new AudioContext()
  void ctx.resume().catch(() => {})
  NOTES.forEach((hz, i) => {
    const start = ctx.currentTime + 0.01 + i * NOTE_S
    const end = start + NOTE_S
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = hz
    // Ramps at both ends: a note that starts or stops at full level clicks.
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(PEAK * volume, start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(end)
  })
  // An open context keeps the audio device awake.
  setTimeout(() => void ctx.close().catch(() => {}), RELEASE_MS)
}
