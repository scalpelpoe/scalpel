import type { ChangeHub, KeyValueStore } from '../storage/kv'
import { createPersistedStore, type PersistedBase } from '../storage/persist'
import { KEYS, normalizeLiveFinds } from '../storage/schema'
import type { LiveFind } from './types'

export interface LiveFindsState extends PersistedBase {
  finds: LiveFind[]
}

/** The list as a page sees it. Only the background writes it (`background/live-finds.ts`). */
export function createLiveFindsStore({ kv, hub }: { kv: KeyValueStore; hub: ChangeHub }) {
  return createPersistedStore<LiveFindsState, LiveFind[]>({
    kv,
    hub,
    key: KEYS.liveFinds,
    normalize: normalizeLiveFinds,
    select: (s) => s.finds,
    apply: (finds) => ({ finds }),
    build: () => ({ finds: [] }),
  })
}
