// src/main/learning/learned-list.ts
import type { OverrideScopeKind } from '@shared/price-check-overrides'
import { rungKeysOf } from './context-key'
import type { CounterStore } from './counter-store'
import { blendEnableRate, decide } from './shrinkage'
import type { AdaptiveMode } from './types'

export interface LearnedPreference {
  scope: Extract<OverrideScopeKind, 'unique' | 'class'>
  value: string
  id: string
  enabled: boolean
}

/** The learned preferences that change a default, oldest first. Every filter a player leaves alone is counted
 *  too, so the rest of the store only says "same as the default". Contexts of one item class merge into one
 *  entry, and the one with the most evidence speaks for it. */
export function listLearned(store: CounterStore, mode: AdaptiveMode, now: number): LearnedPreference[] {
  if (mode === 'off') return []
  const best = new Map<string, LearnedPreference & { obs: number; lastTs: number }>()
  for (const [key, bucket] of store.contexts()) {
    const rungKeys = rungKeysOf(key)
    if (!rungKeys) continue
    const [kind, value] = key.split('|')
    const scope = kind === 'u' ? 'unique' : 'class'
    for (const [id, record] of Object.entries(bucket)) {
      const samples = rungKeys.map((k, i) => ({ ...store.sample(k, id, now), isGlobal: i === 0 }))
      for (const base of record.bases ?? []) {
        const blend = blendEnableRate(samples, base)
        const enabled = decide(blend, mode)
        if (enabled === null || enabled === base) continue
        const at = JSON.stringify([scope, value, id])
        const known = best.get(at)
        if (known && known.obs >= blend.specificObs) continue
        best.set(at, { scope, value, id, enabled, obs: blend.specificObs, lastTs: record.lastTs })
      }
    }
  }
  return [...best.values()]
    .sort((a, b) => a.lastTs - b.lastTs)
    .map(({ scope, value, id, enabled }) => ({ scope, value, id, enabled }))
}

/** Forgets a listed preference in every context it was merged from. The global rung stays, as in `forgetLearned`. */
export function forgetListed(
  store: CounterStore,
  { scope, value, id }: { scope: OverrideScopeKind; value: string; id: string },
): void {
  const keys = store.contexts().flatMap(([key]) => {
    const [kind, name] = key.split('|')
    return name === value && (kind === 'u') === (scope === 'unique') ? [key] : []
  })
  store.resetChip(keys, id)
}
