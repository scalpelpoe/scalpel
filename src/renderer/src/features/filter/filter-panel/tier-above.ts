import type { OverlayData } from '@shared/types'

/** The tier a new stack size starts on: one above the range it splits, so a
 *  bigger stack stands out more. */
export function tierAbove(looks: NonNullable<OverlayData['stackLooks']>, current?: string): string {
  const at = looks.findIndex((l) => l.tier === current)
  return looks[at < 0 ? Math.floor((looks.length - 1) / 2) : Math.max(0, at - 1)].tier
}
