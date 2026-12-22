export const LIVE_VOLUME_DEFAULT = 50

/** The live notification volume as a number from 0 to 100, whatever a settings file or a renderer gave. */
export function clampLiveVolume(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : LIVE_VOLUME_DEFAULT
}
