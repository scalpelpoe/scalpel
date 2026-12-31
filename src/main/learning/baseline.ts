import type { CounterRecord } from './types'

// Price-check learning baseline version.
//
// Bump this in a release ONLY when that release changes the default chip selection
// enough that stale learnings would fight the new baseline (e.g. the tier-aware
// defaults / attribute-surfacing changes). On the first launch after the bump, each
// user's learnings are wiped once, silently. If only a few chips moved, list them in
// MOVED_CHIPS and the rest is kept. Leave it unchanged for releases that do not move
// the defaults - those keep existing learnings.
//
// Release step: if a release moves price-check defaults, increment this by 1.
export const LEARNING_BASELINE_VERSION = 2

/** Baselines that moved the default of a few chips. A chip left at its default is learned as wanted that
 *  way, so without this the old default would come back as a learned preference. */
const MOVED_CHIPS: Record<number, string[]> = {
  // PoE2 attributes went from the three single totals to Total Attributes.
  2: [
    'pseudo.pseudo_total_attributes',
    'pseudo.pseudo_total_strength',
    'pseudo.pseudo_total_dexterity',
    'pseudo.pseudo_total_intelligence',
  ],
}

/** Whether the persisted learning store predates the current baseline and must be
 *  wiped once. A missing stamp counts as 0. Baseline 0 never resets. */
export function needsBaselineReset(storedVersion: number | undefined, baseline: number): boolean {
  return (storedVersion ?? 0) < baseline
}

type Buckets = Record<string, Record<string, CounterRecord>>

/** What is still worth keeping of the learnings when moving from one baseline to another. */
export function rebaseline(buckets: Buckets, storedVersion: number | undefined, baseline: number): Buckets {
  const moved = new Set<string>()
  for (let v = (storedVersion ?? 0) + 1; v <= baseline; v++) {
    const chips = MOVED_CHIPS[v]
    if (!chips) return {}
    for (const id of chips) moved.add(id)
  }
  const kept = Object.entries(buckets).map(([key, bucket]) => [
    key,
    Object.fromEntries(Object.entries(bucket).filter(([id]) => !moved.has(id))),
  ])
  return Object.fromEntries(kept.filter(([, bucket]) => Object.keys(bucket).length > 0))
}
