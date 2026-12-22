import type { Settings, SettingsState } from '../settings/store'
import type { PersistedStore } from '../storage/persist'

/**
 * Re-runs the result rows whenever an enhancer toggle changes (here or in another tab, through the
 * store's storage echo). `onChange` gets the features that just turned on: a feature skips its
 * prepare (and any network traffic) while off, so those need a re-prepare; with an empty list a
 * plain refresh (clean every decorated row, re-apply the enabled ones) is enough.
 * Layout-only changes (side, width) must not touch the rows. Returns the unsubscribe.
 */
export function syncEnhancerSettings(
  settings: Pick<PersistedStore<SettingsState>, 'getState' | 'subscribe'>,
  onChange: (turnedOn: string[]) => void,
): () => void {
  let last: Settings['enhancers'] = settings.getState().settings.enhancers
  return settings.subscribe((s) => {
    const next = s.settings.enhancers
    if (JSON.stringify(next) === JSON.stringify(last)) return
    const keys = Object.keys(next) as (keyof Settings['enhancers'])[]
    const turnedOn = keys.filter((k) => next[k] && !last[k])
    last = next
    onChange(turnedOn)
  })
}
